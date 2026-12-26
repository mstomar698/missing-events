-- Tries to post an alert are spaced out, so a short webhook outage does not use them all.
alter table relay.alerts add column notify_after timestamptz not null default now();

-- As before, but waits for an alert's next try, and leaves paused apps alone.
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
    or exists (select 1 from alerts, settings where alert_webhook_url is not null
             and notified_at is null and resolved_at is null and notify_attempts < 12 and notify_after <= now())
    or exists (select 1 from sources s where s.quiet_after_s is not null
             and coalesce(s.last_received_at, s.created_at) <= now() - make_interval(secs => s.quiet_after_s)
             and not exists (select 1 from alerts where kind = 'source_quiet' and target_id = s.id and resolved_at is null))
$$;
