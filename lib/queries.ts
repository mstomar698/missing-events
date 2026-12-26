import type { Sql } from "./db.ts";
import { type EventFilter, where } from "./filters.ts";

export type DeliveryStatus = "pending" | "sending" | "delivered" | "failed";
export type AppRow = {
  id: string;
  name: string;
  url: string;
  state: "up" | "down" | "paused";
  stateSince: Date;
  signingSecret: string;
  timeoutMs: number;
  maxConcurrency: number;
  waiting: number;
  /** Of those waiting, the ones that have failed and will be tried again. */
  retrying: number;
  failed: number;
  delivered: number;
};
export type EventRow = {
  id: string;
  source: string;
  type: string | null;
  customer: string | null;
  reference: string | null;
  status: "accepted" | "held";
  receivedAt: Date;
  repeatCount: number;
  amountMinor: number | null;
  currency: string | null;
  deliveries: Array<{ app: string; appId: string; appState: AppRow["state"]; status: DeliveryStatus; retrying: boolean }>;
};
export type Alert = { id: number; kind: string; targetId: string; message: string; openedAt: Date; notifyError: string | null };

export const PAGE_SIZE = 50;

export async function listApps(sql: Sql) {
  return sql<AppRow[]>`
    select a.id, a.name, a.url, a.state, a.state_since as "stateSince", a.signing_secret as "signingSecret",
           a.timeout_ms as "timeoutMs", a.max_concurrency as "maxConcurrency",
           count(d.id) filter (where d.status in ('pending', 'sending'))::int as waiting,
           count(d.id) filter (where d.status in ('pending', 'sending') and d.failing_since is not null)::int as retrying,
           count(d.id) filter (where d.status = 'failed')::int as failed,
           count(d.id) filter (where d.status = 'delivered')::int as delivered
      from relay.apps a left join relay.deliveries d on d.app_id = a.id
     group by a.id order by a.name`;
}

/** For each app, how many events from its sources it was never sent. */
export async function missedByApp(sql: Sql) {
  const rows = await sql<{ appId: string; missed: number }[]>`
    select r.app_id as "appId", count(*)::int as missed
      from relay.routes r join relay.events e on e.source_id = r.source_id
     where e.status = 'accepted' and e.body_trimmed_at is null
       and not exists (select 1 from relay.deliveries d where d.event_id = e.id and d.app_id = r.app_id)
     group by r.app_id`;
  return new Map(rows.map((r) => [r.appId, r.missed]));
}

export async function openAlerts(sql: Sql) {
  return sql<Alert[]>`
    select id, kind, target_id as "targetId", message, opened_at as "openedAt", notify_error as "notifyError"
      from relay.alerts where resolved_at is null order by opened_at`;
}

export type OutageRow = {
  id: number;
  appId: string;
  app: string;
  appState: "up" | "down" | "paused";
  reason: string;
  startedAt: Date;
  endedAt: Date | null;
  events: number;
  unfinished: number;
  customers: number;
};

export async function listOutages(sql: Sql, limit = 50) {
  return sql<OutageRow[]>`
    select o.id, a.id as "appId", a.name as app, a.state as "appState", o.reason, o.started_at as "startedAt", o.ended_at as "endedAt",
           count(d.id)::int as events,
           count(d.id) filter (where d.status <> 'delivered')::int as unfinished,
           count(distinct lower(e.customer))::int as customers
      from relay.outages o
      join relay.apps a on a.id = o.app_id
      left join relay.outage_deliveries od on od.outage_id = o.id
      left join relay.deliveries d on d.id = od.delivery_id
      left join relay.events e on e.id = d.event_id
     group by o.id, a.id
     order by (o.ended_at is null) desc, o.started_at desc
     limit ${limit}`;
}

export async function listEvents(sql: Sql, filter: EventFilter, page = 1, size = PAGE_SIZE) {
  const rows = await sql<EventRow[]>`
    select e.id, s.name as source, e.type, e.customer, e.reference, e.status,
           e.received_at as "receivedAt", e.repeat_count as "repeatCount",
           e.amount_minor as "amountMinor", e.currency,
           coalesce((select json_agg(json_build_object('app', a.name, 'appId', a.id, 'appState', a.state, 'status', d.status,
                                             'retrying', d.failing_since is not null) order by a.name)
                       from relay.deliveries d join relay.apps a on a.id = d.app_id where d.event_id = e.id), '[]') as deliveries
      from relay.events e join relay.sources s on s.id = e.source_id
     where true ${where(sql, filter)}
     order by e.received_at desc, e.id
     limit ${size} offset ${(page - 1) * size}`;
  const [{ total }] = await sql<{ total: number }[]>`
    select count(*)::int as total from relay.events e where true ${where(sql, filter)}`;
  return { rows, total };
}

export async function overview(sql: Sql) {
  const [alerts, apps, recent, [counts], [late], outages, [{ nowhere }]] = await Promise.all([
    openAlerts(sql),
    listApps(sql),
    listEvents(sql, {}, 1, 8),
    sql<{ accepted: number; held: number }[]>`
      select count(*) filter (where status = 'accepted')::int as accepted,
             count(*) filter (where status = 'held')::int as held
        from relay.events where received_at > now() - interval '24 hours'`,
    sql<{ seconds: number | null }[]>`
      select extract(epoch from now() - min(d.next_attempt_at))::int as seconds
        from relay.deliveries d join relay.apps a on a.id = d.app_id
       where d.status = 'pending' and a.state = 'up' and d.next_attempt_at <= now()`,
    // Open ones are listed first, so none that is open is cut off.
    listOutages(sql, 20),
    sql<{ nowhere: number }[]>`
      select count(*)::int as nowhere from relay.events e where true ${where(sql, { status: "nowhere" })}`,
  ]);
  return { alerts, apps, recent: recent.rows, counts, overdueSeconds: late.seconds ?? 0, outages, nowhere };
}

export type Attempt = {
  number: number;
  trigger: "auto" | "probe" | "replay";
  startedAt: string;
  outcome: "ok" | "rejected" | "unavailable" | "unknown" | null;
  statusCode: number | null;
  error: string | null;
  responseBody: string | null;
  durationMs: number | null;
};

export async function eventDetail(sql: Sql, id: string) {
  const [event] = await sql<
    Array<Omit<EventRow, "deliveries"> & {
      sourceId: string;
      headers: Record<string, string>;
      body: Buffer;
      heldReason: string | null;
      providerEventId: string | null;
      amountMinor: number | null;
      currency: string | null;
      trimmedAt: Date | null;
    }>
  >`
    select e.id, s.name as source, e.source_id as "sourceId", e.type, e.customer, e.reference, e.status,
           e.received_at as "receivedAt", e.repeat_count as "repeatCount", e.headers, e.body,
           e.held_reason as "heldReason", e.provider_event_id as "providerEventId",
           e.amount_minor as "amountMinor", e.currency, e.body_trimmed_at as "trimmedAt"
      from relay.events e join relay.sources s on s.id = e.source_id where e.id = ${id}`;
  if (!event) return null;

  const deliveries = await sql<
    Array<{ id: number; appId: string; app: string; appState: AppRow["state"]; status: DeliveryStatus; retrying: boolean; nextAttemptAt: Date; attempts: Attempt[] }>
  >`
    select d.id, a.id as "appId", a.name as app, a.state as "appState", d.status, d.failing_since is not null as retrying,
           d.next_attempt_at as "nextAttemptAt",
           coalesce((select json_agg(json_build_object(
                       'number', t.number, 'trigger', t.trigger, 'startedAt', t.started_at, 'outcome', t.outcome,
                       'statusCode', t.status_code, 'error', t.error, 'responseBody', t.response_body,
                       'durationMs', t.duration_ms) order by t.number)
                       from relay.attempts t where t.delivery_id = d.id), '[]') as attempts
      from relay.deliveries d join relay.apps a on a.id = d.app_id
     where d.event_id = ${id} order by a.name`;
  return { ...event, deliveries };
}
