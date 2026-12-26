# Receiving

[← Architecture](../ARCHITECTURE.md) · Code: `app/in/[sourceId]/route.ts`,
`lib/ingest.ts`, `lib/verify.ts`, `lib/subject.ts`

```mermaid
flowchart TD
  P["POST /in/:source"] --> L{"Over 4 MB?"}
  L -->|yes| R413["413"]
  L -->|no| K{"Source known?"}
  K -->|no| R404["404"]
  K -->|yes| V{"Signature good?"}
  V -->|no| H["Store as held, maybe alert"] --> R401["401"]
  V -->|yes| I{"Sender's event id<br/>seen before?"}
  I -->|yes| C["Count the repeat"] --> R200["200"]
  I -->|no| S["Store the event and<br/>one delivery per app"] --> R200
```

## What is kept

The body exactly as received, and the sender's headers. Headers added by the
host, and cookies, are removed first, since some carry tokens.

The event and its deliveries are written in one transaction. The sender gets 200
only after that commit, so anything acknowledged is on disk. A failure in the
small bookkeeping that follows (when the source was last heard) does not turn the
200 into an error. Any failure before the commit gives a 500, so the sender knows
to try again.

## Signatures

| Source | Header checked | Also |
|---|---|---|
| Stripe | `stripe-signature` | refused if more than 5 minutes old |
| GitHub | `x-hub-signature-256` | |
| Shopify | `x-shopify-hmac-sha256` | |
| Another service | `x-signature-256` | accepted unchecked if the source has no secret |

All are HMAC-SHA256 over the exact bytes, compared in constant time.

## A request that fails the check

It is stored as **held**, answered with 401 and never delivered. If the secret
was wrong, Riya corrects it on **Sources** and checks the held requests again:
those that now pass are delivered. Stripe's age limit is skipped for this, since
the requests are old by then.

- Each source keeps at most 2,000 held requests or 20 MB. Beyond that the oldest
  are dropped, and the alert says so.
- Anyone can post junk at an address, so one bad request raises an alert only if
  nothing good arrived from that source in the last hour, or five have failed.
- Only accepted events count for spotting repeats, so a forged request cannot
  claim an id and make the real event look like a repeat.

## Repeats from the sender

| Source | Event id used |
|---|---|
| Stripe | `id` in the payload |
| Shopify | `x-shopify-webhook-id` |
| GitHub | `x-github-delivery` |
| Another service | the header named on the source, if one is |

A repeat adds to a counter on the first event and is not delivered again.

## Who an event is about

For the lists and the outage report, the customer, order reference and amount are
read from the payload. Nothing is guessed, and an odd value is left out rather
than stopping the event from being stored.

| Source | Customer taken from |
|---|---|
| Stripe | `customer_details.email`, `receipt_email`, `customer_email`, else the `customer` id |
| Shopify | `email`, `customer.email`, `contact_email` |
| Another service | `email`, `customer.email` |
| GitHub | none (the repository is the reference) |

One person can therefore appear twice for Stripe, once by email and once by id.

## An event no app wants yet

A source with no app still has its events stored. They are listed under
**Events → No app** and can be sent later, as can events that arrived before an
app was added.

## Limits

A body over 4 MB is refused and **nothing is recorded**. Vercel stops large
bodies before the code runs, and GitHub can send up to 25 MB. There is no rate
limit on receiving.
