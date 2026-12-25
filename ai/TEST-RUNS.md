# Test runs against the deployed version

`npm run scenarios` runs the brief's first three tests against `APP_URL`.
All times are on 2026-12-25 (IST), against <https://missing-events.vercel.app>.

## First run: failed

| Check | Result |
|---|---|
| 100 events in 10 s all accepted | **Fail.** 75 accepted, the run took 69 s, the rest hit Vercel's 60 s limit |
| Every accepted event recorded | Pass, 75 of 75 |
| All deliveries made | **Fail.** 150 of 200 |
| Healthy app keeps receiving while the other fails | Pass |
| Failing app marked down, events held | Pass |
| Delivered once it recovers, with no action | Pass, 3 s after the fix |
| Send the same events again by hand | Pass |

**Cause.** `pg_stat_activity` showed connections stuck for over 100 s: Postgres
was waiting for the client to send the rest of a query. `postgres.js` pipelines
queries, which can hang Supabase's transaction pooler
([supabase/supavisor#1239](https://github.com/supabase/supavisor/issues/1239)).
The local tests did not show it, because they talk to Postgres directly.

**Fix.** Changed the driver to `node-postgres` and put a time limit on every
query.

## After the fix

Three runs in a row, every check passed:

| Run | 100 events | Recorded | Deliveries |
|---|---|---|---|
| 1 | 100 accepted in 9.1 s | 100 of 100 | 200 of 200 |
| 2 | 100 accepted in 9.1 s | 100 of 100 | 200 of 200 |
| 3 | 100 accepted in 9.1 s | 100 of 100 | 200 of 200 |

Also 100 events sent at the same moment: 100 accepted within 1 s (95th
percentile 1.3 s); all deliveries had finished about 15 s later.

## Not yet checked

- Brief test 4, using the product with no instructions on a laptop and a phone,
  needs a person.
- A burst larger than 100.
- Behaviour over several days (scheduler, database pausing, free plan limits).
