import postgres from "postgres";

export type Sql = postgres.Sql<{ int8: number }>;

/** DATABASE_URL, or the separate values a pooler connection is made of. */
export function databaseUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  const { host, port, user, database, database_password: password } = env;
  if (!host || !user || !password) {
    throw new Error("Set DATABASE_URL, or host, port, user, database and database_password.");
  }
  const login = `${encodeURIComponent(user)}:${encodeURIComponent(password)}`;
  return `postgresql://${login}@${host}:${port ?? "6543"}/${database ?? "postgres"}?sslmode=require`;
}

export function connect(url = databaseUrl(), max = 5): Sql {
  return postgres(url, {
    max,
    // The transaction pooler cannot keep prepared statements between queries.
    prepare: false,
    idle_timeout: 20,
    onnotice: () => {},
    types: {
      int8: { to: 20, from: [20], serialize: (n: number) => String(n), parse: (s: string) => Number(s) },
    },
  });
}

const shared = globalThis as unknown as { relaySql?: Sql };

/** One pool per server instance. */
export function db(): Sql {
  return (shared.relaySql ??= connect());
}
