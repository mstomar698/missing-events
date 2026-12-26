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

## Later run, with a slow app added

| Check | Result |
|---|---|
| Brief tests 1 to 3, and sending again by hand | Pass (100 accepted in 9.2 s) |
| One app answering too slowly: the healthy app gets all 6 meanwhile | Pass |
| Slow sends cut off at the time limit and recorded | Pass, 5 timed out |
| Delivered once the slow app is quick again | Pass, 11 s after |

A headless browser also went through the live site: refused a wrong password,
signed in, sent 100 events from **Try it**, sent a repeat and a tampered
request, broke an app, opened its outage report and saw it recover. No sideways
scrolling at 390 px wide on six screens.

Also by headless browser on the live site: an app pointing at a private network
address was refused; added, paused and resumed an app; added a source (refused
without a secret); sent an outage's 9 deliveries again.

## After the redesign (2026-12-26)

The same headless walkthrough was run again on the new screens and passed: sign
in, 100 events from **Try it**, a repeat, a tampered request, an outage and its
recovery, add, pause and resume an app, add a source, send an outage again. No
sideways scrolling at 390 px on any screen.

## After the review fixes (2026-12-26)

Migration `0004` applied, then deployed. `npm test`: 52 of 52.

| Check | Result |
|---|---|
| `npm run scenarios`, all eleven checks | Pass (100 accepted in 9.1 s, 200 of 200 delivered) |
| 100 at the same moment, three runs | 100 of 100 accepted each time, 95th percentile 0.7 to 1.4 s; 200 of 200 delivered 2.4, 1.5 and 1.5 s after the first arrived, none sent twice. Before: about 15 s |
| The new transaction opening, through Supabase's pooler | Pass; its limits do not leak outside the transaction |
| Both browser walkthroughs | Pass. The only console error is the deliberately tampered request's 401 |
| New, by headless browser: two events to a source with no app, send one from its page, attach the app and send the other from Apps | Pass; no sideways scrolling at 390 px |

The test source and app made for these checks were deleted by SQL afterwards.

## After the live-site review (2026-12-26)

`npm test`: 88 of 88, on Postgres 17. Type check and build passed. Migrations
`0005` to `0007` applied to the live database, then deployed.

| Check | Where | Result |
|---|---|---|
| `npm run scenarios`, all eleven checks | Live | Pass (100 accepted in 9.1 s, 200 of 200 delivered) |
| Headless browser sweep: empty state, Try it, an app answering 422, an outage and its recovery, Held for down and paused apps, long names and a 1.5 MB payload at 1280 and 390 px, refresh and loading behaviour | Local copy | Pass. One earlier run stopped because the script found no outage link on the overview; the link was there when looked at straight after, and it did not happen again. The only console error is the tampered request's 401 |
| The same browser checks | Live | **Not run.** Mayank started recording the demo, so the live site was left alone |

One wording change to the outage report of a paused app was committed after the
deploy and is **not live**.

## Not yet checked

- Nothing by Claude for brief test 4, using the product with no instructions.
  Mayank reports doing it and recording it whole in the demo video (2026-12-26).
- A burst larger than 100.
- Behaviour over several days (scheduler, database pausing, free plan limits).
