import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "../lib/db.ts";
import { ingest, releaseHeld } from "../lib/ingest.ts";
import { hmac, verify } from "../lib/verify.ts";
import { addSource, freshDatabase, stripeRequest } from "./setup.ts";

let sql: Sql;
beforeAll(async () => {
  sql = await freshDatabase();
});
afterAll(async () => {
  await sql.end();
});

async function withApp(sourceId: string, state = "up") {
  const id = `app_${sourceId}`;
  await sql`insert into relay.apps (id, name, url, signing_secret, state)
            values (${id}, 'orders', 'https://orders.example.com/hook', 'whsec_x', ${state})`;
  await sql`insert into relay.routes (source_id, app_id) values (${sourceId}, ${id})`;
  return id;
}

const count = async (sourceId: string, status: string) =>
  (await sql`select count(*)::int as n from relay.events where source_id = ${sourceId} and status = ${status}`)[0].n;

describe("ingest", () => {
  it("has the event and its delivery committed by the time it answers 200", async () => {
    const source = await addSource(sql);
    await withApp(source);
    const { headers, body } = stripeRequest("evt_1");

    const result = await ingest(sql, source, headers, body);

    expect(result).toMatchObject({ status: 200, outcome: "accepted" });
    const [stored] = await sql`
      select e.body, e.customer, e.amount_minor, d.status
        from relay.events e join relay.deliveries d on d.event_id = e.id where e.source_id = ${source}`;
    expect(stored.body.equals(body)).toBe(true);
    expect(stored).toMatchObject({ customer: "asha@example.com", amount_minor: 4200, status: "pending" });
  });

  it("records a repeat of the same provider event without a second delivery", async () => {
    const source = await addSource(sql);
    const app = await withApp(source);
    const { headers, body } = stripeRequest("evt_repeat");

    const results = await Promise.all([1, 2, 3].map(() => ingest(sql, source, headers, body)));

    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await count(source, "accepted")).toBe(1);
    const [{ n }] = await sql`select count(*)::int as n from relay.deliveries where app_id = ${app}`;
    expect(n).toBe(1);
  });

  it("records every one of 100 events sent at once", async () => {
    const source = await addSource(sql);
    await withApp(source);

    const results = await Promise.all(
      Array.from({ length: 100 }, (_, i) => {
        const r = stripeRequest(`evt_burst_${i}`);
        return ingest(sql, source, r.headers, r.body);
      }),
    );

    expect(results.filter((r) => r.status === 200)).toHaveLength(100);
    expect(await count(source, "accepted")).toBe(100);
  });

  it("keeps every event when held requests are released twice at the same moment", async () => {
    const source = await addSource(sql);
    const app = await withApp(source);
    await sql`update relay.sources set secret = 'wrong' where id = ${source}`;
    for (const n of [1, 2, 3, 4, 5]) {
      const r = stripeRequest(`evt_twice_${n}`);
      await ingest(sql, source, r.headers, r.body);
    }
    await sql`update relay.sources set secret = 'whsec_test' where id = ${source}`;

    const [one, two] = await Promise.all([releaseHeld(sql, source), releaseHeld(sql, source)]);

    expect(one.released + two.released).toBe(5);
    expect(await count(source, "accepted")).toBe(5);
    const [{ n }] = await sql`select count(*)::int as n from relay.deliveries where app_id = ${app}`;
    expect(n).toBe(5);
  });

  it("stores an event whose values the database could not hold as they are", async () => {
    const source = await addSource(sql);
    await withApp(source);
    const body = Buffer.from(
      JSON.stringify({
        id: "evt_odd\u0000id",
        type: "charge\u0000.succeeded",
        data: { object: { id: "ch_1", amount: 1e300, currency: "usd", receipt_email: "a\u0000@example.com" } },
      }),
    );
    const t = Math.floor(Date.now() / 1000);
    const headers = { "stripe-signature": `t=${t},v1=${hmac("whsec_test", `${t}.${body}`, "hex")}` };

    expect(await ingest(sql, source, headers, body)).toMatchObject({ status: 200, outcome: "accepted" });
    const [stored] = await sql`select body, customer, amount_minor from relay.events where source_id = ${source}`;
    expect(stored.body.equals(body)).toBe(true);
    expect(stored).toMatchObject({ customer: "a@example.com", amount_minor: null });
  });

  it("keeps set-aside requests up to a limit, and says when the oldest are dropped", async () => {
    const source = await addSource(sql);
    await sql`
      insert into relay.events (id, source_id, headers, body, status, received_at)
      select ${source} || n, ${source}, '{}', ''::bytea, 'held', now() - make_interval(secs => 3000 - n)
        from generate_series(1, 2000) n`;
    const bad = stripeRequest("evt_over", "not-the-secret");

    await ingest(sql, source, bad.headers, bad.body);

    expect(await count(source, "held")).toBe(2000);
    expect(await sql`select 1 from relay.events where id = ${`${source}1`}`).toHaveLength(0);
    const [alert] = await sql`select message from relay.alerts where target_id = ${source}`;
    expect(alert.message).toContain("dropped");
  });

  it("limits set-aside requests by size too", async () => {
    const source = await addSource(sql);
    const body = Buffer.alloc(3_900_000, 1);
    for (let n = 0; n < 6; n++) await ingest(sql, source, {}, body);
    expect(await count(source, "held")).toBe(5);
  });

  it("still answers 200 if something fails after the event is stored", async () => {
    const source = await addSource(sql);
    await withApp(source);
    await sql.unsafe(`
      create or replace function relay.boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$;
      create trigger boom before update on relay.sources for each row execute function relay.boom();`);
    const { headers, body } = stripeRequest("evt_after");

    const result = await ingest(sql, source, headers, body);
    await sql.unsafe("drop trigger boom on relay.sources");

    expect(result).toMatchObject({ status: 200, outcome: "accepted" });
  });

  it("sets a badly signed request aside, and a forged one cannot shadow the real event", async () => {
    const source = await addSource(sql);
    await withApp(source);
    const forged = stripeRequest("evt_target", "not-the-secret");
    const real = stripeRequest("evt_target");

    expect(await ingest(sql, source, forged.headers, forged.body)).toMatchObject({ status: 401, outcome: "held" });
    expect(await ingest(sql, source, real.headers, real.body)).toMatchObject({ status: 200, outcome: "accepted" });
    expect(await count(source, "held")).toBe(1);
  });

  it("raises an alert for a wrong secret at once, but not for one stray forgery", async () => {
    const alerts = async (source: string) =>
      (await sql`select 1 from relay.alerts where kind = 'bad_signature' and target_id = ${source}`).length;

    const wrongSecret = await addSource(sql);
    const bad = stripeRequest("evt_a", "not-the-secret");
    await ingest(sql, wrongSecret, bad.headers, bad.body);
    expect(await alerts(wrongSecret)).toBe(1);

    const healthy = await addSource(sql);
    const good = stripeRequest("evt_b");
    await ingest(sql, healthy, good.headers, good.body);
    await ingest(sql, healthy, bad.headers, bad.body);
    expect(await alerts(healthy)).toBe(0);
    for (let i = 0; i < 4; i++) await ingest(sql, healthy, bad.headers, bad.body);
    expect(await alerts(healthy)).toBe(1);
  });

  it("delivers set-aside requests once a wrong secret is corrected", async () => {
    const source = await addSource(sql, "stripe", "whsec_typo");
    const app = await withApp(source);
    const { headers, body } = stripeRequest("evt_fix", "whsec_right", new Date(Date.now() - 3_600_000));
    await ingest(sql, source, headers, body);

    await sql`update relay.sources set secret = 'whsec_right' where id = ${source}`;

    expect(await releaseHeld(sql, source)).toEqual({ released: 1, stillHeld: 0 });
    const [{ n }] = await sql`select count(*)::int as n from relay.deliveries where app_id = ${app}`;
    expect(n).toBe(1);
  });

  it("refuses an unknown source", async () => {
    const { headers, body } = stripeRequest("evt_x");
    expect((await ingest(sql, "src_nope", headers, body)).status).toBe(404);
  });
});

describe("signatures", () => {
  it("rejects a Stripe signature older than five minutes", () => {
    const { headers, body } = stripeRequest("evt_old", "whsec_test", new Date(Date.now() - 6 * 60_000));
    expect(verify("stripe", "whsec_test", headers, body).ok).toBe(false);
  });

  it("rejects a body changed after signing", () => {
    const { headers, body } = stripeRequest("evt_tamper");
    const changed = Buffer.from(body.toString().replace("4200", "1"));
    expect(verify("stripe", "whsec_test", headers, changed).ok).toBe(false);
  });
});

describe("stored headers", () => {
  it("drops platform headers, which can carry tokens", async () => {
    const source = await addSource(sql);
    const { headers, body } = stripeRequest("evt_headers");
    await ingest(sql, source, { ...headers, "x-vercel-oidc-token": "secret", cookie: "a=b" }, body);

    const [event] = await sql`select headers from relay.events where source_id = ${source}`;
    expect(Object.keys(event.headers).sort()).toEqual(["content-type", "stripe-signature"]);
  });
});
