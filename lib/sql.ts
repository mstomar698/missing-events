// Queries written as tagged templates, run by node-postgres.
//
// node-postgres sends one query at a time per connection, in one piece. The
// driver used before pipelined them, which can hang Supabase's transaction
// pooler for good: https://github.com/supabase/supavisor/issues/1239
import pg from "pg";

// Row ids are bigint and stay well inside what a number can hold.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

type Run = (text: string, values: unknown[]) => Promise<pg.QueryResult>;

export type Rows<T> = T & { count: number };

/** A query, or a piece of one. It runs only when awaited. */
export class Query<T = unknown[]> implements PromiseLike<Rows<T>> {
  private readonly run: Run;
  private readonly strings: TemplateStringsArray;
  private readonly values: unknown[];

  constructor(run: Run, strings: TemplateStringsArray, values: unknown[]) {
    this.run = run;
    this.strings = strings;
    this.values = values;
  }

  /** The text with numbered placeholders, appending this query's values to `params`. */
  build(params: unknown[]): string {
    return this.strings.reduce((text, part, i) => {
      if (i === 0) return part;
      const value = this.values[i - 1];
      if (value instanceof Query) return text + value.build(params) + part;
      if (value instanceof List) {
        const marks = value.items.map((item) => `$${params.push(item)}`);
        return `${text}(${marks.join(", ")})${part}`;
      }
      return `${text}$${params.push(value)}${part}`;
    }, "");
  }

  then<A = Rows<T>, B = never>(
    resolve?: ((rows: Rows<T>) => A | PromiseLike<A>) | null,
    reject?: ((error: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    const params: unknown[] = [];
    const text = this.build(params);
    return this.run(text, params)
      // Not enumerable, so a result still compares as a plain list of rows.
      .then((result) => Object.defineProperty(result.rows ?? [], "count", { value: result.rowCount ?? 0 }) as Rows<T>)
      .then(resolve, reject);
  }
}

/** A list for `in (...)`. */
class List {
  readonly items: readonly unknown[];
  constructor(items: readonly unknown[]) {
    this.items = items;
  }
}

export interface Sql {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <T = any[]>(strings: TemplateStringsArray, ...values: unknown[]): Query<T>;
  (items: readonly unknown[]): List;
  /** A value for a jsonb column. */
  json(value: unknown): string;
  begin<T>(work: (tx: Sql) => Promise<T>): Promise<T>;
  /** Runs text as it is, several statements allowed. Never pass it input. */
  unsafe(text: string): Promise<void>;
  end(): Promise<void>;
}

function build(run: Run, begin: Sql["begin"], end: Sql["end"]): Sql {
  const tag = (first: TemplateStringsArray | readonly unknown[], ...values: unknown[]) =>
    "raw" in first ? new Query(run, first as TemplateStringsArray, values) : new List(first);
  return Object.assign(tag, {
    json: (value: unknown) => JSON.stringify(value),
    unsafe: async (text: string) => void (await run(text, [])),
    begin,
    end,
  }) as Sql;
}

export function createSql(pool: pg.Pool): Sql {
  const begin = async <T>(work: (tx: Sql) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    const tx = build((text, values) => client.query(text, values), begin, async () => {});
    let broken: Error | undefined;
    try {
      // One message, so the limits cost no extra round trip. An instance that
      // stalls here loses its transaction instead of holding its locks.
      await client.query(
        "begin; set local idle_in_transaction_session_timeout = '15s'; set local lock_timeout = '10s'",
      );
      const result = await work(tx);
      await client.query("commit");
      return result;
    } catch (error) {
      // A connection that cannot roll back is thrown away, not reused.
      await client.query("rollback").catch((e: Error) => (broken = e));
      throw error;
    } finally {
      client.release(broken);
    }
  };
  return build((text, values) => pool.query(text, values), begin, () => pool.end());
}
