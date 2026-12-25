# Plan (draft for the direction check-in)

Nothing here is decided until Mayank confirms it. Facts were read from the linked
pages on 2026-12-25. A second agent reviewed the plan against the brief and the
web, and its findings are folded in below.

## What Riya needs most

After something breaks, she needs to know for certain what was lost, who it
touched, and see it put right without doing the work herself.

Storing webhooks and retrying them is the base. The morning in the brief is bad
because she cannot answer those questions.

## The three services behave differently

| | Retries on its own | Time allowed to reply | Getting events back |
|---|---|---|---|
| [Stripe](https://docs.stripe.com/webhooks) | Up to 3 days, live mode | not stated | Resend 15 days (Dashboard), 30 (CLI); [list undelivered](https://docs.stripe.com/webhooks/process-undelivered-events), 30 days |
| [Shopify](https://shopify.dev/docs/apps/build/webhooks/troubleshooting-webhooks) | 8 times in 4 hours, then an Admin API subscription is deleted | 5 s | No redelivery; re-read the data from the API |
| [GitHub](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) | Never | 10 s | Redeliver by hand or API, [past 3 days only](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks) |

So after a 20-minute outage some events are only late (Stripe, Shopify) and some
are gone until someone asks (GitHub). Riya cannot tell which from her logs.

## How an event moves

```mermaid
flowchart LR
  P[Stripe, Shopify, GitHub, other] --> I[Source URL: verify, drop repeats]
  I --> D[(Event plus one delivery per app)]
  D --> A[200 to the sender]
  D --> W[Worker: lease and send]
  W --> R[Riya's apps]
  W --> H[(Attempt history)]
  H --> N[Alert when it cannot fix itself]
```

1. **Save before answering.** The raw bytes and headers are stored, with one
   delivery per app, in one transaction. Only then does the sender get 200.
2. **Repeats** are recognised by the service's event ID, recorded and answered
   200. A generic source is only de-duplicated if it names an ID header.
3. **A bad signature is held, not thrown away.** It is kept aside and delivered
   only after it verifies, for example once Riya fixes a wrong secret.
4. **Sending.** The worker leases a delivery for longer than the send timeout,
   writes the attempt before sending (a crash shows as "outcome unknown"), and
   saves the result only if it still holds the lease. Concurrency per app is
   enforced in the database, and apps are drained in parallel.
5. **Retries** have growing gaps.
6. **App down.** Connection errors, timeouts and 5xx across different events
   mark the app down. Its queue is held without using up retries, probes rotate
   through held events, and the backlog drains at a limited rate on recovery.
   An event that keeps failing while others succeed is set aside as "needs you",
   so it cannot block the queue.
7. **She is told** only when the system cannot fix it: an app down past a set
   time, an event set aside, signature failures, a source gone silent. One alert
   per problem, and failed alerts are retried.

Delivery is at least once. Each carries a stable ID, and the app's developer
must ignore IDs already handled.

The relay signs each delivery itself with a fresh timestamp ([Standard
Webhooks](https://www.standardwebhooks.com/)) and passes the original body and
the service's headers. Stripe's libraries reject signatures older than [5
minutes by default](https://docs.stripe.com/webhooks), so forwarding only the
original would fail on late deliveries. The cost: Riya changes the verification
code in her app once.

**Watching the watcher.** The screen shows the oldest overdue delivery. A daily
Vercel cron, independent of `pg_cron`, checks for a stalled worker and also keeps
the database in use. The tick is protected by a secret header.

**Data model:** source, app, route, event, delivery, attempt, outage, alert.
Old payloads are trimmed only for events that were delivered.

**At 100 times the traffic** (draft): storage fills first, then the database
struggles as a queue. Payloads would move to object storage and the worker to
its own always-running process.

## Scope

**Build:** Stripe, Shopify, GitHub and a generic source (for the two services she
adds next month); several apps per source; event list and search; full history
per event; replay one, selected, or everything from an outage, with a count shown
first; alerts to a Slack or Discord style webhook plus an in-app list; a test
bench (signed sample events, a burst of 100 showing accepted against recorded, two
built-in receiving apps each set to succeed, fail or be slow, over real HTTP); one demo login; blocking of private
network addresses as delivery targets; plain wording for errors, empty and loading
states; long payloads and hundreds of events; phone and keyboard support.

**Cut:** billing, teams, roles, marketing site, payload transforms, routing
rules, ordering guarantees, SDKs.

**Known limits**

- If the relay itself is down, Stripe and Shopify will retry but GitHub will not.
- Vercel refuses bodies over 4.5 MB before our code runs, so nothing is recorded.
  GitHub sends up to [25 MB](https://docs.github.com/en/webhooks/webhook-events-and-payloads).
- An app that answers 200 and then loses the work looks delivered.

## How people solve this today

Riya today: logs, and each service's own resend tool.
Products: [Hookdeck](https://hookdeck.com/docs), [Svix
Ingest](https://docs.svix.com/ingest), [Convoy](https://getconvoy.io/docs/).

Draft view, to be confirmed in Mayank's words:

- Holding a failing app is **not** new. Convoy has a [circuit
  breaker](https://www.getconvoy.io/docs/product-manual/circuit-breaker) that
  resumes by itself (licensed), Svix [disables failing
  endpoints](https://docs.svix.com/retries) and can recover failures, Hookdeck
  can pause a connection and groups failures into issues.
- "Delivered" means the app answered 2xx.
- They answer in events and requests. I found nothing that says which customers
  an outage affected. Not finding it does not prove it is absent.

## Stack and host

**Recommended: Next.js and TypeScript on Vercel, Postgres on Supabase.** The
database is also the queue. The worker is a Vercel function started right after
an event is saved, and by `pg_cron` in Supabase every few seconds for retries.

| Limit | Effect |
|---|---|
| [Vercel Hobby cron](https://vercel.com/docs/cron-jobs/usage-and-pricing): once a day | Cannot drive retries; `pg_cron` does |
| [Vercel functions](https://vercel.com/docs/functions/limitations): 300 s, 4.5 MB body | Bigger payloads are refused at the door; GitHub can send larger |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby): 1M calls, 4 CPU-hours, 360 GB-hours of memory; non-commercial use | Tick only when work is due; slow apps spend memory-hours; a paused project stays paused |
| [Supabase Free](https://supabase.com/pricing): 500 MB, 2 active projects | Trim old payloads |
| [Supabase pausing](https://supabase.com/docs/guides/platform/free-project-pausing): after 7 quiet days | The daily check queries the database; whether `pg_cron` alone counts is unverified |
| [Supabase Cron](https://supabase.com/docs/guides/cron): down to every second | Enough for retries; clear its run log |

**Prove on day one, on the live URL:** that `pg_cron` and [`pg_net`](https://supabase.com/docs/guides/database/extensions/pg_net)
work on the free plan (not stated on the pages read), and that Vercel does not
block the test bench's self-calls as a loop. If either fails, the worker moves to
Railway.

Alternatives: Cloudflare Workers with one Durable Object per app (free, strong
isolation, new account, data split across objects); or a Node worker on Railway
beside the Vercel site (simplest worker code, one more host to keep alive).

## The one thing not asked for

The brief's story has three unknowns: which events, how many customers, how to
get them back. The required list covers the first and third. Nothing covers
"how many customers".

- **A. Outage report (recommended).** Each outage becomes one page: start, end,
  events held, recovered, still failing, and the customers, orders and amounts
  involved, read from the payloads, with a list to copy and a lookup for one
  customer or order. Events with no customer in them are counted as unknown,
  never guessed. It cannot see events the relay never received.
- **B. Gap check.** Ask Stripe and GitHub what they sent and import anything the
  relay never got. Needs real API keys, and Shopify has no equivalent.
- **C. Processing receipts.** The app confirms it finished the work, so "answered
  200 but never shipped the order" shows up. Needs code in Riya's app.

## Build order

1. Day-one checks above; schema and ingest, with tests for save-before-200 and
   repeats.
2. Worker: leases, retries, down and probe, isolation, with tests.
3. Test bench and deploy.
4. Look-and-feel check-in: two real screens.
5. Full interface, outage report, alerts.
6. Run the brief's four tests against the deployed version and record results.
7. README, PRODUCT.md, ARCHITECTURE.md, `ai/` (sessions, prompts, Paxel report),
   demo video, hours, links checked in a private window.

## Needed from Mayank

- A new Supabase project (or say both free slots are used).
- A way to deploy: `vercel login` in this session, or connect GitHub in Vercel.
