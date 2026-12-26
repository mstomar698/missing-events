import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { updateAlerts } from "../lib/alerts.ts";
import type { Sql } from "../lib/db.ts";
import { ingest } from "../lib/ingest.ts";
import { pauseApp } from "../lib/manage.ts";
import { runWorker } from "../lib/worker.ts";
import { addApp, pause, receiver } from "./receiver.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  sql = await freshDatabase();
});
beforeEach(async () => {
  await sql`truncate relay.sources, relay.apps, relay.alerts cascade`;
  await sql`update relay.settings set alert_webhook_url = null`;
});
afterAll(async () => {
  await sql.end();
});

const workDue = async () => (await sql`select relay.work_due() as due`)[0].due;

describe("alerts", () => {
  it("spaces out tries, so a short webhook outage does not lose the message", async () => {
    let status = 500;
    const hook = await receiver(() => status);
    await sql`update relay.settings set alert_webhook_url = ${hook.url}`;
    await sql`insert into relay.alerts (kind, target_id, message) values ('bad_signature', 'src_x', 'Check the secret.')`;

    for (let i = 0; i < 10; i++) await updateAlerts(sql);
    expect(hook.seen).toHaveLength(1);
    expect(await workDue()).toBe(false);

    status = 200;
    await sql`update relay.alerts set notify_after = now()`;
    expect(await workDue()).toBe(true);
    await updateAlerts(sql);
    await updateAlerts(sql);

    expect(hook.seen).toHaveLength(2);
    const [alert] = await sql`select notified_at, notify_error from relay.alerts`;
    expect(alert.notified_at).not.toBeNull();
    expect(alert.notify_error).toBeNull();
    await hook.close();
  });

  it("says how many deliveries to which app gave up, without blaming the app for failing", async () => {
    const source = await addSource(sql);
    const app = await addApp(sql, source, "https://example.com/hook");
    const [{ name }] = await sql`select name from relay.apps where id = ${app}`;
    for (const n of [1, 2]) {
      const r = stripeRequest(`evt_gave_up_${n}`);
      await ingest(sql, source, r.headers, r.body);
    }
    const message = async () => (await sql`select message from relay.alerts where kind = 'needs_you'`)[0].message;

    await sql`update relay.deliveries set status = 'failed' where id = (select min(id) from relay.deliveries)`;
    await updateAlerts(sql);
    expect(await message()).toBe(`1 delivery to ${name} gave up after all its retries. Fix the cause, then send it again.`);

    await sql`update relay.deliveries set status = 'failed'`;
    await updateAlerts(sql);
    expect(await message()).toBe(`2 deliveries to ${name} gave up after all their retries. Fix the cause, then send them again.`);
  });

  it("does not alert that a paused app is down", async () => {
    const source = await addSource(sql);
    const server = await receiver(() => 503);
    const app = await addApp(sql, source, server.url);
    for (const n of [1, 2, 3]) {
      const r = stripeRequest(`evt_paused_${n}`);
      await ingest(sql, source, r.headers, r.body);
    }
    await runWorker(sql);
    await sql`update relay.outages set started_at = now() - interval '1 hour'`;
    await updateAlerts(sql);
    await pauseApp(sql, app);

    await updateAlerts(sql);

    expect(await sql`select 1 from relay.alerts where kind = 'app_down' and resolved_at is null`).toHaveLength(0);
    expect(await workDue()).toBe(false);
    await server.close();
  });

  it("is not held up by an app that is slow to answer", async () => {
    const source = await addSource(sql);
    const server = await receiver(async () => (await pause(1500), 200));
    await addApp(sql, source, server.url);
    const r = stripeRequest("evt_slow");
    await ingest(sql, source, r.headers, r.body);
    await sql`update relay.sources set quiet_after_s = 1, last_received_at = now() - interval '1 hour'`;

    const run = runWorker(sql, { alerts: true });
    await pause(700);
    expect(await sql`select 1 from relay.alerts where kind = 'source_quiet'`).toHaveLength(1);
    await run;
    await server.close();
  });
});

describe("the alert for deliveries that keep failing", () => {
  let server: Awaited<ReturnType<typeof receiver>>;
  let status = 422;
  let source: string;
  let app: string;

  beforeEach(async () => {
    status = 422;
    server = await receiver(() => status);
    source = await addSource(sql);
    app = await addApp(sql, source, server.url, { delays: [600, 600, 600] });
    await sql`update relay.apps set alert_after_s = 120 where id = ${app}`;
  });
  afterEach(() => server.close());

  async function fail(...names: string[]) {
    for (const name of names) {
      const r = stripeRequest(name);
      await ingest(sql, source, r.headers, r.body);
    }
    await runWorker(sql);
  }
  const longAgo = () => sql`update relay.deliveries set failing_since = now() - interval '5 minutes' where failing_since is not null`;
  const retryNow = () => sql`update relay.deliveries set next_attempt_at = now() where status = 'pending'`;
  const open = () => sql`select kind, message from relay.alerts where resolved_at is null order by kind`;

  it("is raised once, after the app's delay, with the count and the last answer", async () => {
    await fail("evt_1", "evt_2", "evt_3");
    await updateAlerts(sql);
    expect(await open()).toEqual([]);
    expect(await workDue()).toBe(false);

    await longAgo();
    expect(await workDue()).toBe(true);
    await updateAlerts(sql);
    await updateAlerts(sql);

    const alerts = await open();
    expect(alerts.map((a) => a.kind)).toEqual(["retrying"]);
    expect(alerts[0].message).toContain(`3 deliveries to ${app} keep failing`);
    expect(alerts[0].message).toContain("422");
    expect(alerts[0].message).toContain("still retrying");
    expect(await sql`select 1 from relay.alerts`).toHaveLength(1);
    expect(await workDue()).toBe(false);
  });

  it("is not raised for a failure that recovers before the delay", async () => {
    await fail("evt_1");
    status = 200;
    await retryNow();
    await runWorker(sql, { alerts: true });

    expect(await sql`select 1 from relay.alerts`).toHaveLength(0);
  });

  it("closes once nothing is failing", async () => {
    await fail("evt_1");
    await longAgo();
    await updateAlerts(sql);
    expect(await open()).toHaveLength(1);

    status = 200;
    await retryNow();
    await runWorker(sql);

    expect(await open()).toEqual([]);
  });

  it("gives way to the app-down alert, and is never raised for a down app", async () => {
    status = 500;
    await fail("evt_1");
    await longAgo();
    await updateAlerts(sql);
    expect((await open()).map((a) => a.kind)).toEqual(["retrying"]);

    await fail("evt_2", "evt_3");
    await sql`update relay.outages set started_at = now() - interval '5 minutes'`;
    await longAgo();
    await updateAlerts(sql);

    expect((await open()).map((a) => a.kind)).toEqual(["app_down"]);
    expect(await workDue()).toBe(false);
  });

  it("is not raised for a paused app, and pausing closes it", async () => {
    await fail("evt_1");
    await longAgo();
    await updateAlerts(sql);
    await pauseApp(sql, app);
    expect(await open()).toEqual([]);

    await updateAlerts(sql);
    expect(await open()).toEqual([]);
    expect(await workDue()).toBe(false);
  });

  it("does not sit beside 'gave up' for the same fault, but does for a new one", async () => {
    await sql`update relay.apps set retry_delays_s = '{}' where id = ${app}`;
    await fail("evt_gone");
    await sql`update relay.apps set retry_delays_s = '{600}' where id = ${app}`;
    await fail("evt_still");
    await longAgo();
    await updateAlerts(sql);
    expect((await open()).map((a) => a.kind)).toEqual(["needs_you"]);
    expect(await workDue()).toBe(false);

    // The app took something since it gave up, so what fails now is something else.
    status = 200;
    await fail("evt_fine");
    status = 422;
    await updateAlerts(sql);
    expect((await open()).map((a) => a.kind)).toEqual(["needs_you", "retrying"]);
  });
});

