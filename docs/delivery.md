# Delivery

[← Architecture](../ARCHITECTURE.md) · Code: `lib/worker.ts`, `lib/send.ts`,
`lib/replay.ts`

## What starts the worker

The worker is not a long-running process. It runs inside a request, and four
things start it:

- **Each accepted event**, right after the sender has its 200.
- **The database scheduler** (pg_cron), every 5 seconds, but only when
  `relay.work_due()` finds something: a due delivery or probe, an expired lease,
  or an alert to raise or post.
- **A daily Vercel cron**, a backstop that does not depend on the database
  scheduler.
- **An action in the interface**, such as sending again or changing an app.

Several can run at once. A run starts no send it could not finish within 50
seconds; what is left waits for the next run.

## One send

```mermaid
sequenceDiagram
  participant W as Worker
  participant DB as Postgres
  participant A as App
  W->>DB: lock the app, count sends in flight
  W->>DB: mark deliveries "sending" with a lease, write the attempts
  Note over W,DB: commit: no database lock or transaction while waiting
  W->>A: POST, signed
  A-->>W: reply, or no answer in time
  W->>DB: record the reply and what happens next
```

The request is the sender's own body and headers, plus three
[Standard Webhooks](https://www.standardwebhooks.com/) headers:

| Header | Value |
|---|---|
| `webhook-id` | the relay's event id: the same on every retry, replay and app |
| `webhook-timestamp` | when this send was made |
| `webhook-signature` | HMAC-SHA256 with this app's own secret |

Redirects are not followed. The time limit is 10 seconds unless set otherwise
(1 to 30). The first 2,000 bytes of the reply are kept for the history.

## Reading the reply

| Reply | Recorded as | Meaning |
|---|---|---|
| 2xx | ok | delivered |
| 4xx, except those below | rejected | the app refused this event; retry it, never blame the app |
| 401, 403, 404, 405, 408, 410, 429, any 3xx or 5xx, no connection, too slow | unavailable | the app may not be able to take any event |
| the worker died before it heard | unknown | retry |

## Retries

By default a delivery waits 10 s, 30 s, 1 min, 5 min, 15 min, 1 h, 3 h and 6 h,
each varied by 10% so they do not land together: nine sends over about 10 hours.
Then it is **failed** and waits for Riya. The demo apps use shorter gaps.

## What a delivery is called

The database has four states. The screens read the app's state as well, so that
nothing is called waiting when it is not being tried.

| On screen | When |
|---|---|
| Waiting | not tried yet |
| Retrying | it has failed and will be tried again (`failing_since` is set) |
| Held | not delivered, and its app is down or paused |
| Sending | a worker has it |
| Delivered | the app answered 2xx |
| Gave up | retries used up |

An app reads **Receiving** only when nothing to it is failing or has given up.

## When the app is down

```mermaid
stateDiagram-v2
  [*] --> up
  up --> down: 3 different events fail as unavailable
  down --> up: a probe is answered
  up --> paused: Riya pauses
  down --> paused: Riya pauses
  paused --> up: Riya resumes
```

- **Marked down** after unavailable replies for 3 different events since the app
  last answered. A quiet app is also marked down after 3 failures spread over
  more than its alert delay (2 minutes by default).
- **While down**, everything queues. One probe goes at a time, after 5 s, then
  10, 20, 40 and every 60 s, trying whichever event has waited longest so one bad
  event is not the only one tried. **No retry is used up.**
- **Recovery** needs nothing from Riya. The backlog becomes due oldest first. A
  probe that is rejected also counts as recovery: the app is answering.
- **Events that look at fault themselves.** One that failed while the app was
  answering others stops counting against the app. It uses up its retries and is
  given up on, so a few bad events cannot keep taking a healthy app down. The
  cost: in a later outage it uses retries instead of being held.

## One app cannot delay another

- Each app has its own delivery rows and its own lane in the worker.
- Sends at once are capped per app (4 by default, 1 to 20). The count is taken
  under a lock on the app's row, so the cap holds across every server instance.
  A locked app is skipped, not waited for.
- Every send has a time limit, and a down app gets one probe at a time.
- Recording a success takes no lock on the app.

## Sending again

One delivery, a selection, everything matching a filter, or everything from an
outage. The number is shown before it is done. Each gets a fresh retry schedule
and goes through the same queue, so the app's limits still apply. An app can also
be sent events it never had, for instance ones from before it was added.
Anything being sent at that moment, and anything whose payload has been removed,
is left alone.

Order of delivery is not guaranteed.
