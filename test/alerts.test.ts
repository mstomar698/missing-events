import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
