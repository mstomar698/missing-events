import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { whatHappened } from "../lib/happened.ts";
import { ingest } from "../lib/ingest.ts";
import { pauseApp } from "../lib/manage.ts";
import { runWorker } from "../lib/worker.ts";
import { addApp, receiver } from "./receiver.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  sql = await freshDatabase();
});
afterAll(() => sql.end());

describe("what happened to one event", () => {
  it("says for each app where the event is and what the app answered", async () => {
    const source = await addSource(sql);
    const good = await receiver(() => 200);
    const bad = await receiver(() => 500);
    const goodId = await addApp(sql, source, good.url);
    const badId = await addApp(sql, source, bad.url);
    await sql`update relay.apps set name = 'A good' where id = ${goodId}`;
    await sql`update relay.apps set name = 'B bad' where id = ${badId}`;
    const { headers, body } = stripeRequest("evt_1");
    const result = await ingest(sql, source, headers, body);
    if (result.status !== 200) throw new Error("not accepted");

    const before = await whatHappened(sql, result.eventId);
    expect(before.apps.map((a) => [a.word, a.settled])).toEqual([["Waiting", false], ["Waiting", false]]);

    await runWorker(sql);
    const after = await whatHappened(sql, result.eventId);
    expect(after.apps.map((a) => [a.app, a.word, a.tone, a.settled])).toEqual([
      ["A good", "Delivered", "good", true],
      ["B bad", "Retrying", "wait", true],
    ]);
    expect(after.apps[0].detail).toContain("Answered 200");
    expect(after.apps[1].detail).toContain("Answered 500");

    await pauseApp(sql, badId);
    expect((await whatHappened(sql, result.eventId)).apps[1]).toMatchObject({ word: "Held", settled: true });
    await good.close();
    await bad.close();
  });

  it("says when a request was set aside, or had nowhere to go", async () => {
    const source = await addSource(sql);
    const forged = stripeRequest("evt_2", "not-the-secret");
    const held = await ingest(sql, source, forged.headers, forged.body);
    const real = stripeRequest("evt_3");
    const nowhere = await ingest(sql, source, real.headers, real.body);
    if (held.status !== 401 || nowhere.status !== 200) throw new Error("unexpected");

    expect(await whatHappened(sql, held.eventId)).toEqual({ held: true, apps: [] });
    expect(await whatHappened(sql, nowhere.eventId)).toEqual({ held: false, apps: [] });
  });
});
