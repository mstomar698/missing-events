import type { Sql } from "./db.ts";
import { type EventFilter, where } from "./filters.ts";
import type { Query } from "./sql.ts";

/** What to send again. */
export type Target =
  | { deliveryId: number }
  | { eventIds: string[]; appId?: string }
  | { outageId: number; unfinishedOnly?: boolean }
  | { filter: EventFilter }
  /** Events from the app's sources that it was never sent, say from before it was added. */
  | { missedBy: string };

/**
 * The deliveries a target covers. Anything being sent right now is left alone,
 * and so is anything whose payload has been trimmed.
 */
function selection(sql: Sql, target: Target): Query {
  const scope =
    "deliveryId" in target ? sql`d.id = ${target.deliveryId}`
    : "eventIds" in target
      ? sql`d.event_id in ${sql(target.eventIds.length ? target.eventIds : [""])}
            ${target.appId ? sql`and d.app_id = ${target.appId}` : sql``}`
    : "outageId" in target
      ? sql`d.id in (select delivery_id from relay.outage_deliveries where outage_id = ${target.outageId})
            ${target.unfinishedOnly ? sql`and d.status <> 'delivered'` : sql``}`
    : "missedBy" in target ? sql`false`
    : sql`${target.filter.appId ? sql`d.app_id = ${target.filter.appId}` : sql`true`}
          ${target.filter.status === "failed" ? sql`and d.status = 'failed'` : sql``}
          ${target.filter.status === "waiting" ? sql`and d.status = 'pending'` : sql``}
          ${target.filter.status === "delivered" ? sql`and d.status = 'delivered'` : sql``}
          and d.event_id in (select e.id from relay.events e where true ${where(sql, target.filter)})`;
  return sql`
    select d.id from relay.deliveries d join relay.events e on e.id = d.event_id
     where d.status <> 'sending' and e.status = 'accepted' and e.body_trimmed_at is null and ${scope}`;
}

/**
 * Deliveries the target asks for that do not exist yet: an event chosen for an
 * app it never went to, or everything an app missed.
 */
function unsent(sql: Sql, target: Target): Query | null {
  const missing = sql`
    e.status = 'accepted' and e.body_trimmed_at is null
    and not exists (select 1 from relay.deliveries d where d.event_id = e.id and d.app_id = a.id)`;
  if ("missedBy" in target) {
    return sql`
      select e.id, a.id from relay.apps a
        join relay.routes r on r.app_id = a.id
        join relay.events e on e.source_id = r.source_id
       where a.id = ${target.missedBy} and ${missing}
       order by e.received_at`;
  }
  if ("eventIds" in target && target.appId && target.eventIds.length) {
    return sql`
      select e.id, a.id from relay.apps a, relay.events e
       where a.id = ${target.appId} and e.id in ${sql(target.eventIds)} and ${missing}
       order by e.received_at`;
  }
  return null;
}

/** How many deliveries a replay would send, so it can be shown before doing it. */
export async function countReplay(sql: Sql, target: Target): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from (${selection(sql, target)}) as s`;
  const missing = unsent(sql, target);
  if (!missing) return n;
  const [{ m }] = await sql<{ m: number }[]>`select count(*)::int as m from (${missing}) as s`;
  return n + m;
}

/**
 * Queues deliveries again with a fresh retry schedule. They go through the same
 * queue as everything else, so an app's limits still apply. The event ID does
 * not change, so an app that already handled one can ignore it.
 */
export async function replay(sql: Sql, target: Target): Promise<number> {
  return sql.begin(async (tx) => {
    // Apps first, the order the worker locks in, so the two cannot deadlock.
    await tx`
      select 1 from relay.apps
       where id in (select app_id from relay.deliveries where id in (${selection(tx, target)}))
       order by id for no key update`;
    const result = await tx`
      update relay.deliveries set status = 'pending', tries = 0, next_trigger = 'replay', next_attempt_at = now(),
             delivered_at = null, failed_at = null, failing_since = null
       where id in (${selection(tx, target)}) and status <> 'sending'`;
    const missing = unsent(tx, target);
    if (!missing) return result.count;
    const added = await tx`
      insert into relay.deliveries (event_id, app_id, next_trigger)
      select id, app_id, 'replay' from (${missing}) as s (id, app_id)
      on conflict (event_id, app_id) do nothing`;
    return result.count + added.count;
  });
}
