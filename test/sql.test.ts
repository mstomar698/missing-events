import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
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
