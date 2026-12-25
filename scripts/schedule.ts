// Sets up the Supabase job that wakes the worker every few seconds when
// something is due.  Run once per deployment address: npm run schedule
import { connect } from "../lib/db.ts";

const { APP_URL, TICK_SECRET } = process.env;
if (!APP_URL || !TICK_SECRET) throw new Error("Set APP_URL and TICK_SECRET.");
const sql = connect(undefined, 1);

try {
  await sql`create extension if not exists pg_cron`;
  await sql`create extension if not exists pg_net`;
  // Kept in Supabase Vault so the job's text holds no secret.
  for (const [name, value] of [
    ["relay_tick_url", new URL("/api/tick", APP_URL).href],
    ["relay_tick_secret", TICK_SECRET],
  ]) {
    const [there] = await sql`select id from vault.secrets where name = ${name}`;
    if (there) await sql`select vault.update_secret(${there.id}, ${value})`;
    else await sql`select vault.create_secret(${value}, ${name})`;
  }
  await sql`
    select cron.schedule('relay-tick', '5 seconds', $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'relay_tick_url'),
        headers := jsonb_build_object('authorization',
          'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'relay_tick_secret')),
        timeout_milliseconds := 5000)
      where relay.work_due()
    $job$)`;
  console.log("scheduled: relay-tick, every 5 seconds when work is due");
} finally {
  await sql.end();
}
