# Missing Events

A webhook relay for a small shop. It stores every event before acknowledging it,
delivers it to each app separately, holds the queue while an app is down, and
says which customers an outage touched.

Live: <https://missing-events.vercel.app> (the demo password is sent separately).

Demo video: <https://www.loom.com/share/5cf5519c96914d32bd2c79f6deaee238>

Paxel report: <https://paxel.ycombinator.com/results/ey7plvax> (also in [ai/PAXEL.md](ai/PAXEL.md)). Raw sessions and
prompts are in [ai/](ai/).

See [PRODUCT.md](PRODUCT.md) for what it is for and
[ARCHITECTURE.md](ARCHITECTURE.md) for how it works, with the detail in
[docs/](docs/).

## Try it without a server

1. Sign in and open **Try it**.
2. Send one event, or 100 in ten seconds. The page shows how many were accepted
   and how many are in the database.
3. Set **Receipt emailer** to fail, then send a few Stripe events. After three
   failures it is marked down and held. The order system keeps receiving.
4. Set it back to succeed. Within a minute the backlog goes out on its own.
5. Open **Outages** to see who was affected.
6. Set it to **Refuse with 422** and send a few events. It stays up, shows as
   retrying, and after half a minute an alert says so.

The demo apps retry much sooner than the default, so this can be watched.

## Run it yourself

Needs Node 22 or later and Postgres 17 (for tests).

```bash
npm install
cp .env.example .env    # fill it in; see the table
npm run migrate         # creates the tables, in a schema called relay
npm run seed            # demo sources and apps, at APP_URL
npm run dev
```

| Variable | What it is |
|---|---|
| `DATABASE_URL`, or `host`, `port`, `user`, `database`, `database_password` | Postgres. On Supabase use the transaction pooler (port 6543) |
| `APP_URL` | Where the app is reachable; used by `seed`, `schedule` and `scenarios` |
| `TICK_SECRET` | The scheduler sends it to `/api/tick` |
| `CRON_SECRET` | Vercel sends it with the daily cron |
| `DEMO_PASSWORD`, `SESSION_SECRET` | The demo login and its cookie signature |
| `ALLOW_PRIVATE_TARGETS` | `1` lets apps live on localhost. Local use only |

## Deploy

Vercel for the app, Supabase for the database and scheduler.

```bash
vercel link
vercel env add ...      # DATABASE_URL, TICK_SECRET, CRON_SECRET, DEMO_PASSWORD, SESSION_SECRET
npm run migrate
npm run deploy          # uploads exactly what is committed
npm run schedule        # Supabase cron, every 5 seconds when work is due
```

## Tests

```bash
npm test                # starts a throwaway local Postgres
npm run scenarios       # runs the brief's tests against APP_URL
```

Results from the deployed app, including a failed run, are in
[ai/TEST-RUNS.md](ai/TEST-RUNS.md).

## Known problems

- A payload over 4 MB is refused and nothing is recorded. Vercel stops large
  bodies before the code runs; GitHub can send up to 25 MB.
- If this service is down, Stripe and Shopify retry but GitHub does not.
- An app that answers 200 and then loses the work looks delivered.
- Delivery is at least once. Receivers must ignore a `webhook-id` they have
  already handled.
- Order of delivery is not guaranteed.
- If the database scheduler stops, retries wait for the next incoming event or
  the daily catch-up, and no alert is raised.
- The database connection is encrypted, but the pooler's certificate is not
  verified.
- Payloads of delivered events are removed after 14 days, and those events can
  no longer be sent again.
- One demo login. No rate limit on ingest.
- Set-aside (badly signed) requests are kept up to 2,000 or 20 MB per source;
  beyond that the oldest are dropped, and the alert says so.
- A browser tab left open re-reads every 5 s, every 30 s after five idle
  minutes, and not while you are ticking rows or editing a form.
- Links are not loaded ahead of the click, to stay within the host's monthly
  limit, so each page change waits on the server and shows "Loading…".
- "Waiting" in the totals means not yet delivered. It includes deliveries that
  are retrying or held; each one is labelled with which.
- An app that both keeps refusing and has given up on an event can show two
  alerts if it has accepted something in between.
- Apps and sources cannot be deleted from the interface, and sources cannot be
  renamed.
- Alerts have not been tried against a real Slack or Discord channel.
- Supabase's free plan pauses a project after a quiet week.

## Hours spent

Roughly 5 to 10.
