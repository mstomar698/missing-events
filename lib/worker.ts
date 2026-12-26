import { updateAlerts } from "./alerts.ts";
import type { Sql } from "./db.ts";
import { type Result, send } from "./send.ts";
import type { Query } from "./sql.ts";
import type { Headers } from "./verify.ts";

/** Failures across this many different events mean the app, not the event, is at fault. */
const DOWN_AFTER_EVENTS = 3;
const MAX_PROBE_GAP_S = 60;
/** A new failure this soon after recovery continues the previous outage. */
const SAME_OUTAGE_S = 120;
const LEASE_MARGIN_S = 20;

type Tx = Sql;
type Trigger = "auto" | "probe" | "replay";

export type Claim = {
  deliveryId: number;
  appId: string;
  number: number;
  trigger: Trigger;
  token: string;
  eventId: string;
  headers: Headers;
  body: Buffer;
  url: string;
  secret: string;
  timeoutMs: number;
};

type App = {
  id: string;
  url: string;
  signing_secret: string;
  timeout_ms: number;
  max_concurrency: number;
  state: "up" | "down" | "paused";
  probe_due: boolean;
};

/**
 * Takes the next deliveries for one app. The row lock on the app makes the
 * concurrency limit hold across every worker running at the same time.
 */
export async function claim(sql: Sql, appId: string): Promise<Claim[]> {
  return sql.begin(async (tx) => {
    // "no key update" lets ingest keep adding deliveries while this is held.
    const [app] = await tx<App[]>`
      select id, url, signing_secret, timeout_ms, max_concurrency, state,
             coalesce(next_probe_at <= now(), true) as probe_due
        from relay.apps where id = ${appId} and state <> 'paused'
         for no key update skip locked`;
    if (!app) return [];

    const [{ busy }] = await tx<{ busy: number }[]>`
      select count(*)::int as busy from relay.deliveries where app_id = ${appId} and status = 'sending'`;

    let picked: { id: number }[];
    if (app.state === "down") {
      if (busy > 0 || !app.probe_due) return [];
      // Rotate: try whatever has waited longest since its last attempt, so one
      // bad event cannot be the only thing ever tried.
      picked = await tx<{ id: number }[]>`
        select id from relay.deliveries where app_id = ${appId} and status = 'pending'
         order by last_attempt_at asc nulls first, id limit 1 for update skip locked`;
    } else {
      const room = app.max_concurrency - busy;
      if (room <= 0) return [];
      picked = await tx<{ id: number }[]>`
        select id from relay.deliveries
         where app_id = ${appId} and status = 'pending' and next_attempt_at <= now()
         order by next_attempt_at, id limit ${room} for update skip locked`;
    }
    if (picked.length === 0) return [];

    const lease = app.timeout_ms / 1000 + LEASE_MARGIN_S;
    const rows = await tx<
      { id: number; number: number; trigger: Trigger; token: string; event_id: string; headers: Headers; body: Buffer }[]
    >`
      with leased as (
        update relay.deliveries d
           set status = 'sending', lease_token = gen_random_uuid(),
               lease_until = now() + make_interval(secs => ${lease}),
               attempt_count = d.attempt_count + 1, last_attempt_at = now()
         where d.id in ${tx(picked.map((p) => p.id))}
        returning d.id, d.event_id, d.app_id, d.attempt_count, d.lease_token, d.next_trigger
      ), recorded as (
        insert into relay.attempts (delivery_id, app_id, number, trigger, lease_token)
        select id, app_id, attempt_count, coalesce(${app.state === "down" ? "probe" : null}::text, next_trigger), lease_token
          from leased
        returning delivery_id, trigger
      )
      select l.id, l.attempt_count as number, r.trigger, l.lease_token as token, l.event_id, e.headers, e.body
        from leased l
        join recorded r on r.delivery_id = l.id
        join relay.events e on e.id = l.event_id
       order by l.id`;

    return rows.map((r) => ({
      deliveryId: r.id,
      appId,
      number: r.number,
      trigger: r.trigger,
      token: r.token,
      eventId: r.event_id,
      headers: r.headers,
      body: r.body,
      url: app.url,
      secret: app.signing_secret,
      timeoutMs: app.timeout_ms,
    }));
  });
}

type Done = Pick<Claim, "deliveryId" | "appId" | "number" | "trigger" | "token">;

/**
 * The common case, in one statement and without the app's lock, so successes for
 * one app do not queue behind each other. Freeing a place cannot break the
 * concurrency limit. It declines if the app is down, because bringing it back
 * does need the lock.
 */
async function recordSuccess(sql: Sql, claimed: Done, result: Result): Promise<boolean> {
  const recorded = await sql`
    with done as (
      update relay.deliveries
         set status = 'delivered', delivered_at = now(), failed_at = null, failing_since = null,
             lease_token = null, lease_until = null, next_trigger = 'auto'
       where id = ${claimed.deliveryId} and lease_token = ${claimed.token}
         and exists (select 1 from relay.apps where id = ${claimed.appId} and state <> 'down')
      returning id
    )
    update relay.attempts t
       set finished_at = clock_timestamp(), outcome = 'ok', status_code = ${result.statusCode},
           response_body = ${result.responseBody}, duration_ms = ${result.durationMs}
      from done where t.delivery_id = done.id and t.number = ${claimed.number}`;
  return recorded.count > 0;
}

/** Records what happened to a send and decides what happens next. */
export async function finish(sql: Sql, claimed: Done, result: Result): Promise<void> {
  if (result.outcome === "ok" && (await recordSuccess(sql, claimed, result))) return;
  await sql.begin(async (tx) => {
    // Held until commit, so changes to an app's state happen one at a time.
    const [app] = await tx<{ state: string; probe_count: number; retry_delays_s: number[] }[]>`
      select state, probe_count, retry_delays_s from relay.apps where id = ${claimed.appId} for no key update`;
    if (!app) return;

    // Delivery before attempt, the same order recordSuccess takes them in.
    const [delivery] = await tx<{ tries: number; lease_token: string | null }[]>`
      select tries, lease_token from relay.deliveries where id = ${claimed.deliveryId} for update`;
    await tx`
      update relay.attempts
         set finished_at = clock_timestamp(), outcome = ${result.outcome}, status_code = ${result.statusCode},
             error = ${result.error}, response_body = ${result.responseBody}, duration_ms = ${result.durationMs}
       where delivery_id = ${claimed.deliveryId} and number = ${claimed.number}
         ${result.outcome === "unknown" ? tx`and outcome is null` : tx``}`;
    // The lease ran out and someone else owns this delivery now.
    if (!delivery || delivery.lease_token !== claimed.token) return;

    const release = tx`lease_token = null, lease_until = null, next_trigger = 'auto'`;

    if (result.outcome === "ok") {
      await tx`
        update relay.deliveries set status = 'delivered', delivered_at = now(), failed_at = null, failing_since = null, ${release}
         where id = ${claimed.deliveryId}`;
      if (app.state === "down") await markUp(tx, claimed.appId);
      return;
    }

    // The first failure of a run is kept, so it can be told how long this has gone on.
    await tx`
      update relay.deliveries set failing_since = coalesce(failing_since, last_attempt_at)
       where id = ${claimed.deliveryId}`;

    if (app.state === "down") {
      // The app is known to be down, so nothing uses up a retry.
      await tx`
        update relay.deliveries set status = 'pending', next_attempt_at = now(), ${release}
         where id = ${claimed.deliveryId}`;
      if (claimed.trigger === "probe") {
        if (result.outcome === "rejected") return markUp(tx, claimed.appId);
        const gap = Math.min(MAX_PROBE_GAP_S, 5 * 2 ** Math.min(app.probe_count, 6));
        await tx`
          update relay.apps set probe_count = probe_count + 1, next_probe_at = now() + make_interval(secs => ${gap})
           where id = ${claimed.appId}`;
      }
      return;
    }

    const tries = delivery.tries + 1;
    const delay = app.retry_delays_s[tries - 1];
    if (delay === undefined) {
      await tx`
        update relay.deliveries set status = 'failed', tries = ${tries}, failed_at = now(), ${release}
         where id = ${claimed.deliveryId}`;
    } else {
      // Spread retries out so they do not all land in the same second.
      const jittered = delay * (0.9 + Math.random() * 0.2);
      await tx`
        update relay.deliveries
           set status = 'pending', tries = ${tries}, next_attempt_at = now() + make_interval(secs => ${jittered}), ${release}
         where id = ${claimed.deliveryId}`;
    }
    // A send already under way when the app was paused must not unpause it.
    if (result.outcome === "unavailable" && app.state === "up") await markDownIfFailing(tx, claimed.appId, result);
  });
}

/**
 * True for a delivery that failed, saw the app answer something else, and has
 * not succeeded since. The fault is likely in that event, so its next failure
 * says nothing about the app.
 */
const suspect = (tx: Tx, appId: string, delivery: Query) => tx`
  exists (select 1 from relay.attempts p
           where p.delivery_id = ${delivery} and p.outcome = 'unavailable'
             and p.started_at < (select max(finished_at) from relay.attempts
                                  where app_id = ${appId} and outcome in ('ok', 'rejected'))
             and not exists (select 1 from relay.attempts o
                              where o.delivery_id = p.delivery_id and o.outcome = 'ok' and o.id > p.id))`;

/**
 * Looks at the failures since the app last answered. Several different events
 * failing, or a run older than the alert delay, means the app is down.
 */
async function markDownIfFailing(tx: Tx, appId: string, result: Result) {
  const [run] = await tx<{ events: number; attempts: number; since: Date | null; long: boolean }[]>`
    with app as (select state_since, alert_after_s from relay.apps where id = ${appId}),
    answered as (
      select max(finished_at) as at from relay.attempts where app_id = ${appId} and outcome in ('ok', 'rejected')
    )
    select count(distinct t.delivery_id)::int as events, count(*)::int as attempts, min(t.started_at) as since,
           coalesce(min(t.started_at) <= now() - make_interval(secs => (select alert_after_s from app)), false) as long
      from relay.attempts t, app, answered
     where t.app_id = ${appId} and t.outcome = 'unavailable'
       and t.started_at >= greatest(app.state_since, coalesce(answered.at, app.state_since))
       and not ${suspect(tx, appId, tx`t.delivery_id`)}`;
  if (run.events < DOWN_AFTER_EVENTS && !(run.long && run.attempts >= DOWN_AFTER_EVENTS)) return;

  const reason = result.statusCode ? `it answers ${result.statusCode}` : (result.error ?? "it cannot be reached");
  await tx`
    update relay.apps set state = 'down', state_since = now(), probe_count = 0, next_probe_at = now() + interval '5 seconds'
     where id = ${appId}`;

  // An app that falls over again straight away is the same outage, and the same alert.
  const [reopened] = await tx<{ id: number }[]>`
    update relay.outages set ended_at = null
     where id = (select id from relay.outages
                  where app_id = ${appId} and ended_at > now() - make_interval(secs => ${SAME_OUTAGE_S})
                  order by ended_at desc limit 1)
    returning id`;
  if (reopened) {
    await tx`
      update relay.alerts set resolved_at = null
       where id = (select id from relay.alerts
                    where kind = 'app_down' and target_id = ${appId}
                      and resolved_at > now() - make_interval(secs => ${SAME_OUTAGE_S})
                    order by resolved_at desc limit 1)`;
  }
  const outageId =
    reopened?.id ??
    (
      await tx<{ id: number }[]>`
        insert into relay.outages (app_id, started_at, reason) values (${appId}, ${run.since ?? new Date()}, ${reason})
        returning id`
    )[0].id;
  await include(tx, appId, outageId);
  // A suspect keeps its count, or it would never be given up on.
  await tx`
    update relay.deliveries d set tries = 0
     where d.app_id = ${appId} and d.status in ('pending', 'sending') and not ${suspect(tx, appId, tx`d.id`)}`;
}

/** Adds everything still waiting for the app to an outage. */
async function include(tx: Tx, appId: string, outageId: number) {
  await tx`
    insert into relay.outage_deliveries (outage_id, delivery_id)
    select ${outageId}, id from relay.deliveries where app_id = ${appId} and status in ('pending', 'sending')
    on conflict do nothing`;
}

/** Ends the outage and makes the backlog due, oldest first. */
async function markUp(tx: Tx, appId: string) {
  await tx`
    update relay.apps set state = 'up', state_since = now(), probe_count = 0, next_probe_at = null where id = ${appId}`;
  const [outage] = await tx<{ id: number }[]>`
    update relay.outages set ended_at = now() where app_id = ${appId} and ended_at is null returning id`;
  // Includes events that arrived while the outage was being detected.
  if (outage) await include(tx, appId, outage.id);
  await tx`
    update relay.deliveries d set next_attempt_at = e.received_at, failing_since = null
      from relay.events e
     where e.id = d.event_id and d.app_id = ${appId} and d.status = 'pending'`;
  await tx`
    update relay.alerts set resolved_at = now() where kind = 'app_down' and target_id = ${appId} and resolved_at is null`;
}

/** Deliveries whose worker vanished. The app may or may not have received them. */
async function reclaimExpired(sql: Sql) {
  const lost = await sql<(Done & { lease: number })[]>`
    select d.id as "deliveryId", d.app_id as "appId", d.attempt_count as number,
           coalesce(t.trigger, 'auto') as trigger, d.lease_token as token
      from relay.deliveries d
      left join relay.attempts t on t.delivery_id = d.id and t.number = d.attempt_count
     where d.status = 'sending' and d.lease_until < now()`;
  for (const claimed of lost) {
    await finish(sql, claimed, {
      outcome: "unknown",
      statusCode: null,
      error: "The relay stopped before the app answered. It will be sent again.",
      responseBody: null,
      durationMs: 0,
    });
  }
}

export type WorkOptions = {
  /** No send is started unless it can finish within this long from now. */
  budgetMs?: number;
  /** Refresh alerts even if nothing was sent. The scheduler asks for this. */
  alerts?: boolean;
};

/** How often a busy lane looks for new work while earlier sends are still out. */
const LOOK_AGAIN_MS = 500;

// One lane per app in this process. A burst of incoming events joins the lane
// that is already running instead of starting a hundred that fight for it.
const lanes = new Map<string, Promise<number>>();

function lane(sql: Sql, app: { id: string; timeout_ms: number }, deadline: number): Promise<number> {
  let current = lanes.get(app.id);
  if (!current) {
    current = drain(sql, app, deadline).finally(() => lanes.delete(app.id));
    lanes.set(app.id, current);
  }
  return current;
}

async function drain(sql: Sql, app: { id: string; timeout_ms: number }, deadline: number): Promise<number> {
  const running = new Set<Promise<void>>();
  let sent = 0;
  for (;;) {
    const inTime = Date.now() + app.timeout_ms < deadline;
    // A failed claim must not abandon sends already under way.
    const claims = inTime
      ? await claim(sql, app.id).catch((error) => {
          console.error("could not take deliveries for", app.id, error);
          return [];
        })
      : [];
    for (const claimed of claims) {
      sent++;
      const task: Promise<void> = send(claimed)
        // Recording twice is harmless, and a success left unrecorded is sent again.
        .then((result) => finish(sql, claimed, result).catch(() => finish(sql, claimed, result)))
        // A failure here leaves the lease to expire, and the delivery is retried.
        .catch((error) => console.error("delivery not recorded", claimed.deliveryId, error))
        .finally(() => running.delete(task));
      running.add(task);
    }
    if (running.size === 0) return sent;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([...running, new Promise((resolve) => (timer = setTimeout(resolve, LOOK_AGAIN_MS)))]);
    clearTimeout(timer);
  }
}

/** Sends everything due, each app in its own lane, then updates alerts. */
export async function runWorker(sql: Sql, { budgetMs = 50_000, alerts = false }: WorkOptions = {}) {
  const deadline = Date.now() + budgetMs;
  await reclaimExpired(sql);
  // Beside the sends as well as after them: a slow app must not delay an alert,
  // and a slow alert webhook must not delay an app.
  const early = alerts ? updateAlerts(sql).catch((error) => console.error("alerts not refreshed", error)) : undefined;

  const apps = await sql<{ id: string; timeout_ms: number }[]>`
    select id, timeout_ms from relay.apps a
     where state <> 'paused'
       and exists (select 1 from relay.deliveries where app_id = a.id and status = 'pending')`;
  const counts = await Promise.all(apps.map((app) => lane(sql, app, deadline)));
  const sent = counts.reduce((a, b) => a + b, 0);

  await early;
  if (alerts || sent > 0) await updateAlerts(sql);
  return { sent };
}
