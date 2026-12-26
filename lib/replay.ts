import type { Sql } from "./db.ts";
import { type EventFilter, where } from "./filters.ts";
import type { Query } from "./sql.ts";

/** What to send again. */
export type Target =
  | { deliveryId: number }
  | { eventIds: string[]; appId?: string }
  | { outageId: number; unfinishedOnly?: boolean }
  | { filter: EventFilter };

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
    : sql`${target.filter.appId ? sql`d.app_id = ${target.filter.appId}` : sql`true`}
          ${target.filter.status === "failed" ? sql`and d.status = 'failed'` : sql``}
          ${target.filter.status === "waiting" ? sql`and d.status = 'pending'` : sql``}
          ${target.filter.status === "delivered" ? sql`and d.status = 'delivered'` : sql``}
          and d.event_id in (select e.id from relay.events e where true ${where(sql, target.filter)})`;
  return sql`
    select d.id from relay.deliveries d join relay.events e on e.id = d.event_id
     where d.status <> 'sending' and e.status = 'accepted' and e.body_trimmed_at is null and ${scope}`;
}

/** How many deliveries a replay would send, so it can be shown before doing it. */
export async function countReplay(sql: Sql, target: Target): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from (${selection(sql, target)}) as s`;
  return n;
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
             delivered_at = null, failed_at = null
       where id in (${selection(tx, target)}) and status <> 'sending'`;
    return result.count;
  });
}
