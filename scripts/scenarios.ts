// Runs the brief's tests against a deployed copy and prints what happened.
// Run: npm run scenarios   (needs APP_URL and the database variables)
// It changes how the built-in apps behave, and sets them back afterwards.
import { connect } from "../lib/db.ts";
import { replay } from "../lib/replay.ts";
import { sample, type SampleSource } from "../lib/samples.ts";

const { APP_URL } = process.env;
if (!APP_URL) throw new Error("Set APP_URL.");
const sql = connect(undefined, 2);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let failures = 0;

function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

const mode = (id: string, value: "ok" | "fail" | "slow") => sql`update relay.demo_receivers set mode = ${value} where id = ${id}`;

async function post(source: SampleSource) {
  const s = sample(source);
  const response = await fetch(APP_URL + s.path, { method: "POST", headers: s.headers, body: s.body });
  return { status: response.status, id: response.ok ? ((await response.json()) as { id: string }).id : "" };
}

type Row = { app_id: string; status: string; n: number };
const statuses = (ids: string[]) => sql<Row[]>`
  select app_id, status, count(*)::int as n from relay.deliveries where event_id in ${sql(ids)} group by 1, 2`;
const count = (rows: Row[], status: string, app?: string) =>
  rows.filter((r) => r.status === status && (!app || r.app_id === app)).reduce((sum, r) => sum + r.n, 0);

async function until(ids: string[], done: (rows: Row[]) => boolean, seconds: number) {
  const started = Date.now();
  let rows = await statuses(ids);
  while (!done(rows) && Date.now() - started < seconds * 1000) {
    await wait(2000);
    rows = await statuses(ids);
  }
  return { rows, took: Math.round((Date.now() - started) / 1000) };
}

try {
  const [stripe] = await sql<SampleSource[]>`select id, kind, secret from relay.sources where name = 'Stripe'`;
  await mode("orders", "ok");
  await mode("emails", "ok");
  await sql`update relay.apps set state = 'up', probe_count = 0, next_probe_at = null where id like 'app_demo_%'`;
  await sql`update relay.outages set ended_at = now() where ended_at is null`;

  console.log("\n1. 100 events within 10 seconds");
  const started = Date.now();
  const burst = await Promise.all(Array.from({ length: 100 }, async (_, i) => (await wait(i * 90), post(stripe))));
  const seconds = (Date.now() - started) / 1000;
  const accepted = burst.filter((r) => r.status === 200).map((r) => r.id);
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from relay.events where id in ${sql(accepted)}`;
  check("all 100 accepted", accepted.length === 100, `${accepted.length} accepted in ${seconds.toFixed(1)} s`);
  check("every accepted event is recorded", n === accepted.length, `${n} of ${accepted.length}`);
  const first = await until(accepted, (rows) => count(rows, "delivered") === 200, 90);
  check("all 200 deliveries made", count(first.rows, "delivered") === 200, `${count(first.rows, "delivered")} after ${first.took} s more`);

  console.log("\n2 and 3. One healthy app, one failing; then recover");
  await mode("emails", "fail");
  const sent: string[] = [];
  for (let i = 0; i < 8; i++) sent.push((await post(stripe)).id);
  const split = await until(sent, (rows) => count(rows, "delivered", "app_demo_orders") === 8, 30);
  check("healthy app gets all 8", count(split.rows, "delivered", "app_demo_orders") === 8, `after ${split.took} s`);
  await wait(10_000);
  const [down] = await sql`select state from relay.apps where id = 'app_demo_emails'`;
  const held = await statuses(sent);
  check("failing app is marked down", down.state === "down");
  check("its 8 events are held, none lost", count(held, "pending", "app_demo_emails") + count(held, "sending", "app_demo_emails") === 8);

  await mode("emails", "ok");
  const healed = await until(sent, (rows) => count(rows, "delivered") === 16, 120);
  check("they are delivered once it answers, with no action", count(healed.rows, "delivered", "app_demo_emails") === 8, `${healed.took} s after the fix`);

  console.log("\nA slow app does not delay a healthy one");
  await sql`update relay.outages set ended_at = now() - interval '1 hour' where ended_at is not null`;
  await mode("emails", "slow");
  const slow: string[] = [];
  for (let i = 0; i < 6; i++) slow.push((await post(stripe)).id);
  const quick = await until(slow, (rows) => count(rows, "delivered", "app_demo_orders") === 6, 30);
  check("healthy app gets all 6 meanwhile", count(quick.rows, "delivered", "app_demo_orders") === 6, `after ${quick.took} s`);
  await wait(20_000);
  const [{ timeouts }] = await sql<{ timeouts: number }[]>`
    select count(*)::int as timeouts from relay.attempts t join relay.deliveries d on d.id = t.delivery_id
     where d.event_id in ${sql(slow)} and t.error like 'No answer within%'`;
  check("slow sends are cut off and recorded", timeouts > 0, `${timeouts} timed out`);
  await mode("emails", "ok");
  const caught = await until(slow, (rows) => count(rows, "delivered") === 12, 120);
  check("they are delivered once it is quick again", count(caught.rows, "delivered") === 12, `${caught.took} s after the fix`);

  console.log("\nRecover by hand: send the same events again");
  const queued = await replay(sql, { eventIds: sent, appId: "app_demo_emails" });
  const again = await until(sent, (rows) => count(rows, "delivered") === 16, 60);
  check("all 8 sent again", queued === 8 && count(again.rows, "delivered") === 16, `${queued} queued`);
} finally {
  await mode("orders", "ok");
  await mode("emails", "ok");
  await sql.end();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exitCode = failures ? 1 : 0;
