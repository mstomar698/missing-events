-- A new alert: deliveries that keep failing while the app is not down and nothing has given up.
alter table relay.alerts drop constraint alerts_kind_check;
alter table relay.alerts add constraint alerts_kind_check
  check (kind in ('app_down', 'needs_you', 'bad_signature', 'source_quiet', 'retrying'));

-- The apps that alert is about. Raising it, closing it and waking the worker for it all read
-- this, so they cannot disagree. A down or paused app is not here.
create view relay.failing_apps with (security_invoker = true) as
  select a.id as app_id, a.name, count(*)::int as failing,
         min(d.failing_since) <= now() - make_interval(secs => a.alert_after_s) as due
    from relay.apps a join relay.deliveries d on d.app_id = a.id
   where a.state = 'up' and d.status in ('pending', 'sending') and d.failing_since is not null
     -- Once it has given up on some and nothing has got through since, "gave up" covers it.
     and not exists (
       select 1 from relay.deliveries g
        where g.app_id = a.id and g.status = 'failed'
          and not exists (select 1 from relay.attempts o
                           where o.app_id = a.id and o.outcome = 'ok' and o.finished_at > g.failed_at))
   group by a.id;

-- As before, and also when that alert is due.
create or replace function relay.work_due() returns boolean language sql stable set search_path = relay as $$
  select
    exists (select 1 from deliveries d join apps a on a.id = d.app_id
             where a.state = 'up' and d.status = 'pending' and d.next_attempt_at <= now())
    or exists (select 1 from apps a where a.state = 'down' and a.next_probe_at <= now()
             and exists (select 1 from deliveries d where d.app_id = a.id and d.status = 'pending'))
    or exists (select 1 from deliveries where status = 'sending' and lease_until < now())
    or exists (select 1 from outages o join apps a on a.id = o.app_id
             where a.state <> 'paused' and o.ended_at is null
             and o.started_at <= now() - make_interval(secs => a.alert_after_s)
             and not exists (select 1 from alerts where kind = 'app_down' and target_id = a.id and resolved_at is null))
    or exists (select 1 from failing_apps f where f.due
             and not exists (select 1 from alerts where kind = 'retrying' and target_id = f.app_id and resolved_at is null))
    or exists (select 1 from alerts, settings where alert_webhook_url is not null
             and notified_at is null and resolved_at is null and notify_attempts < 12 and notify_after <= now())
    or exists (select 1 from sources s where s.quiet_after_s is not null
             and coalesce(s.last_received_at, s.created_at) <= now() - make_interval(secs => s.quiet_after_s)
             and not exists (select 1 from alerts where kind = 'source_quiet' and target_id = s.id and resolved_at is null))
$$;
