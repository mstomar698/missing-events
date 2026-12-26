# Alerts and outages

[← Architecture](../ARCHITECTURE.md) · Code: `lib/alerts.ts`, `lib/outage.ts`

## When something needs Riya

| Alert | Raised when | Closed when |
|---|---|---|
| App down | it has not recovered on its own within its alert delay (2 minutes by default) | it recovers, or is paused or resumed |
| Keeps failing | deliveries to an app that is up have failed for longer than its alert delay. One per app: the count, the last answer, and that retries continue | nothing to it is failing |
| Gave up | a delivery used up its retries. One alert per app, with a count | none are failed |
| Bad signature | see [Receiving](receiving.md#a-request-that-fails-the-check) | the held requests pass, or are discarded |
| Source quiet | nothing has arrived for longer than set on the source (optional) | something arrives |

**Keeps failing** is for the case where an app answers but refuses, such as 422 to
every event: it is never marked down, so nothing else would say so until retries
ran out, about 10 hours later. It is not raised for a paused or down app, nor for
an app that has given up on a delivery and accepted nothing since, because the
alert already open says the same thing.

There is at most one open alert per problem. An app that fails again within two
minutes of recovering continues the same outage and the same alert.

Alerts show on the overview. If a webhook address is set under **Settings**, each
is also posted there in a form Slack and Discord accept. A refused or failed post
is tried again after 30 seconds, doubling to an hour, up to 12 tries (about 5
hours), while the alert is still open.

**Limits.** No message says that a problem has ended, or that a "gave up" count
has grown. This has not been tried against a real Slack or Discord channel.

## The outage report

The feature nobody asked for: after an outage, **which customers were touched**.

```mermaid
flowchart LR
  F["First failure<br/>of the run"] --> D["Marked down:<br/>outage opens"]
  D --> A["Everything waiting,<br/>and all that arrives,<br/>is added to it"]
  A --> U["App answers:<br/>outage ends"]
  U --> R["Report: delivered,<br/>waiting, gave up;<br/>customers, orders, amounts"]
```

- It is dated from the first failure, not from the moment the app was marked down.
- It stays accurate afterwards: each event shows its state now.
- Customers still missing something are listed first.
- Events whose payload names no customer are counted as unknown, never guessed.
- From the report, what is unfinished, or all of it, can be sent again.

It covers times the relay saw the app fail. It cannot show events that never
reached the relay.
