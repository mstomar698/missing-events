-- Everything lives in its own schema so Supabase's public data API never sees it.
create schema if not exists relay;
set local search_path to relay;

-- Where events come from. The id is the unguessable part of the ingest URL.
create table sources (
  id              text primary key,
  name            text not null,
  kind            text not null check (kind in ('stripe', 'shopify', 'github', 'generic')),
  secret          text,                      -- the sender's signing secret
  id_header       text,                      -- generic only: header naming the event
  quiet_after_s   integer,                   -- alert if nothing arrives for this long
  created_at      timestamptz not null default now(),
  last_received_at timestamptz
);

-- Riya's receiving applications.
create table apps (
  id              text primary key,
  name            text not null,
  url             text not null,
  signing_secret  text not null,
  timeout_ms      integer not null default 10000 check (timeout_ms between 100 and 30000),
  max_concurrency integer not null default 4 check (max_concurrency between 1 and 20),
  retry_delays_s  integer[] not null default '{10,30,60,300,900,3600,10800,21600}',
  alert_after_s   integer not null default 120,
  state           text not null default 'up' check (state in ('up', 'down', 'paused')),
  state_since     timestamptz not null default now(),
  next_probe_at   timestamptz,
  probe_count     integer not null default 0,
  created_at      timestamptz not null default now()
);

create table routes (
  source_id text not null references sources on delete cascade,
  app_id    text not null references apps on delete cascade,
  primary key (source_id, app_id)
);

create table events (
  id                text primary key,
  source_id         text not null references sources on delete cascade,
  provider_event_id text,
  type              text,
  headers           jsonb not null,
  body              bytea not null,          -- exactly the bytes received
  status            text not null check (status in ('accepted', 'held')),
  held_reason       text,
  customer          text,                    -- null means the payload named nobody
  reference         text,
  amount_minor      bigint,
  currency          text,
  repeat_count      integer not null default 0,
  received_at       timestamptz not null default now(),
  body_trimmed_at   timestamptz
);
-- Only verified events take part in de-duplication, so a forged request cannot
-- claim an ID and make the real event look like a repeat.
create unique index events_once on events (source_id, provider_event_id)
  where status = 'accepted' and provider_event_id is not null;
create index events_recent on events (received_at desc);
create index events_by_source on events (source_id, received_at desc);

create table outages (
  id         bigint generated always as identity primary key,
  app_id     text not null references apps on delete cascade,
  started_at timestamptz not null,           -- first failure of the run
  down_at    timestamptz not null default now(),
  ended_at   timestamptz,
  reason     text not null
);
create unique index outages_one_open on outages (app_id) where ended_at is null;

-- One per event per app. This table is the queue.
create table deliveries (
  id              bigint generated always as identity primary key,
  event_id        text not null references events on delete cascade,
  app_id          text not null references apps on delete cascade,
  status          text not null default 'pending'
                  check (status in ('pending', 'sending', 'delivered', 'failed')),
  tries           integer not null default 0, -- counts against the retry schedule
  attempt_count   integer not null default 0, -- every send, including probes and replays
  next_attempt_at timestamptz not null default now(),
  lease_until     timestamptz,
  lease_token     uuid,
  last_attempt_at timestamptz,
  delivered_at    timestamptz,
  failed_at       timestamptz,
  outage_id       bigint references outages on delete set null,
  next_trigger    text not null default 'auto' check (next_trigger in ('auto', 'replay')),
  created_at      timestamptz not null default now(),
  unique (event_id, app_id)
);
create index deliveries_due on deliveries (app_id, next_attempt_at) where status = 'pending';
create index deliveries_in_flight on deliveries (app_id, lease_until) where status = 'sending';
create index deliveries_by_outage on deliveries (outage_id) where outage_id is not null;
create index deliveries_failed on deliveries (app_id) where status = 'failed';

-- Written before the request is sent, so a crash still leaves a trace.
create table attempts (
  id            bigint generated always as identity primary key,
  delivery_id   bigint not null references deliveries on delete cascade,
  app_id        text not null references apps on delete cascade,
  number        integer not null,
  trigger       text not null check (trigger in ('auto', 'probe', 'replay')),
  lease_token   uuid not null,
  started_at    timestamptz not null default clock_timestamp(),
  finished_at   timestamptz,
  outcome       text check (outcome in ('ok', 'rejected', 'unavailable', 'unknown')),
  status_code   integer,
  error         text,
  response_body text,
  duration_ms   integer
);
create index attempts_by_delivery on attempts (delivery_id, id);
create index attempts_by_app on attempts (app_id, finished_at desc);

-- At most one open alert per problem.
create table alerts (
  id              bigint generated always as identity primary key,
  kind            text not null check (kind in ('app_down', 'needs_you', 'bad_signature', 'source_quiet')),
  target_id       text not null,             -- app id or source id
  message         text not null,
  opened_at       timestamptz not null default now(),
  resolved_at     timestamptz,
  notified_at     timestamptz,
  notify_attempts integer not null default 0,
  notify_error    text
);
create unique index alerts_one_open on alerts (kind, target_id) where resolved_at is null;

create table settings (
  id                boolean primary key default true check (id),
  alert_webhook_url text
);
insert into settings default values;

-- The built-in receiving apps used to try the product.
create table demo_receivers (
  id      text primary key,
  mode    text not null default 'ok' check (mode in ('ok', 'fail', 'slow')),
  slow_ms integer not null default 15000
);

create table demo_received (
  id          bigint generated always as identity primary key,
  receiver_id text not null references demo_receivers on delete cascade,
  webhook_id  text not null,
  signature_ok boolean not null,
  answered    integer not null,
  received_at timestamptz not null default now()
);
create index demo_received_recent on demo_received (receiver_id, received_at desc);

-- The scheduler calls the worker only when this is true.
create function work_due() returns boolean language sql stable set search_path = relay as $$
  select
    exists (select 1 from deliveries d join apps a on a.id = d.app_id
             where a.state = 'up' and d.status = 'pending' and d.next_attempt_at <= now())
    or exists (select 1 from apps a where a.state = 'down' and a.next_probe_at <= now()
             and exists (select 1 from deliveries d where d.app_id = a.id and d.status = 'pending'))
    or exists (select 1 from deliveries where status = 'sending' and lease_until < now())
    or exists (select 1 from outages o join apps a on a.id = o.app_id
             where o.ended_at is null and o.started_at <= now() - make_interval(secs => a.alert_after_s)
             and not exists (select 1 from alerts where kind = 'app_down' and target_id = a.id and resolved_at is null))
    or exists (select 1 from alerts, settings where alert_webhook_url is not null
             and notified_at is null and resolved_at is null and notify_attempts < 5)
    or exists (select 1 from sources s where s.quiet_after_s is not null
             and coalesce(s.last_received_at, s.created_at) <= now() - make_interval(secs => s.quiet_after_s)
             and not exists (select 1 from alerts where kind = 'source_quiet' and target_id = s.id and resolved_at is null))
$$;
