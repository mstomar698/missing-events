import { readdirSync, readFileSync } from "node:fs";
import { connect, type Sql } from "../lib/db.ts";
import { newId } from "../lib/id.ts";
import { hmac, type Headers, type SourceKind } from "../lib/verify.ts";

/** A clean relay schema in the test database. */
export async function freshDatabase(): Promise<Sql> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Run the tests with `npm test`.");
  const sql = connect(url, 10);
  await sql`drop schema if exists relay cascade`;
  const dir = new URL("../db/migrations/", import.meta.url);
  for (const name of readdirSync(dir).sort()) await sql.unsafe(readFileSync(new URL(name, dir), "utf8"));
  return sql;
}

export async function addSource(sql: Sql, kind: SourceKind = "stripe", secret: string | null = "whsec_test") {
  const id = newId("src");
  await sql`insert into relay.sources (id, name, kind, secret) values (${id}, ${`${kind} test`}, ${kind}, ${secret})`;
  return id;
}

export function stripeRequest(eventId: string, secret = "whsec_test", at = new Date()) {
  const body = Buffer.from(
    JSON.stringify({
      id: eventId,
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", amount_total: 4200, currency: "usd", customer_details: { email: "asha@example.com" } } },
    }),
  );
  const t = Math.floor(at.getTime() / 1000);
  const headers: Headers = {
    "content-type": "application/json",
    "stripe-signature": `t=${t},v1=${hmac(secret, `${t}.${body}`, "hex")}`,
  };
  return { headers, body };
}
