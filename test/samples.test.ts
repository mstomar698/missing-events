import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { ensureDemo } from "../lib/demo.ts";
import { ingest } from "../lib/ingest.ts";
import { sample, type SampleSource } from "../lib/samples.ts";
import { freshDatabase } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  sql = await freshDatabase();
});
afterAll(async () => {
  await sql.end();
});

describe("sample events", () => {
  it("are accepted by every demo source, and seeding twice adds nothing", async () => {
    await ensureDemo(sql, "https://relay.example.com");
    await ensureDemo(sql, "https://relay.example.com");
    const sources = await sql<SampleSource[]>`select id, kind, secret from relay.sources`;
    expect(sources).toHaveLength(4);

    for (const source of sources) {
      for (let i = 0; i < 20; i++) {
        const { headers, body } = sample(source);
        expect((await ingest(sql, source.id, headers, Buffer.from(body))).status).toBe(200);
      }
    }
    const [{ n }] = await sql`select count(*)::int as n from relay.events where status = 'accepted'`;
    expect(n).toBe(80);
  });
});
