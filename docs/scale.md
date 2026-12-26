# At 100 times the traffic

[← Architecture](../ARCHITECTURE.md) · Runs:
[ai/TEST-RUNS.md](../ai/TEST-RUNS.md)

## What was measured

On the deployed app, with two receiving apps:

| Test | Result |
|---|---|
| 100 events over 10 seconds | 100 accepted in 9.1 s, 100 recorded, 200 of 200 delivered |
| 100 events at the same moment, three runs | 100 accepted each time, 95% within 0.7 to 1.4 s; 200 deliveries done 1.5 to 2.4 s after the first arrived, none twice |

Nothing larger has been tried. What follows comes from reading the code and the
plan limits, not from a test. 100 times the first test is about 1,000 events a
second.

## What breaks, in the order I expect

**1. Delivery falls behind.** An app gets at most its cap of sends at once, so
its rate is the cap divided by its reply time: 4 at once and 200 ms replies is
about 20 a second. Each claim also locks the app's row and takes several round
trips.
*Change:* higher caps, claiming and recording in batches, and a long-running
worker in place of one started per request.

**2. The free plans run out.** Every event is a function call that also runs the
worker. [Vercel Hobby](https://vercel.com/docs/plans/hobby) includes 1M calls and
4 CPU-hours, and going over can block the feature for 30 days, which would stop
intake.
*Change:* a paid plan, and no worker start per event.

**3. Storage fills.** Supabase Free holds 500 MB, very roughly 100,000 events of a
few KB each. Payloads are removed after 14 days, but rows never are.
*Change:* partition by date and drop old partitions; keep payloads in object
storage.

**4. Screens slow down.** The overview, event totals and the Apps page count
across every delivery ever made.
*Change:* keep running counts, and page by time.

**Also to watch.** Each server instance holds up to five database connections, so
many instances at once would press on the pooler's limit.

## What would not change

Postgres as the record. The queue could later move to a queueing service while
`events`, `deliveries` and `attempts` stay as the history.
