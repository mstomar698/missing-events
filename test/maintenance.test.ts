import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { ingest } from "../lib/ingest.ts";
import { tidy } from "../lib/maintenance.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  sql = await freshDatabase();
});
afterAll(() => sql.end());

async function oldEvent(source: string, providerId: string) {
  const { headers, body } = stripeRequest(providerId);
  const result = await ingest(sql, source, headers, body);
  if (result.status !== 200) throw new Error("not accepted");
  await sql`update relay.events set received_at = now() - interval '15 days' where id = ${result.eventId}`;
  return result.eventId;
}

const trimmed = async (id: string) =>
  (await sql`select body_trimmed_at is not null as yes from relay.events where id = ${id}`)[0].yes;

describe("trimming old payloads", () => {
  it("trims what every app has received, and nothing that was never sent anywhere", async () => {
    const fed = await addSource(sql);
    await sql`insert into relay.apps (id, name, url, signing_secret) values ('app_t', 't', 'https://example.com', 'whsec_x')`;
    await sql`insert into relay.routes (source_id, app_id) values (${fed}, 'app_t')`;
    const delivered = await oldEvent(fed, "evt_delivered");
    await sql`update relay.deliveries set status = 'delivered' where event_id = ${delivered}`;
    const owed = await oldEvent(fed, "evt_owed");
    const nowhere = await oldEvent(await addSource(sql), "evt_nowhere");

    await tidy(sql);

    expect(await trimmed(delivered)).toBe(true);
    expect(await trimmed(owed)).toBe(false);
    expect(await trimmed(nowhere)).toBe(false);
  });
});
