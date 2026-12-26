import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { ingest } from "../lib/ingest.ts";
import { resumeApp, pauseApp } from "../lib/manage.ts";
import { eventDetail, listApps, listEvents } from "../lib/queries.ts";
import { replay } from "../lib/replay.ts";
import { appWord, deliveryWord } from "../lib/words.ts";
import { runWorker } from "../lib/worker.ts";
import { addApp, receiver } from "./receiver.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
let source: string;
let status = 500;
let server: Awaited<ReturnType<typeof receiver>>;

beforeAll(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  sql = await freshDatabase();
});
beforeEach(async () => {
  await sql`truncate relay.sources, relay.apps, relay.alerts cascade`;
  source = await addSource(sql);
  status = 500;
  server = await receiver(() => status);
});
afterEach(() => server.close());
afterAll(() => sql.end());

async function post(name: string) {
  const { headers, body } = stripeRequest(name);
  const result = await ingest(sql, source, headers, body);
  if (result.status !== 200) throw new Error("not accepted");
  return result.eventId;
}
const failingSince = async () => (await sql`select failing_since from relay.deliveries`)[0].failing_since;
const dueNow = () => sql`update relay.deliveries set next_attempt_at = now() where status = 'pending'`;

describe("a delivery that has failed", () => {
  it("says Retrying until it works, and keeps the time of its first failure", async () => {
    await addApp(sql, source, server.url);
    const id = await post("evt_1");
    expect((await listEvents(sql, {})).rows[0].deliveries[0].retrying).toBe(false);

    await runWorker(sql);
    const first = await failingSince();
    expect(first).not.toBeNull();
    expect((await listEvents(sql, {})).rows[0].deliveries[0].retrying).toBe(true);
    expect((await eventDetail(sql, id))!.deliveries[0].retrying).toBe(true);

    await dueNow();
    await runWorker(sql);
    expect(await failingSince()).toEqual(first);

    status = 200;
    await dueNow();
    await runWorker(sql);
    expect(await failingSince()).toBeNull();
  });

  it("starts afresh when it is sent again by hand, or the app is resumed", async () => {
    const app = await addApp(sql, source, server.url);
    const id = await post("evt_1");
    await runWorker(sql);

    await replay(sql, { eventIds: [id] });
    expect(await failingSince()).toBeNull();

    await runWorker(sql);
    await pauseApp(sql, app);
    await resumeApp(sql, app);
    expect(await failingSince()).toBeNull();
  });

  it("is not still counted as failing once a down app is back", async () => {
    await addApp(sql, source, server.url);
    for (const n of [1, 2, 3]) await post(`evt_${n}`);
    await runWorker(sql);
    expect((await sql`select state from relay.apps`)[0].state).toBe("down");

    status = 200;
    await sql`update relay.apps set next_probe_at = now()`;
    await runWorker(sql);

    expect(await sql`select 1 from relay.deliveries where failing_since is not null and status <> 'delivered'`).toHaveLength(0);
  });

  it("is worded by what will happen to it", () => {
    expect(deliveryWord("pending", false)).toBe("Waiting");
    expect(deliveryWord("pending", true)).toBe("Retrying");
    expect(deliveryWord("sending", true)).toBe("Sending");
    expect(deliveryWord("failed", true)).toBe("Gave up");
    expect(deliveryWord("delivered", false)).toBe("Delivered");
  });
});

describe("an app that is up but failing", () => {
  it("is counted, so it is not shown as healthy", async () => {
    status = 422;
    await addApp(sql, source, server.url);
    for (const n of [1, 2, 3, 4, 5, 6]) await post(`evt_${n}`);
    expect((await listApps(sql))[0]).toMatchObject({ state: "up", waiting: 6, retrying: 0 });

    await runWorker(sql);

    expect((await listApps(sql))[0]).toMatchObject({ state: "up", waiting: 6, retrying: 6 });
    expect(appWord("up", 6)).toEqual({ word: "Retrying, 6 failed", tone: "wait" });
    expect(appWord("up", 0)).toEqual({ word: "Receiving", tone: "good" });
    expect(appWord("down", 6)).toEqual({ word: "Down, events held", tone: "bad" });
    expect(appWord("paused", 6)).toEqual({ word: "Paused", tone: "wait" });
  });
});
