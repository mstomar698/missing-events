# Data model

[← Architecture](../ARCHITECTURE.md) · Code: `db/migrations/`,
`lib/maintenance.ts`

One schema, `relay`, which Supabase's public API does not expose.

```mermaid
erDiagram
  sources ||--o{ routes : feeds
  apps ||--o{ routes : receives
  sources ||--o{ events : sent
  events ||--o{ deliveries : "one per app"
  apps ||--o{ deliveries : owed
  deliveries ||--o{ attempts : "each send"
  apps ||--o{ outages : had
  outages ||--o{ outage_deliveries : caught
  deliveries ||--o{ outage_deliveries : "was in"
```

| Table | One row per | Worth knowing |
|---|---|---|
| `sources` | sender address | signing secret; the id in the URL is random; optional "alert me if quiet for" |
| `apps` | receiving app | URL, secret, time limit, sends at once, retry gaps, state `up`, `down`, `paused` |
| `routes` | source to app link | this is the fan-out |
| `events` | request received | exact bytes and headers; `accepted` or `held`; customer, reference, amount; repeat count |
| `deliveries` | event and app | the queue: status, tries, next try, lease |
| `attempts` | send | written before the request goes out; outcome, status, reply, duration |
| `outages` | period an app was down | start, end, reason |
| `outage_deliveries` | delivery caught in an outage | a delivery can be in more than one |
| `alerts` | problem | at most one open per kind and target |
| `settings` | (a single row) | the alert webhook address |
| `demo_receivers`, `demo_received` | built-in test app and what it got | only for trying the product |

## A delivery's states

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> sending: taken with a lease
  sending --> delivered: 2xx
  sending --> pending: error, or lease expired
  sending --> failed: retries used up
  failed --> pending: sent again
  delivered --> pending: sent again
```

## Rules the database enforces

- One accepted event per source and sender's event id.
- One delivery per event and app.
- One open outage per app, one open alert per kind and target.
- Indexes follow the queue: due, in flight and failed deliveries, each by app.
- `deliveries.failing_since` is the first failure since it was last delivered, sent
  again or resumed. It is what Retrying and the keeps-failing alert are read from.

## What is removed, and when

| What | When |
|---|---|
| Payload of an event that every one of its apps has received | 14 days after it arrived. The record stays, but it can no longer be sent |
| Held requests over 2,000 or 20 MB for a source | as new ones arrive |
| Built-in test apps' records | after 2 days |
| Scheduler run history | after 1 day |

The payload is kept for events still waiting, given up on, or sent to no app.
Event, delivery and attempt rows are otherwise never deleted, apart from
**Delete all events** on the Try it page.
