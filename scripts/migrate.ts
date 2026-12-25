// Applies db/migrations in order, once each.  Run: npm run migrate
import { readdirSync, readFileSync } from "node:fs";
import { connect } from "../lib/db.ts";

const dir = new URL("../db/migrations/", import.meta.url);
const sql = connect(undefined, 1);

try {
  await sql`create schema if not exists relay`;
  await sql`create table if not exists relay.migrations (name text primary key, applied_at timestamptz not null default now())`;
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const [done] = await sql`select 1 from relay.migrations where name = ${name}`;
    if (done) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(new URL(name, dir), "utf8"));
      await tx`insert into relay.migrations (name) values (${name})`;
    });
    console.log(`applied ${name}`);
  }
} finally {
  await sql.end();
}
