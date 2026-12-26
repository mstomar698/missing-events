import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, type Sql } from "../lib/db.ts";
import { freshDatabase } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  sql = await freshDatabase();
});
afterAll(async () => {
  await sql.end();
});

describe("the query helper", () => {
  it("keeps values as parameters through nested pieces and lists", async () => {
    const hostile = "'; drop schema relay cascade; --";
    const piece = sql`and b = ${hostile}`;
    const rows = await sql<{ a: number; b: string }[]>`
      select a, b from (values (1, ${hostile}), (2, 'x'), (3, ${hostile})) as t(a, b)
       where a in ${sql([1, 2])} ${piece}`;

    expect([...rows]).toEqual([{ a: 1, b: hostile }]);
    expect(rows.count).toBe(1);
  });

  it("undoes everything when a transaction throws", async () => {
    const failing = sql.begin(async (tx) => {
      await tx`insert into relay.demo_receivers (id) values ('gone')`;
      throw new Error("stop");
    });

    await expect(failing).rejects.toThrow("stop");
    expect(await sql`select 1 from relay.demo_receivers where id = 'gone'`).toHaveLength(0);
  });
});

describe("a transaction", () => {
  it("cannot sit idle or wait for a lock for ever", async () => {
    const sql = connect(process.env.TEST_DATABASE_URL, 1);
    const limits = await sql.begin(async (tx) => {
      const [{ idle }] = await tx`select current_setting('idle_in_transaction_session_timeout') as idle`;
      const [{ lock }] = await tx`select current_setting('lock_timeout') as lock`;
      return { idle, lock };
    });
    await sql.end();
    expect(limits).toEqual({ idle: "15s", lock: "10s" });
  });
});
