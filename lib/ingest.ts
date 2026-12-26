import type { Sql } from "./db.ts";
import { newId } from "./id.ts";
import { describe } from "./subject.ts";
import { type Headers, type SourceKind, verify } from "./verify.ts";

export const MAX_BODY_BYTES = 4_000_000;
// Anyone can post to a URL, so what is set aside is capped by count and size.
const MAX_HELD_PER_SOURCE = 2000;
const MAX_HELD_BYTES_PER_SOURCE = 20_000_000;
/** This many failures in an hour are worth a message even if good requests still arrive. */
const HELD_WORTH_AN_ALERT = 5;

export type Ingested =
  | { status: 200; outcome: "accepted" | "repeat"; eventId: string }
  | { status: 401; outcome: "held"; eventId: string; reason: string }
  | { status: 404; outcome: "unknown_source" }
  | { status: 413; outcome: "too_large" };

type Source = { id: string; name: string; kind: SourceKind; secret: string | null; id_header: string | null };

// Added by the hosting platform or the browser. Some carry tokens that must not be stored.
const PLATFORM_HEADERS = /^(host|connection|cookie|forwarded|x-real-ip|x-forwarded-.*|x-vercel-.*)$/;

export function senderHeaders(all: Headers): Headers {
  return Object.fromEntries(Object.entries(all).filter(([name]) => !PLATFORM_HEADERS.test(name)));
}

/**
 * Stores a request. It returns 200 only after the event and one delivery per
 * app are committed, so anything acknowledged is on disk.
 */
export async function ingest(sql: Sql, sourceId: string, headers: Headers, body: Buffer): Promise<Ingested> {
  if (body.length > MAX_BODY_BYTES) return { status: 413, outcome: "too_large" };
  headers = senderHeaders(headers);

  const [source] = await sql<Source[]>`
    select id, name, kind, secret, id_header from relay.sources where id = ${sourceId}`;
  if (!source) return { status: 404, outcome: "unknown_source" };

  const verdict = verify(source.kind, source.secret, headers, body);
  if (!verdict.ok) return hold(sql, source, headers, body, verdict.reason);

  const d = describe(source.kind, headers, body, source.id_header);
  const result = await sql.begin(async (tx) => {
    const [event] = await tx<{ id: string; repeated: boolean }[]>`
      insert into relay.events
        (id, source_id, provider_event_id, type, headers, body, status,
         customer, reference, amount_minor, currency)
      values (${newId("evt")}, ${source.id}, ${d.providerEventId}, ${d.type}, ${tx.json(headers)}, ${body},
              'accepted', ${d.customer}, ${d.reference}, ${d.amountMinor}, ${d.currency})
      on conflict (source_id, provider_event_id)
        where status = 'accepted' and provider_event_id is not null
      do update set repeat_count = relay.events.repeat_count + 1
      returning id, (xmax <> 0) as repeated`;
    if (!event.repeated) await queue(tx, event.id, source.id);
    return event;
  });

  // The event is stored, so nothing from here on may turn the answer into an error.
  await heard(sql, source.id).catch((error) => console.error("source not updated", source.id, error));

  return { status: 200, outcome: result.repeated ? "repeat" : "accepted", eventId: result.id };
}

/** Outside the transaction so a burst does not queue on this one row. */
async function heard(sql: Sql, sourceId: string) {
  await sql`update relay.sources set last_received_at = now() where id = ${sourceId}`;
  await sql`
    update relay.alerts set resolved_at = now()
     where kind = 'source_quiet' and target_id = ${sourceId} and resolved_at is null`;
}

/** One delivery for every app this source feeds. */
async function queue(tx: Sql, eventId: string, sourceId: string) {
  await tx`
    with queued as (
      insert into relay.deliveries (event_id, app_id)
      select ${eventId}, app_id from relay.routes where source_id = ${sourceId}
      on conflict (event_id, app_id) do nothing
      returning id, app_id
    )
    -- An event arriving during an outage belongs to that outage.
    insert into relay.outage_deliveries (outage_id, delivery_id)
    select o.id, q.id from queued q join relay.outages o on o.app_id = q.app_id and o.ended_at is null`;
}

/** Keeps a request that failed its signature check instead of discarding it. */
async function hold(sql: Sql, source: Source, headers: Headers, body: Buffer, reason: string): Promise<Ingested> {
  const id = newId("evt");
  const d = describe(source.kind, headers, body, source.id_header);
  await sql.begin(async (tx) => {
    await tx`
      insert into relay.events
        (id, source_id, provider_event_id, type, headers, body, status, held_reason,
         customer, reference, amount_minor, currency)
      values (${id}, ${source.id}, ${d.providerEventId}, ${d.type}, ${tx.json(headers)}, ${body},
              'held', ${reason}, ${d.customer}, ${d.reference}, ${d.amountMinor}, ${d.currency})`;
    const dropped = await tx`
      delete from relay.events where id in (
        select id from (
          select id, row_number() over newest as n, sum(octet_length(body)) over newest as bytes
            from relay.events where source_id = ${source.id} and status = 'held'
          window newest as (order by received_at desc, id)
        ) held
        where n > ${MAX_HELD_PER_SOURCE} or bytes > ${MAX_HELD_BYTES_PER_SOURCE})`;
    // Anyone can post junk at an address. She hears about it when nothing from
    // this source is getting through (a wrong secret) or the failures pile up.
    await tx`
      insert into relay.alerts (kind, target_id, message)
      select 'bad_signature', ${source.id},
             ${`${source.name} is sending requests that fail the signature check. ${reason} They are set aside, not delivered.`}
       where not exists (select 1 from relay.events where source_id = ${source.id} and status = 'accepted'
                            and received_at > now() - interval '1 hour')
          or (select count(*) from relay.events where source_id = ${source.id} and status = 'held'
                 and received_at > now() - interval '1 hour') >= ${HELD_WORTH_AN_ALERT}
      on conflict (kind, target_id) where resolved_at is null do nothing`;
    if (dropped.count > 0) {
      await tx`
        update relay.alerts set message = message || ' There are too many to keep, so the oldest are being dropped.'
         where kind = 'bad_signature' and target_id = ${source.id} and resolved_at is null
           and message not like '%being dropped%'`;
    }
  });
  return { status: 401, outcome: "held", eventId: id, reason };
}

/** Accepts one held request, unless someone else just did or the real event arrived meanwhile. */
function release(sql: Sql, sourceId: string, id: string, providerEventId: string | null) {
  return sql.begin(async (tx) => {
    // A second release of the same request waits here, then finds nothing held.
    const [mine] = await tx`select 1 from relay.events where id = ${id} and status = 'held' for update`;
    if (!mine) return false;
    const [twin] = await tx`
      select 1 from relay.events where source_id = ${sourceId} and status = 'accepted'
         and provider_event_id = ${providerEventId}`;
    if (twin) {
      await tx`delete from relay.events where id = ${id}`;
      return false;
    }
    await tx`update relay.events set status = 'accepted', held_reason = null where id = ${id}`;
    await queue(tx, id, sourceId);
    return true;
  });
}

/**
 * Re-checks set-aside requests, for example after a wrong secret was fixed, and
 * delivers the ones that now pass.
 */
export async function releaseHeld(sql: Sql, sourceId: string): Promise<{ released: number; stillHeld: number }> {
  const [source] = await sql<Source[]>`
    select id, name, kind, secret, id_header from relay.sources where id = ${sourceId}`;
  if (!source) return { released: 0, stillHeld: 0 };

  const held = await sql<{ id: string }[]>`
    select id from relay.events where source_id = ${sourceId} and status = 'held' order by received_at`;
  let released = 0;
  let stillHeld = 0;
  // One payload at a time: together they may not fit in memory.
  for (const { id } of held) {
    const [event] = await sql<{ headers: Headers; body: Buffer; provider_event_id: string | null }[]>`
      select headers, body, provider_event_id from relay.events where id = ${id} and status = 'held'`;
    if (!event) continue;
    if (!verify(source.kind, source.secret, event.headers, event.body, null).ok) {
      stillHeld++;
      continue;
    }
    try {
      if (await release(sql, sourceId, id, event.provider_event_id)) released++;
    } catch (error) {
      // The sender's own retry was accepted between the check and the update.
      if ((error as { code?: string }).code !== "23505") throw error;
      await sql`delete from relay.events where id = ${id} and status = 'held'`;
    }
  }
  if (stillHeld === 0) {
    await sql`
      update relay.alerts set resolved_at = now()
       where kind = 'bad_signature' and target_id = ${sourceId} and resolved_at is null`;
  }
  return { released, stillHeld };
}
