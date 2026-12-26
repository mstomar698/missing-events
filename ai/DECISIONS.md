# Decisions

| Date | Decision | Why | Also considered | Who |
|---|---|---|---|---|
| 2026-12-25 | Sessions are exported by a script that works out what is private at run time | Repeatable, and the private values are never written into the repo | Editing copies by hand | Claude |
| 2026-12-25 | Created the GitHub repo as private; session files not yet committed | Anything the export missed would stay in git history | Committing sessions at once | Mayank named the repo, Claude chose the timing |
| 2026-12-25 | "App down" trips only on failures across different events, and probes rotate | One bad event could otherwise block an app's queue (found in review) | Counting consecutive failures | Claude, proposed |
| 2026-12-25 | Start with the plan as written: Next.js on Vercel, Supabase Postgres as database and queue, outage report as the extra feature | Accepted as a starting point, to be revisited at the first prototype | Cloudflare Durable Objects; a worker on Railway | Mayank |
| 2026-12-25 | Plain SQL with `postgres.js`, tables in their own `relay` schema | Every query is visible and explainable; the schema is not exposed by Supabase's public API | An ORM; tables in `public` with row security | Claude |
| 2026-12-25 | Tests run against a local Postgres 17 | Tests must not touch the live database | A test schema on Supabase | Claude |
| 2026-12-25 | Conventional Commits, one change per commit; reworded the unpushed commits, keeping order and dates | Asked for industry-standard history | Force-pushing to reword the three already on GitHub | Mayank set the rule, Claude chose what to reword |
| 2026-12-25 | Deploy an export of the latest commit, with no git metadata | Vercel Hobby blocked the deploy because it cannot match the commit author to the new account | Connecting GitHub in Vercel account settings (the lasting fix, needs Mayank) | Claude, while Mayank was away |
| 2026-12-25 | Replaced `postgres.js` with `node-postgres` behind a small tagged-template helper | The live burst test failed: pipelined queries can hang Supabase's transaction pooler ([supavisor#1239](https://github.com/supabase/supavisor/issues/1239)) | Turning pipelining off (reported not to work, or to break transactions); the session pooler (hung the same way in a local reproduction) | Claude, while Mayank was away |
| 2026-12-25 | A bad signature raises an alert only if nothing good arrived from that source in the last hour, or five have failed | Anyone can post junk at an ingest address; one forgery should not message the owner | Alerting on every first failure | Claude |
| 2026-12-25 | Built two design directions, A "Ledger" and B "Lanes", at `/looks/` on live data | The second check-in asks for two real rendered directions before the full interface | Static mock-ups | Claude built them; **the choice is Mayank's, not yet made** |
| 2026-12-26 | Session transcripts are committed and pushed automatically, to the private repo | Asked for, so the record keeps up with the work. The export now refuses to finish if a key or token survives | Committing by hand at check-ins | Mayank |
| 2026-12-26 | Design direction A, Ledger, on every screen, clean and precise in the manner of Stripe's dashboard | Mayank's choice of the two | B, Lanes | Mayank; Claude reads "Stripe-like" as the visual style, keeping Ledger's idea of accounting for every delivery |
| 2026-12-26 | The architecture review is done by a separate Opus agent | The Fable agent that was asked for stopped: that model now needs usage credits | Turning on credits; Claude reviewing its own design | Mayank |
