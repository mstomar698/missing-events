# Crashes and repeats

[← Architecture](../ARCHITECTURE.md) · Code: `lib/worker.ts`, `lib/ingest.ts`,
`lib/sql.ts`

## Every point where it can stop

| It stops | What happens | Lost? | Twice? |
|---|---|---|---|
| Before the event is committed | no 200, so the sender retries. **GitHub does not** | GitHub only | no |
| After the commit, before the 200 | the sender retries; the repeat is dropped by its event id | no | only if the source has no event id |
| After the 200, before sending | the scheduler finds the due delivery within seconds | no | no |
| After taking a delivery, before sending | the lease runs out; "outcome unknown"; retried | no | no |
| After sending, before recording | the lease runs out; retried | no | **yes** |
| The database is down | receiving answers 500; senders retry | GitHub only | no |
| The database scheduler stops | retries wait for the next incoming event or the daily run, and no alert is raised | no | no |

## How a dead worker's work is picked up

A delivery is taken by marking it `sending` with a lease (the app's time limit
plus 20 seconds) and writing the attempt in the same transaction. The next run
finds expired leases, records the attempt as unknown and schedules a retry.

A worker that comes back late no longer holds the lease, so it cannot change the
delivery, though what the app answered still goes into the history. A transaction
left idle for 15 seconds is ended, so a stalled instance cannot keep an app
locked. Recording a result is tried twice before being left to the lease.

## The same event twice

Delivery is **at least once**. An app can see an event again when:

- it finished the work but the reply was lost, or came after the time limit;
- the relay stopped before recording the reply;
- Riya sends it again.

Sender repeats are a different thing, and are dropped on arrival.

The relay cannot know whether the work was done, so the app has to be safe to
call twice:

1. Check the relay's signature. It is made at each send, so a retry hours later
   still passes. (The sender's own signature headers are passed on too, but
   Stripe's expires after 5 minutes.)
2. Save `webhook-id` in a column with a unique constraint, **in the same
   transaction as the work**.
3. If it is already there, answer 200 and do nothing.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody must be the bytes as received, before any JSON parsing.
function isFromRelay(secret, headers, rawBody) {
  const id = headers["webhook-id"];
  const timestamp = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const expected = "v1," + createHmac("sha256", key)
    .update(id + "." + timestamp + ".").update(rawBody).digest("base64");
  const given = headers["webhook-signature"] ?? "";
  return given.length === expected.length &&
    timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
```

The **Apps** page shows this snippet next to each app's secret.

One case `webhook-id` does not cover: a source with no event id, whose sender
repeats a request. The relay stores it as a new event with a new id, so the app
needs something in the payload to recognise it by.

Order is not guaranteed: a retried event can arrive after a newer one. An app
that cares should compare the time or version inside the payload.

## What this cannot catch

An app that answers 200 and then loses the work looks delivered. Riya can send it
again, but nothing tells her to.
