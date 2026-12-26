import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { receive } from "../lib/receiver.ts";
import { signatureHeaders } from "../lib/sign.ts";
import { freshDatabase } from "./setup.ts";

const secret = "whsec_dGVzdC1zZWNyZXQ=";
let sql: Sql;
beforeAll(async () => {
  sql = await freshDatabase();
  await sql`insert into relay.demo_receivers (id, secret) values ('orders', ${secret})`;
});
afterAll(async () => {
  await sql.end();
});

describe("built-in receiver", () => {
  const body = Buffer.from('{"a":1}');

  it("accepts a correctly signed delivery and refuses any other", async () => {
    expect(await receive(sql, "orders", signatureHeaders(secret, "evt_1", body), body)).toBe(200);
    expect(await receive(sql, "orders", signatureHeaders("whsec_b3RoZXI=", "evt_1", body), body)).toBe(401);
  });

  it("refuses one event at a time on request, as an app that dislikes the data would", async () => {
    await sql`update relay.demo_receivers set mode = 'reject'`;
    expect(await receive(sql, "orders", signatureHeaders(secret, "evt_3", body), body)).toBe(422);
  });

  it("fails on request", async () => {
    await sql`update relay.demo_receivers set mode = 'fail'`;
    expect(await receive(sql, "orders", signatureHeaders(secret, "evt_2", body), body)).toBe(500);
  });
});
