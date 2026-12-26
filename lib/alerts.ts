import { fetch } from "undici";
import type { Sql } from "./db.ts";
import { outbound, urlProblem } from "./net.ts";

/** Keep in step with work_due() in the database. */
const MAX_TRIES = 12;

/** Opens and closes alerts to match what is true now, then sends new ones. */
export async function updateAlerts(sql: Sql): Promise<void> {
  // An app down longer than it was given to recover on its own.
  await sql`
    insert into relay.alerts (kind, target_id, message)
    select 'app_down', a.id,
           a.name || ' is not accepting events (' || o.reason || '). Events are being held and will be sent when it recovers.'
      from relay.outages o join relay.apps a on a.id = o.app_id
     where a.state <> 'paused' and o.ended_at is null
       and o.started_at <= now() - make_interval(secs => a.alert_after_s)
    on conflict (kind, target_id) where resolved_at is null do nothing`;

  // Events that used up their retries: one alert per app, not per event.
  await sql`
    insert into relay.alerts (kind, target_id, message)
    select 'needs_you', a.id,
           count(*) || case when count(*) = 1 then ' delivery' else ' deliveries' end || ' to ' || a.name
             || ' gave up after all ' || case when count(*) = 1 then 'its' else 'their' end || ' retries. Fix the cause, then send '
             || case when count(*) = 1 then 'it' else 'them' end || ' again.'
      from relay.deliveries d join relay.apps a on a.id = d.app_id
     where d.status = 'failed'
     group by a.id, a.name
    on conflict (kind, target_id) where resolved_at is null do update set message = excluded.message`;
  await sql`
    update relay.alerts set resolved_at = now()
     where kind = 'needs_you' and resolved_at is null
       and not exists (select 1 from relay.deliveries where app_id = target_id and status = 'failed')`;

  // Failing for longer than the app's delay, but not down and not yet given up on. An app
  // that refuses each event is never marked down, and would otherwise be silent for hours.
  await sql`
    update relay.alerts set resolved_at = now()
     where kind = 'retrying' and resolved_at is null
       and not exists (select 1 from relay.failing_apps where app_id = target_id)`;
  await sql`
    insert into relay.alerts (kind, target_id, message)
    select 'retrying', f.app_id,
           f.failing || case when f.failing = 1 then ' delivery' else ' deliveries' end || ' to ' || f.name
             || case when f.failing = 1 then ' keeps' else ' keep' end
             || ' failing. Last answer: ' || coalesce(last.status_code::text || '.', last.error, 'none.')
             || ' We are still retrying.'
      from relay.failing_apps f
      left join lateral (
        select t.status_code, t.error from relay.attempts t join relay.deliveries d on d.id = t.delivery_id
         where t.app_id = f.app_id and d.failing_since is not null and t.outcome in ('rejected', 'unavailable', 'unknown')
         order by t.finished_at desc limit 1) as last on true
     where f.due or exists (select 1 from relay.alerts
                             where kind = 'retrying' and target_id = f.app_id and resolved_at is null)
    on conflict (kind, target_id) where resolved_at is null do update set message = excluded.message`;

  // A source that stopped sending, for instance a removed Shopify subscription.
  await sql`
    insert into relay.alerts (kind, target_id, message)
    select 'source_quiet', s.id,
           'Nothing has arrived from ' || s.name || ' for longer than expected. Check that it is still subscribed.'
      from relay.sources s
     where s.quiet_after_s is not null
       and coalesce(s.last_received_at, s.created_at) <= now() - make_interval(secs => s.quiet_after_s)
    on conflict (kind, target_id) where resolved_at is null do nothing`;

  await notify(sql);
}

/** Posts unsent alerts to the Slack or Discord style webhook, if one is set. */
async function notify(sql: Sql): Promise<void> {
  const [settings] = await sql<{ alert_webhook_url: string | null }[]>`select alert_webhook_url from relay.settings`;
  const url = settings?.alert_webhook_url;
  if (!url || urlProblem(url)) return;

  // Claim first so two workers do not send the same alert. A claim only puts
  // off the next try (30 s, then doubling to an hour), so an alert whose send
  // is cut short or refused is tried again, about 5 hours' worth in all.
  const due = await sql<{ id: number; message: string }[]>`
    update relay.alerts
       set notify_after = now() + make_interval(secs => least(30 * power(2, notify_attempts), 3600)),
           notify_attempts = notify_attempts + 1
     where id in (select id from relay.alerts
                   where notified_at is null and resolved_at is null and notify_attempts < ${MAX_TRIES}
                     and notify_after <= now()
                   order by id limit 10 for update skip locked)
    returning id, message`;

  for (const alert of due) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Slack reads "text", Discord reads "content".
        body: JSON.stringify({ text: alert.message, content: alert.message }),
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        dispatcher: outbound,
      });
      if (!response.ok) throw new Error(`The alert webhook answered ${response.status}.`);
      await sql`update relay.alerts set notified_at = now(), notify_error = null where id = ${alert.id}`;
    } catch (error) {
      await sql`update relay.alerts set notify_error = ${(error as Error).message} where id = ${alert.id}`;
    }
  }
}
