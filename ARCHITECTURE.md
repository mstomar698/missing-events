# Architecture

> Draft written by Claude from the code and test runs, updated after a second
> agent reviewed it ([ai/REVIEW.md](ai/REVIEW.md)). Not yet reviewed by Mayank.

A Next.js app on Vercel and a Postgres database on Supabase. The database is both
the record and the queue.

## An event's path

```mermaid
flowchart TD
  S[Stripe, Shopify, GitHub, other] -->|POST /in/:source| V{Signature good?}
  V -->|no| H[Kept aside, not delivered. 401]
  V -->|yes| T[(One transaction:<br/>the event and one delivery per app)]
  T --> OK[200 to the sender]
  T --> W[Worker: one lane per app]
  C[pg_cron, every 5 s when work is due] --> W
  B[Vercel cron, daily backstop] --> W
  W -->|lease, record the attempt, sign, send| A[Riya's app]
  A -->|2xx| D[Delivered]
  A -->|an error| R[Retried with growing gaps,<br/>then left for Riya]
  A -->|unreachable, too slow or broken<br/>for 3 different events| X[App marked down: hold, probe,<br/>then send the backlog oldest first]
```

The sender gets 200 only after the event is committed. An event whose source
feeds no app is stored all the same, listed under "No app", and can be sent
later, as can anything that arrived before an app was added.

## Data model

All in one schema, `relay`, which Supabase's public API does not expose.

| Table | One row per | Worth knowing |
|---|---|---|
| `sources` | sender address | signing secret; the id in the URL is unguessable |
| `apps` | receiving app | URL, time limit, concurrency, retry delays, state `up`, `down`, `paused` |
| `routes` | source to app link | this is the fan-out |
| `events` | request received | exact bytes and headers; `accepted` or `held`; unique on the sender's event id |
| `deliveries` | event and app | the queue: `pending`, `sending`, `delivered`, `failed`; lease and next try |
| `attempts` | send | written before the request goes out; status, reply, duration |
| `outages` | period an app was down | with `outage_deliveries`, the events it caught |
| `alerts` | problem | at most one open per kind and target |

## If the relay crashes in the middle of a delivery

The worker takes a delivery by marking it `sending` with a lease (the app's time
limit plus 20 s) and writes the attempt row in the same transaction. No database
connection is held while the app is answering.

If the worker dies, the lease runs out. The next run records that attempt as
"outcome unknown" and retries it on the usual schedule. A worker that comes back
late no longer holds the lease, so it cannot change the delivery, though what
the app answered still goes into the history. A transaction left idle for 15 s
is ended, so a stalled instance cannot keep an app's row locked.

A crash during ingest, before the commit, gives the sender no 200. Stripe and
Shopify send again. **GitHub does not, so that event is lost.**

## Can an app get the same event twice?

Yes. Delivery is at least once: the app may finish the work and the reply may be
lost, it may answer after the time limit, or Riya may send it again.

The developer should check the signature ([Standard
Webhooks](https://www.standardwebhooks.com/)), then store the `webhook-id` header
in the same transaction as the work, and answer 200 to one already stored. The id
is the same on every retry and replay. Order is not guaranteed.

Repeats from the sender are dropped on arrival, by its event id. A generic source
with no id header named cannot do this.

## Keeping a slow app from delaying the others

- Each app has its own delivery rows and its own lane.
- Concurrency is capped per app, counted under a lock on that app's row, so the
  cap holds across every server instance. Recording a success takes no lock.
- Every send has a time limit (10 s by default).
- After failures on 3 different events the app is down: one probe at a time, no
  retries used up.
- An event that already failed while the app was answering others stops counting
  against the app. It uses up its retries and is left for Riya, so a few bad
  events cannot keep taking a healthy app down. The cost: in a later outage it
  uses retries instead of being held.

## At 100 times the traffic

Measured: 100 events in 9.1 s all recorded. 100 at the same moment were all
accepted, 95% within 1.4 s, and their 200 deliveries were done 1.5 to 2.4 s after
the first arrived (about 15 s before the review's changes). Nothing larger has
been tried. At 100 times the first test (about 1,000 events a second), in the
order I expect, from reading the code and the plan limits:

1. **Delivery falls behind.** Every claim locks the app's row and costs several
   round trips. Change: claim and record in batches, and run the worker as a
   long-lived process.
2. **Free plan limits.** Every event is a function call that also runs the
   worker. [Vercel Hobby](https://vercel.com/docs/plans/hobby) includes 1M calls
   and 4 CPU-hours, and going over can block the feature for 30 days, which would
   stop intake. Change: a paid plan, and a worker not started per event.
3. **Storage.** Supabase Free holds 500 MB, very roughly 100,000 events of a few
   KB each. Payloads of delivered events are trimmed after 14 days, but rows are
   never deleted. Change: partition by date, drop old partitions, move payloads
   to object storage.
4. **Screens slow down.** The overview counts every delivery ever made. Change:
   keep running counts.
