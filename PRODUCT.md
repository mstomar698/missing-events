# Product

> Draft written by Claude from the brief, the research and the build log. The
> brief asks for your own words, so treat every view here as a proposal.
> Lines marked **[Mayank]** need you.

## The real problem

Riya's morning is bad less because a request failed than because she cannot say
what she lost, who it touched, or whether it is fixed. The three senders also
behave differently. [Stripe](https://docs.stripe.com/webhooks) retries for days,
[Shopify](https://shopify.dev/docs/apps/build/webhooks/troubleshooting-webhooks)
for hours, and
[GitHub](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries)
not at all. Her logs cannot tell her which events are only late and which are
gone.

The most important thing to solve: **after something breaks, every event is
accounted for** (delivered, waiting, or needs her), with the customers named.

## How people solve it today

By hand: server logs, then each sender's own resend screen. Or with a product
such as [Hookdeck](https://hookdeck.com/docs), [Svix
Ingest](https://docs.svix.com/ingest) or
[Convoy](https://getconvoy.io/docs/), which store, retry, hold or disable a
failing endpoint, and replay.

Holding a failing app is therefore not new. What this does differently is answer
in her terms. An outage page shows what is owed, split into delivered, waiting
and gave up, then the customers, orders and amounts behind it. Events that name
no customer are counted as unknown, not guessed. I did not find this in those
products' docs, which does not prove it is missing.

## Added, and rejected

**Added: the outage report.** The story has three unknowns: which events, how
many customers, and how to get the events back. The required list covers the
first and third. Nothing covered the second.

Rejected:
- **Gap check:** ask Stripe and GitHub what they sent and import what never
  arrived. It needs real API keys, and Shopify has no equivalent.
- **Processing receipts:** the app confirms the work was done. It needs code in
  Riya's app before it shows anything.
- Also cut: changing payloads, routing rules, ordering guarantees, SDKs.

## Look and feel

A ledger: calm and exact, for someone checking whether money went missing. System
type, aligned figures, thin rules, one green accent, and strong color only where
something needs her.

The first interface was plain. Two directions were then built on live data:
"Ledger" (a table with a column per app) and "Lanes" (a timeline per app). Ledger
was chosen, to be clean and precise like Stripe's dashboard. Screenshots then
showed a wrapped switch, a misaligned button, cramped fields and awkward rows on
a phone, which were fixed.

**[Mayank]** Why you chose Ledger, and anything you would still change.

## Next, and how to know it worked

1. **Gap check**, for GitHub first: it closes the one hole where an event is lost
   for good. Worked if, after the relay has been down, every delivery GitHub
   lists is here.
2. **Processing receipts.** Worked if "paid but no order" cases show up here
   before a customer writes.

For the product as a whole: after an outage Riya does nothing for a short one,
can name the affected customers within a minute for a long one, and hears of it
from an alert rather than a customer. None of this has been tested with a person
yet.

**[Mayank]** What you would build next, and hours spent.
