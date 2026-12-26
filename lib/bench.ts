import type { Sql } from "./db.ts";

export type Mode = "ok" | "fail" | "reject" | "slow";
export const MODES: Record<Mode, string> = { ok: "Succeed", fail: "Fail with 500", reject: "Refuse with 422", slow: "Too slow" };

export type Receiver = {
  id: string;
  name: string;
  mode: Mode;
  appState: "up" | "down" | "paused";
  retrying: number;
  gaveUp: number;
  requests: number;
  accepted: number;
  repeats: number;
};

/** The built-in apps and what they have seen, so repeats are visible. */
export async function receivers(sql: Sql) {
  return sql<Receiver[]>`
    select r.id, a.name, r.mode, a.state as "appState",
           (select count(*)::int from relay.deliveries d
             where d.app_id = a.id and d.status in ('pending', 'sending') and d.failing_since is not null) as retrying,
           (select count(*)::int from relay.deliveries d where d.app_id = a.id and d.status = 'failed') as "gaveUp",
           count(g.id)::int as requests,
           count(g.id) filter (where g.answered = 200)::int as accepted,
           (count(g.id) filter (where g.answered = 200) - count(distinct g.webhook_id) filter (where g.answered = 200))::int as repeats
      from relay.demo_receivers r
      join relay.apps a on a.id = 'app_demo_' || r.id
      left join relay.demo_received g on g.receiver_id = r.id
     group by r.id, a.id, a.name, r.mode, a.state
     order by a.name`;
}

export async function setMode(sql: Sql, id: string, mode: string) {
  if (!(mode in MODES)) return;
  await sql`update relay.demo_receivers set mode = ${mode} where id = ${id}`;
}

export async function countRecorded(sql: Sql, eventIds: string[]) {
  if (eventIds.length === 0) return 0;
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from relay.events where id in ${sql(eventIds)}`;
  return n;
}

/** Removes all events and their history. Apps and sources stay. */
export async function clearEvents(sql: Sql) {
  await sql.begin(async (tx) => {
    // Apps first, the order the worker locks in, so the two cannot deadlock.
    await tx`select 1 from relay.apps order by id for no key update`;
    await tx`delete from relay.alerts`;
    await tx`delete from relay.outages`;
    await tx`delete from relay.events`;
    await tx`delete from relay.demo_received`;
    await tx`update relay.demo_receivers set mode = 'ok'`;
    await tx`update relay.apps set state = 'up', state_since = now(), probe_count = 0, next_probe_at = null`;
    await tx`update relay.sources set last_received_at = null`;
  });
}
