import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { headline } from "../lib/headline.ts";
import { ingest } from "../lib/ingest.ts";
import { pauseApp } from "../lib/manage.ts";
import { outageReport } from "../lib/outage.ts";
import { listEvents } from "../lib/queries.ts";
import { appWord, deliveryWord } from "../lib/words.ts";
import { runWorker } from "../lib/worker.ts";
import { addApp, receiver } from "./receiver.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  process.env.ALLOW_PRIVATE_TARGETS = "1";
  sql = await freshDatabase();
});
afterAll(() => sql.end());

describe("what each thing is called", () => {
  it("calls a delivery held, not waiting or retrying, while its app is down or paused", () => {
    expect(deliveryWord("pending", false, "down")).toBe("Held");
    expect(deliveryWord("pending", true, "down")).toBe("Held");
    expect(deliveryWord("pending", false, "paused")).toBe("Held");
    expect(deliveryWord("sending", false, "down")).toBe("Sending");
    expect(deliveryWord("delivered", false, "paused")).toBe("Delivered");
    expect(deliveryWord("failed", false, "down")).toBe("Gave up");
  });

  it("does not call an app healthy when deliveries to it have given up", () => {
    expect(appWord("up", 0, 3)).toEqual({ word: "3 gave up", tone: "bad" });
    expect(appWord("up", 2, 3)).toEqual({ word: "Retrying, 2 failed", tone: "wait" });
    expect(appWord("down", 0, 3)).toEqual({ word: "Down, events held", tone: "bad" });
    expect(appWord("up", 0, 0)).toEqual({ word: "Receiving", tone: "good" });
  });

  it("does not say held deliveries are on the way", () => {
    const quiet = { alerts: 0, down: false, retrying: 0, waiting: 0, held: 0, nowhere: 0, empty: false };
    expect(headline({ ...quiet, waiting: 4, held: 4 })).toBe("4 deliveries are held for a paused app");
    expect(headline({ ...quiet, waiting: 1, held: 1 })).toBe("1 delivery is held for a paused app");
    expect(headline({ ...quiet, waiting: 6, held: 4 })).toBe("2 deliveries are on the way");
  });

  it("is told the app's state wherever a delivery or an outage is listed", async () => {
    const source = await addSource(sql);
    const bad = await receiver(() => 500);
    const app = await addApp(sql, source, bad.url);
    for (const n of [1, 2, 3]) {
      const { headers, body } = stripeRequest(`evt_${n}`);
      await ingest(sql, source, headers, body);
    }
    await runWorker(sql);

    expect((await listEvents(sql, {})).rows[0].deliveries[0].appState).toBe("down");
    const [{ id }] = await sql`select id::int from relay.outages`;
    expect((await outageReport(sql, id))!.appState).toBe("down");
    await pauseApp(sql, app);
    expect((await outageReport(sql, id))!.appState).toBe("paused");
    await bad.close();
  });
});
