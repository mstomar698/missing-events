import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";
import { createSql, type Sql } from "./sql.ts";

export type { Sql };

/** DATABASE_URL, or the separate values a pooler connection is made of. */
export function databaseUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const { host, port, user, database, database_password: password } = env;
  if (!host || !user || !password) {
    throw new Error("Set DATABASE_URL, or host, port, user, database and database_password.");
  }
  const login = `${encodeURIComponent(user)}:${encodeURIComponent(password)}`;
  return `postgresql://${login}@${host}:${port ?? "6543"}/${database ?? "postgres"}`;
}

export function connect(url = databaseUrl(), max = 5): Sql {
  const address = new URL(url);
  // Set here rather than in the URL: Supabase's pooler certificate is not in
  // Node's trust store, so the connection is encrypted but not verified.
  address.searchParams.delete("sslmode");
  const local = ["localhost", "127.0.0.1"].includes(address.hostname);
  const pool = new pg.Pool({
    connectionString: address.href,
    ssl: local ? false : { rejectUnauthorized: false },
    max,
    idleTimeoutMillis: 10_000,
    // Nothing may wait for ever: a stuck connection is dropped and replaced.
    connectionTimeoutMillis: 15_000,
    query_timeout: 15_000,
  });
  pool.on("error", (error) => console.error("database connection lost", error.message));
  // Lets Vercel close idle connections before it suspends an instance.
  if (process.env.VERCEL) attachDatabasePool(pool);
  return createSql(pool);
}

const shared = globalThis as unknown as { relaySql?: Sql };

/** One pool per server instance. */
export function db(): Sql {
  return (shared.relaySql ??= connect());
}
