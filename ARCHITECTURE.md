# Architecture

> Drafted by Claude from the code and test runs, and updated after a second agent
> reviewed it ([ai/REVIEW.md](ai/REVIEW.md)). This page and the files in `docs/`
> have not yet been reviewed by Mayank.

A Next.js app on Vercel and a Postgres database on Supabase. The database is both
the record and the queue.

## The whole pipeline

```mermaid
flowchart TD
  S["Stripe, Shopify, GitHub, others"]

  subgraph receive["1 · Receive"]
    V{"Signature good?"}
    H["Set aside, answer 401"]
    T[("One transaction:<br/>the event, and one<br/>delivery per app")]
    OK["Answer 200"]
    V -->|no| H
    V -->|yes| T
    T --> OK
  end

  subgraph wake["2 · Wake the worker"]
    CR["pg_cron, every 5 s<br/>when work is due"]
    VC["Vercel cron, daily"]
    EV["Each new event"]
  end

  subgraph deliver["3 · Deliver"]
    W["Worker, one lane per app:<br/>lease, record the attempt, sign, send"]
    A["Riya's apps"]
    R{"What came back?"}
    W --> A --> R
  end

  subgraph outcome["4 · What happens next"]
    D["Delivered"]
    RT["Wait, then retry"]
    DN["App down: hold its queue,<br/>probe, then send oldest first"]
    F["Gave up: needs Riya"]
  end

  subgraph tell["5 · Tell Riya"]
    AL["Alerts: screen,<br/>Slack or Discord"]
    OR["Outage report:<br/>which customers"]
    SA["Send again"]
  end

  S -->|"POST /in/:source"| V
  T --> EV
  wake --> W
  R -->|2xx| D
  R -->|"an error"| RT
  R -->|"several events cannot get in"| DN
  RT -->|"retries used up"| F
  DN --> AL
  F --> AL
  DN --> OR
  F --> SA
  RT -. back in the queue .-> W
  SA -. back in the queue .-> W
  DN -. recovered .-> W
```

| Stage | What matters | Detail |
|---|---|---|
| Receive | 200 only after the event is committed. A bad signature is kept aside, not dropped | [Receiving](docs/receiving.md) |
| Deliver | Its own queue and limits for each app; retries; holding a down app; sending again | [Delivery](docs/delivery.md) |
| Tell Riya | Alerts, and the outage report | [Alerts and outages](docs/alerts-and-outages.md) |
| Protect | Login, secrets, what may be sent where | [Security](docs/security.md) |

## Data model

Everything is in one schema, `relay`. A **source** feeds one or more **apps**
(`routes`). Each request is an **event**, stored byte for byte. Each event has one
**delivery** per app, which is the queue. Each send is an **attempt**, written
before the request goes out. **Outages** and **alerts** record what went wrong.
[Tables, states and retention](docs/data-model.md)

## If the relay crashes in the middle of a delivery

The worker holds a delivery with a lease. If it dies, the lease runs out, the
attempt is recorded as "outcome unknown" and the delivery is retried. A late
worker cannot change a delivery it no longer holds. If the crash is during
receiving, before the commit, the sender gets no 200: Stripe and Shopify send
again, **GitHub does not**. [Every crash point](docs/failures.md)

## Can an app get the same event twice?

Yes. Delivery is at least once. The app's developer should check the signature,
save the `webhook-id` header in the same transaction as the work, and answer 200
to one already saved. [Why, with code](docs/failures.md#the-same-event-twice)

## Keeping a slow app from delaying the others

Each app has its own delivery rows, its own lane, its own cap on sends at once
(held across all server instances) and a time limit on every send. An app that
keeps failing is marked down and probed one request at a time, without using up
retries. [How](docs/delivery.md#one-app-cannot-delay-another)

## At 100 times the traffic

Measured: 100 events in 9.1 s, all recorded; 100 at the same moment, all
accepted and delivered to two apps within 2.4 s. Nothing larger has been tried.
I expect, in this order: delivery falls behind, the free plans run out, storage
fills, then the screens slow down. [What I would change](docs/scale.md)
