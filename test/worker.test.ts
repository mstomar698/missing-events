import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { ingest } from "../lib/ingest.ts";
import { clearEvents } from "../lib/bench.ts";
import { replay } from "../lib/replay.ts";
import { sign } from "../lib/sign.ts";
import { addApp as createApp, InputError, pauseApp, resumeApp, updateApp } from "../lib/manage.ts";
import { claim, finish, runWorker } from "../lib/worker.ts";
import { addApp, pause, receiver } from "./receiver.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
let source: string;
const open: Array<{ close: () => Promise<void> }> = [];

beforeAll(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  sql = await freshDatabase();
});
beforeEach(async () => {
  await sql`truncate relay.sources, relay.apps, relay.alerts cascade`;
  source = await addSource(sql);
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((r) => r.close()));
});
afterAll(async () => {
  await sql.end();
});

async function app(behaviour?: Parameters<typeof receiver>[0], options?: Parameters<typeof addApp>[3]) {
  const server = await receiver(behaviour);
  open.push(server);
  return { server, id: await addApp(sql, source, server.url, options) };
}

async function post(name: string) {
  const { headers, body } = stripeRequest(name);
  const result = await ingest(sql, source, headers, body);
  if (result.status !== 200) throw new Error("not accepted");
  return { eventId: result.eventId, body };
}

const deliveries = (appId: string) => sql<{ status: string; tries: number; event_id: string }[]>`
  select status, tries, event_id from relay.deliveries where app_id = ${appId} order by id`;
const stateOf = async (appId: string) => (await sql`select state from relay.apps where id = ${appId}`)[0].state;
const probeNow = () => sql`update relay.apps set next_probe_at = now() where state = 'down'`;

describe("delivery", () => {
  it("sends the original bytes and headers, signed afresh, and records the attempt", async () => {
    const { server, id } = await app();
    const { eventId, body } = await post("evt_1");

    await runWorker(sql);

    const [seen] = server.seen;
    expect(seen.body.equals(body)).toBe(true);
    expect(seen.headers["stripe-signature"]).toContain("v1=");
    expect(seen.id).toBe(eventId);
    const expected = sign("whsec_dGVzdC1zZWNyZXQ=", eventId, Number(seen.headers["webhook-timestamp"]), body);
    expect(seen.headers["webhook-signature"]).toBe(`v1,${expected}`);
    expect((await deliveries(id))[0].status).toBe("delivered");
    const [attempt] = await sql`select outcome, status_code, response_body, trigger from relay.attempts`;
    expect(attempt).toMatchObject({ outcome: "ok", status_code: 200, response_body: "answered 200", trigger: "auto" });
  });

  it("schedules a retry after a failure", async () => {
    const { id } = await app(() => 500);
    await post("evt_1");

    await runWorker(sql);

    const [row] = await sql`
      select status, tries, extract(epoch from next_attempt_at - now())::float as wait
        from relay.deliveries where app_id = ${id}`;
    expect(row).toMatchObject({ status: "pending", tries: 1 });
    expect(row.wait).toBeGreaterThan(50);
  });

  it("sets an event aside when retries run out, with one alert however many there are", async () => {
    const { id } = await app(() => 422, { delays: [0] });
    for (const n of [1, 2, 3, 4]) await post(`evt_${n}`);

    await runWorker(sql);

    expect((await deliveries(id)).map((d) => d.status)).toEqual(["failed", "failed", "failed", "failed"]);
    expect(await stateOf(id)).toBe("up");
    const alerts = await sql`select kind from relay.alerts where resolved_at is null`;
    expect(alerts.map((a) => a.kind)).toEqual(["needs_you"]);
  });
});

describe("one app cannot affect another", () => {
  it("delivers to a healthy app while another is hanging", async () => {
    const slow = await app(() => pause(1500).then(() => 200), { timeoutMs: 1000 });
    const healthy = await app();
    for (const n of [1, 2, 3, 4, 5, 6]) await post(`evt_${n}`);

    const started = Date.now();
    const working = runWorker(sql);
    while (healthy.server.seen.length < 6) await pause(10);

    expect(Date.now() - started).toBeLessThan(800);
    await working;
    expect((await deliveries(healthy.id)).every((d) => d.status === "delivered")).toBe(true);
    expect((await deliveries(slow.id)).some((d) => d.status === "delivered")).toBe(false);
  });

  it("never sends an app more than its limit at once", async () => {
    const { server } = await app(() => pause(50).then(() => 200), { concurrency: 2 });
    for (let n = 0; n < 12; n++) await post(`evt_${n}`);

    await runWorker(sql);

    expect(server.seen).toHaveLength(12);
    expect(server.peak).toBe(2);
  });

  it("holds the limit when several servers claim at the same moment", async () => {
    const { id } = await app(undefined, { concurrency: 3 });
    for (let n = 0; n < 12; n++) await post(`evt_${n}`);

    const claimed = await Promise.all(Array.from({ length: 5 }, () => claim(sql, id)));

    expect(claimed.flat().length).toBeGreaterThan(0);
    expect(claimed.flat().length).toBeLessThanOrEqual(3);
  });

  it("picks up new events while an earlier send is still waiting", async () => {
    let first = true;
    const { server } = await app(() => {
      const wait = first ? 1500 : 0;
      first = false;
      return pause(wait).then(() => 200);
    });
    await post("evt_slow");
    const working = runWorker(sql);
    while (server.seen.length < 1) await pause(10);

    const started = Date.now();
    await post("evt_later");
    const joined = runWorker(sql);
    while (server.seen.length < 2) await pause(10);

    expect(Date.now() - started).toBeLessThan(1000);
    await Promise.all([working, joined]);
  });
});

describe("an app that is down", () => {
  it("is held, then drained without using up retries once it answers", async () => {
    let healthy = false;
    const { server, id } = await app(() => (healthy ? 200 : 503), { concurrency: 1 });
    for (const n of [1, 2, 3, 4, 5, 6]) await post(`evt_${n}`);

    await runWorker(sql);

    expect(await stateOf(id)).toBe("down");
    // Three failures were enough; the other three were never thrown at it.
    expect(server.seen).toHaveLength(3);
    expect((await deliveries(id)).map((d) => [d.status, d.tries])).toEqual(Array(6).fill(["pending", 0]));

    healthy = true;
    await probeNow();
    await runWorker(sql);

    expect(await stateOf(id)).toBe("up");
    expect((await deliveries(id)).every((d) => d.status === "delivered")).toBe(true);
    const [outage] = await sql`
      select ended_at, (select count(*)::int from relay.outage_deliveries where outage_id = o.id) as events
        from relay.outages o where app_id = ${id}`;
    expect(outage.ended_at).not.toBeNull();
    expect(outage.events).toBe(6);
  });

  it("is not kept down by one event that always fails", async () => {
    let healthy = false;
    let poisoned = "";
    const { id } = await app((seen) => (!healthy || seen.id === poisoned ? 500 : 200), { concurrency: 1 });
    poisoned = (await post("evt_poison")).eventId;
    await post("evt_2");
    await post("evt_3");
    await runWorker(sql);
    expect(await stateOf(id)).toBe("down");

    healthy = true;
    for (let probe = 0; probe < 2; probe++) {
      await probeNow();
      await runWorker(sql);
    }

    expect(await stateOf(id)).toBe("up");
    const byEvent = new Map((await deliveries(id)).map((d) => [d.event_id, d.status]));
    expect(byEvent.get(poisoned)).toBe("pending");
    expect([...byEvent.values()].filter((s) => s === "delivered")).toHaveLength(2);
  });
});

describe("an app that falls over again at once", () => {
  it("stays one outage with one alert, holding both sets of events", async () => {
    let healthy = false;
    const { id } = await app(() => (healthy ? 200 : 503), { concurrency: 1 });
    await sql`update relay.apps set alert_after_s = 0 where id = ${id}`;
    for (const n of [1, 2, 3]) await post(`evt_${n}`);
    await runWorker(sql, { alerts: true });

    healthy = true;
    await probeNow();
    await runWorker(sql, { alerts: true });
    healthy = false;
    for (const n of [4, 5, 6]) await post(`evt_${n}`);
    await runWorker(sql, { alerts: true });

    const outages = await sql`
      select ended_at, (select count(*)::int from relay.outage_deliveries where outage_id = o.id) as events
        from relay.outages o where app_id = ${id}`;
    expect(outages).toEqual([{ ended_at: null, events: 6 }]);
    expect(await sql`select 1 from relay.alerts where kind = 'app_down'`).toHaveLength(1);
  });
});

describe("a paused app", () => {
  it("gets nothing, stays paused if a send then fails, and catches up on resume", async () => {
    let healthy = false;
    const { server, id } = await app(() => (healthy ? 200 : 503), { concurrency: 3 });
    for (const n of [1, 2, 3]) await post(`evt_${n}`);
    const underWay = await claim(sql, id);

    await pauseApp(sql, id);
    for (const claimed of underWay) {
      await finish(sql, claimed, { outcome: "unavailable", statusCode: 503, error: null, responseBody: null, durationMs: 1 });
    }
    await sql`update relay.deliveries set next_attempt_at = now()`;
    await runWorker(sql);

    expect(await stateOf(id)).toBe("paused");
    expect(server.seen).toHaveLength(0);

    healthy = true;
    await resumeApp(sql, id);
    await runWorker(sql);
    expect(server.seen).toHaveLength(3);
  });

  it("cannot be pointed at a private address", async () => {
    process.env.ALLOW_PRIVATE_TARGETS = "0";
    const input = { name: "x", timeoutS: 5, maxConcurrency: 1 };
    await expect(createApp(sql, { ...input, url: "http://169.254.169.254/latest" }, [])).rejects.toThrow(InputError);
    await expect(createApp(sql, { ...input, url: "http://localhost:5432" }, [])).rejects.toThrow(InputError);
    await expect(createApp(sql, { ...input, url: "ftp://example.com" }, [])).rejects.toThrow(InputError);
    process.env.ALLOW_PRIVATE_TARGETS = "1";
  });
});

describe("a worker that dies mid-delivery", () => {
  it("sends the delivery again after the lease runs out, and says what it does not know", async () => {
    const { server, id } = await app();
    await post("evt_1");
    const [lost] = await claim(sql, id);
    await sql`update relay.deliveries set lease_until = now() - interval '1 second'`;

    await runWorker(sql);
    await sql`update relay.deliveries set next_attempt_at = now() where status = 'pending'`;
    await runWorker(sql);

    expect(server.seen).toHaveLength(1);
    expect((await deliveries(id))[0].status).toBe("delivered");
    const attempts = await sql`select outcome from relay.attempts order by number`;
    expect(attempts.map((a) => a.outcome)).toEqual(["unknown", "ok"]);

    // The dead worker coming back late changes nothing.
    await finish(sql, lost, { outcome: "unavailable", statusCode: 500, error: null, responseBody: null, durationMs: 1 });
    expect((await deliveries(id))[0].status).toBe("delivered");
  });
});

describe("alerts", () => {
  it("posts one message to the webhook for one outage", async () => {
    const inbox = await receiver();
    open.push(inbox);
    await sql`update relay.settings set alert_webhook_url = ${inbox.url}`;
    const { id } = await app(() => 503);
    await sql`update relay.apps set alert_after_s = 0 where id = ${id}`;
    for (const n of [1, 2, 3]) await post(`evt_${n}`);

    await runWorker(sql, { alerts: true });
    await runWorker(sql, { alerts: true });

    expect(inbox.seen).toHaveLength(1);
    expect(JSON.parse(inbox.seen[0].body.toString()).text).toContain("is not accepting events");
    await sql`update relay.settings set alert_webhook_url = null`;
  });
});

describe("clearing and replaying while results come in", () => {
  it("does not deadlock with a worker that is recording answers", async () => {
    for (let round = 0; round < 15; round++) {
      await sql`truncate relay.sources, relay.apps, relay.alerts cascade`;
      source = await addSource(sql);
      const { id } = await app();
      for (const n of [1, 2, 3, 4]) await post(`evt_${round}_${n}`);
      const claimed = await claim(sql, id);
      const answer = { outcome: "unavailable" as const, statusCode: 500, error: null, responseBody: null, durationMs: 1 };

      await Promise.all([
        ...claimed.map((c) => finish(sql, c, answer)),
        round % 2 ? clearEvents(sql) : replay(sql, { filter: {} }),
      ]);
    }
  });
});

describe("recording an answer", () => {
  const ok = { outcome: "ok" as const, statusCode: 200, error: null, responseBody: "answered 200", durationMs: 1 };

  it("records a success without waiting for the app's lock", async () => {
    const { id } = await app();
    await post("evt_1");
    const [claimed] = await claim(sql, id);

    await sql.begin(async (tx) => {
      await tx`select 1 from relay.apps where id = ${id} for no key update`;
      const done = finish(sql, claimed, ok).then(() => "recorded");
      expect(await Promise.race([done, pause(1000).then(() => "blocked")])).toBe("recorded");
    });

    expect((await deliveries(id))[0].status).toBe("delivered");
  });

  it("does not let a late 'outcome unknown' overwrite what the app answered", async () => {
    const { id } = await app();
    await post("evt_1");
    const [claimed] = await claim(sql, id);
    await finish(sql, claimed, ok);

    await finish(sql, claimed, { ...ok, outcome: "unknown", statusCode: null, error: "The relay stopped." });

    const [attempt] = await sql`select outcome, status_code, error from relay.attempts`;
    expect(attempt).toEqual({ outcome: "ok", status_code: 200, error: null });
    expect((await deliveries(id))[0].status).toBe("delivered");
  });
});

describe("events that always fail", () => {
  it("do not keep taking a healthy app down, and are given up on", async () => {
    const bad = new Set<string>();
    const { id } = await app((seen) => (bad.has(seen.id) ? 500 : 200), { delays: [0, 0] });
    for (const n of [1, 2, 3]) bad.add((await post(`evt_bad_${n}`)).eventId);
    await runWorker(sql);
    // Nothing else has answered yet, so at first it does look like the app.
    expect(await stateOf(id)).toBe("down");

    const good = await post("evt_good");
    await probeNow();
    for (let i = 0; i < 4; i++) await runWorker(sql);

    expect(await stateOf(id)).toBe("up");
    const rows = await deliveries(id);
    expect(rows.filter((r) => r.status === "failed")).toHaveLength(3);
    expect(rows.find((r) => r.event_id === good.eventId)?.status).toBe("delivered");
    const [alert] = await sql`select 1 from relay.alerts where kind = 'needs_you' and resolved_at is null`;
    expect(alert).toBeDefined();
  });

  it("does not excuse an app when events it once took are sent again and fail", async () => {
    let status = 500;
    const { id } = await app(() => status);
    for (const n of [1, 2, 3]) await post(`evt_${n}`);
    await runWorker(sql);
    status = 200;
    await probeNow();
    for (let i = 0; i < 2; i++) await runWorker(sql);
    expect(await stateOf(id)).toBe("up");

    status = 500;
    await replay(sql, { filter: {} });
    await runWorker(sql);

    expect(await stateOf(id)).toBe("down");
  });
});

describe("one app's lane failing", () => {
  it("does not stop the other apps", async () => {
    const broken = await app();
    const healthy = await app();
    await post("evt_1");
    await sql.unsafe(`
      create or replace function relay.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
      create trigger boom before update on relay.deliveries for each row
        when (new.app_id = '${broken.id}') execute function relay.boom();`);

    await runWorker(sql);
    await sql.unsafe("drop trigger boom on relay.deliveries");

    expect((await deliveries(healthy.id))[0].status).toBe("delivered");
    expect((await deliveries(broken.id))[0].status).toBe("pending");
  });
});

describe("changing a down app's address", () => {
  it("tries the new one straight away", async () => {
    const { id } = await app(() => 503);
    for (const n of [1, 2, 3]) await post(`evt_${n}`);
    await runWorker(sql);
    expect(await stateOf(id)).toBe("down");
    const fixed = await receiver();
    open.push(fixed);

    await updateApp(sql, id, { name: "orders", url: fixed.url, timeoutS: 2, maxConcurrency: 4 }, [source]);
    await runWorker(sql);

    expect(await stateOf(id)).toBe("up");
  });
});
