-- When a delivery's current run of failures began. Null until a send fails, and again once one works.
alter table relay.deliveries add column failing_since timestamptz;
update relay.deliveries set failing_since = last_attempt_at where status in ('pending', 'sending') and tries > 0;
create index deliveries_failing on relay.deliveries (app_id) where failing_since is not null;
