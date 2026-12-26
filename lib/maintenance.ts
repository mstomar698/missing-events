import type { Sql } from "./db.ts";

const KEEP_PAYLOADS_DAYS = 14;

/** Keeps a small database from filling up. Only finished events lose their payload. */
export async function tidy(sql: Sql) {
  const trimmed = await sql`
    update relay.events e set body = ''::bytea, body_trimmed_at = now()
     where e.body_trimmed_at is null and e.status = 'accepted'
       and e.received_at < now() - make_interval(days => ${KEEP_PAYLOADS_DAYS})
       -- Finished means some app was sent it. One that went nowhere may still be sent.
       and exists (select 1 from relay.deliveries d where d.event_id = e.id)
       and not exists (select 1 from relay.deliveries d where d.event_id = e.id and d.status <> 'delivered')`;
  await sql`delete from relay.demo_received where received_at < now() - interval '2 days'`;
  const [{ scheduler }] = await sql`select to_regclass('cron.job_run_details') is not null as scheduler`;
  if (scheduler) await sql`delete from cron.job_run_details where end_time < now() - interval '1 day'`;
  return { trimmed: trimmed.count };
}
