import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { ingest } from "../lib/ingest.ts";
import { outageReport } from "../lib/outage.ts";
import { countReplay, replay } from "../lib/replay.ts";
import { runWorker } from "../lib/worker.ts";
import { addApp, receiver } from "./receiver.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
let source: string;
let server: Awaited<ReturnType<typeof receiver>>;
let status = 200;

beforeAll(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  sql = await freshDatabase();
  server = await receiver(() => status);
});
beforeEach(async () => {
  await sql`truncate relay.sources, relay.apps, relay.alerts cascade`;
  source = await addSource(sql);
  status = 200;
  server.seen.length = 0;
});
afterAll(async () => {
  await server.close();
  await sql.end();
});

async function post(id: string) {
  const { headers, body } = stripeRequest(id);
  const result = await ingest(sql, source, headers, body);
  if (result.status !== 200) throw new Error("not accepted");
  return result.eventId;
}

describe("replay", () => {
  it("sends failed events again under the same ID, and counts them first", async () => {
    const app = await addApp(sql, source, server.url, { delays: [] });
    status = 422;
    const ids = [await post("evt_1"), await post("evt_2")];
    await post("evt_3");
    await runWorker(sql);

    const target = { filter: { status: "failed" as const, appId: app } };
    expect(await countReplay(sql, target)).toBe(3);
    expect(await countReplay(sql, { eventIds: ids })).toBe(2);

    status = 200;
    server.seen.length = 0;
    expect(await replay(sql, target)).toBe(3);
    await runWorker(sql);

    expect(server.seen.map((s) => s.id).sort()).toEqual(expect.arrayContaining(ids));
    const rows = await sql`select distinct status from relay.deliveries`;
    expect(rows).toEqual([{ status: "delivered" }]);
    const triggers = await sql`select count(*)::int as n from relay.attempts where trigger = 'replay'`;
    expect(triggers[0].n).toBe(3);
  });

  it("can send one event to one app without touching the other", async () => {
    const one = await addApp(sql, source, server.url);
    await addApp(sql, source, server.url);
    const event = await post("evt_1");
    await runWorker(sql);
    server.seen.length = 0;

    expect(await replay(sql, { eventIds: [event], appId: one })).toBe(1);
    await runWorker(sql);

    expect(server.seen).toHaveLength(1);
  });

  it("finds nothing to send for an empty selection", async () => {
    expect(await countReplay(sql, { eventIds: [] })).toBe(0);
  });
});

describe("an app that was never sent an event", () => {
  async function lateApp() {
    const id = await addApp(sql, source, server.url);
    await sql`delete from relay.routes where app_id = ${id}`;
    return id;
  }

  it("can be sent one event that had nowhere to go", async () => {
    const id = await lateApp();
    const event = await post("evt_1");
    const target = { eventIds: [event], appId: id };

    expect(await countReplay(sql, target)).toBe(1);
    expect(await replay(sql, target)).toBe(1);
    await runWorker(sql);

    expect(server.seen.map((s) => s.id)).toEqual([event]);
    expect((await sql`select status from relay.deliveries where app_id = ${id}`)[0].status).toBe("delivered");
  });

  it("can be sent what arrived from its sources before it was added, once", async () => {
    await post("evt_1");
    await post("evt_2");
    const id = await lateApp();
    await sql`insert into relay.routes (source_id, app_id) values (${source}, ${id})`;
    const other = await addSource(sql, "stripe");
    const elsewhere = stripeRequest("evt_other");
    await ingest(sql, other, elsewhere.headers, elsewhere.body);

    expect(await countReplay(sql, { missedBy: id })).toBe(2);
    expect(await replay(sql, { missedBy: id })).toBe(2);
    expect(await replay(sql, { missedBy: id })).toBe(0);
    await runWorker(sql);

    expect(server.seen).toHaveLength(2);
  });
});

describe("outage report", () => {
  it("counts the customers caught, keeps unknown ones separate, and tracks recovery", async () => {
    const app = await addApp(sql, source, server.url, { concurrency: 1 });
    status = 503;
    for (const n of [1, 2, 3, 4]) await post(`evt_${n}`);
    await sql`update relay.events set customer = null, amount_minor = null where provider_event_id = 'evt_4'`;
    await runWorker(sql);
    const [{ id }] = await sql`select id from relay.outages where app_id = ${app}`;

    const during = await outageReport(sql, id);
    expect(during?.endedAt).toBeNull();
    expect(during?.totals).toEqual({ events: 4, delivered: 0, waiting: 4, failed: 0 });
    expect(during?.unknown).toBe(1);
    // Three events for one customer about one checkout: one reference, counted once.
    expect(during?.customers).toHaveLength(1);
    expect(during?.customers[0]).toMatchObject({
      customer: "asha@example.com",
      events: 3,
      references: [{ reference: "cs_1", amountMinor: 4200, currency: "USD" }],
    });

    status = 200;
    await sql`update relay.apps set next_probe_at = now()`;
    await runWorker(sql);

    const after = await outageReport(sql, id);
    expect(after?.endedAt).not.toBeNull();
    expect(after?.totals).toEqual({ events: 4, delivered: 4, waiting: 0, failed: 0 });
    expect(await countReplay(sql, { outageId: id })).toBe(4);
    expect(await countReplay(sql, { outageId: id, unfinishedOnly: true })).toBe(0);
  });
});
