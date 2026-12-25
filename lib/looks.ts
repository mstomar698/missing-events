import type { Sql } from "./db.ts";
import { listApps, listEvents, listOutages, openAlerts } from "./queries.ts";

/** The same live data for both design directions. */
export async function lookData(sql: Sql) {
  const [apps, recent, outages, alerts, ticks] = await Promise.all([
    listApps(sql),
    listEvents(sql, {}, 1, 14),
    listOutages(sql, 4),
    openAlerts(sql),
    sql<{ appId: string; status: string; at: Date; type: string | null; customer: string | null; eventId: string }[]>`
      select d.app_id as "appId", d.status, e.received_at as at, e.type, e.customer, e.id as "eventId"
        from relay.deliveries d join relay.events e on e.id = d.event_id
       where e.received_at > now() - interval '30 minutes'
       order by e.received_at desc limit 600`,
  ]);
  const spans = await sql<{ appId: string; startedAt: Date; endedAt: Date | null }[]>`
    select app_id as "appId", started_at as "startedAt", ended_at as "endedAt" from relay.outages
     where coalesce(ended_at, now()) > now() - interval '30 minutes'`;
  const sum = (key: "delivered" | "waiting" | "failed") => apps.reduce((total, a) => total + a[key], 0);
  const totals = { delivered: sum("delivered"), waiting: sum("waiting"), failed: sum("failed") };
  return { apps, recent: recent.rows, events: recent.total, outages, alerts, ticks, spans, totals };
}
