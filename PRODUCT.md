# Product

## 1. The real problem

The server going down for 20 minutes isn't actually the worst part of Riya's morning. It's that she can't tell what she lost, who it affected, or whether it's fixed yet.

What makes it messy is that after those 20 minutes, some events are only late and some are gone for good:
* **Stripe** retries for up to 3 days.
* **Shopify** tries 8 times in 4 hours, then can remove the subscription.
* **GitHub** never retries.

Her logs can't tell her which events are only late and which are gone. The single most important thing to solve is that **after something breaks, every event is accounted for**—delivered, waiting, or needs her—with the customers named.

I've been there myself on a train-track CCTV setup: a trackside camera feed froze for ten minutes right before a freight pass, and I spent the whole afternoon digging through raw RTSP logs and ML inference timestamps just to figure out whether an obstacle actually crossed the rail or if the stream simply dropped.

## 2. How people solve it today

By hand, people dig through server logs and then go into each service's own resend screen. Or they use a product:
* **Svix** switches off an endpoint that keeps failing.
* **Convoy** can pause and resume by itself, but only on a paid licence.
* **Hookdeck** groups failures into issues.

After clicking through all three sites, it reminded me of the traditional railway CCTV tools I've seen. Holding a failing app isn't new, so what this does differently is answer in Riya's terms. They all talk in events, payloads, and requests, when Riya actually needs customers and orders—just like a rail controller doesn't want frame-drop logs when they need to know if a track is clear.

## 3. What I added and rejected

**Added: the outage report.** The brief covers which events were missed and how to get them back, but not how many customers were affected. The outage report fixes that by showing what's owed—split into delivered, waiting, and gave up—plus the customers, orders, and amounts behind it, counting events with no customer as unknown instead of guessing.

**Rejected:**
* **Gap check:** ask Stripe and GitHub what they sent and import what never arrived. It needs real API keys, and Shopify has no equivalent.
* **Processing receipts:** Riya's app confirms the work was done, which means she'd have to change her app's code before it shows anything.

The gap check was easily the hardest one to drop. Coming from train-track CCTV where a silent dead frame is the scariest thing in the pipeline, leaving it out felt like knowingly ignoring the difference between "nothing went wrong" and "we stopped seeing what happened."

## 4. Look and feel

The AI's first **Ledger** had a cream background, old-style serif text, and typewriter numbers. If you compare `ai/looks/a-ledger-laptop-app-down.png` with `final-overview-laptop.png`, the feel is totally different. I liked the idea of a ledger—scanning rows to see if anything is missing—but that vintage paper look felt wrong for a tool about payments. When money might be missing, you want something clean and precise like Stripe's dashboard, with system type, aligned figures, thin rules, one green accent, and strong color only where something needs her.

I also rejected **Lanes**, the dark timeline version. Timelines get crowded fast when there are hundreds of events, whereas a table stays readable and lets one row show how each app did with the same event.

## 5. What's next

If I'm putting these in order, here is what I'd build next:

1. **Gap check (GitHub first).** Events that never reach you are the one loss you can't see today.
   * *Simple test:* After the relay has been down, every delivery GitHub lists is here.
2. **Real-world alerts.** Wire them up against real Slack and Discord channels, and add email.
   * *Simple test:* Breaking an app on purpose puts a message in the channel within a few minutes, so Riya hears about it from us before a customer writes in.
3. **Processing receipts.** Have the app confirm the work was actually done, not just received.
   * *Simple test:* "Paid but no order" shows up here before a customer writes in.
