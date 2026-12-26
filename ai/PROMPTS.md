# Prompts

## How the agent was set up

- `CLAUDE.md` in the repo root holds the working rules: who decides what, four
  check-ins where the agent stops and waits, commit rules and the document rules.
- `BRIEF.md` is the assignment as received.
- Raw sessions are in `ai/sessions`, written by `ai/save_sessions.py`, which
  replaces keys and personal data with `[redacted:...]`.
- A Stop hook in `.claude/settings.local.json` (not committed) runs
  `ai/sync_sessions.sh`. While the repository was private it exported, committed
  and pushed the sessions after each turn. Since the repository became public it
  does nothing unless run with `--publish`.
- Tool: Claude Code. Separate agents fetch documentation pages and review the
  plan against the brief.

## Prompts as sent

### 1. 2026-12-25

> Hey, we are starting with a new project in this chat, please check if you have github access and vercel access. so we can use it properly. use my personal "mstomar698" with repo "missing-events" for this project. I already added project info and summary of what we are building in BRIEF.md and created a CLAUDE.md for you to follow. we will record the transcript and prompts as they come in and as we discuss in the designated folder.
> Start exploring the idea, come up with the plan, check it across the web, use an seaprate agent to check if it contradicst to any fact in the brief and plan ideology.

### 2. 2026-12-25, after the direction check-in

> attached supabase as plugin as well, also added pooler in .env, also signed in the vercel cli use that to deploy when you need. .env also have db password and i have used pooler instaed of db url so u can use that. as for the plan it looks fine for starting. we will revist this once we ahve basics done and first prototyep ready. please start.

### 3. 2026-12-25, sent while the first code was being written

> keep in mind as i mentioned in CLADUE.md that we commit stuff in order not all at once, liek when we finalise the decision for skeleton u should have commited then, also create .env.example as well so we can track when we added which vars.
> keep that in memory as well so this doens't get missed and we get only one final commit

### 4. 2026-12-25, sent while the first code was being written

> aslo your commits are nto following proper procedure, please use proper commit patterns used across the industry for each. also make sure we get a proper recocrd of these in memory so i dont have ot repeat myself

### 5. 2026-12-25, sent while the worker was being written

> keep pushing stuff to repo as well so we have proper time record as well, continue with the base and get it ready i will check it once this is doen adn ready, going afk till then. thanks

### 6. 2026-12-26, after the look-and-feel check-in

> yes please and do that automatically going forward. yes use ledger just keep design intact in the same as stripe ui clean and precise.

### 7. 2026-12-26, after the redesign was live

Quoting the two lines of the agent's report it replies to, then the request.

> • ARCHITECTURE.md: I can draft this from the code next.
> • PRODUCT.md: I need your answers to a few questions first.
>
> lets do this from your perspective first, then use a fable  agent to do arc review and possible optimization or a better solution for the same problem and start with that next, i recheck after that.

### 8. 2026-12-26, after the Fable agent stopped for lack of usage credits

> is review back?

### 9. 2026-12-26, approving an Opus agent in place of Fable

> yes please do that, then start fixing the findings

### 10. 2026-12-26, after the review fixes

> ask mayank form product here then from arch write multiple docs and refer them in arch start witha  centralized diagram in arch for the whoel pipeline

The agent then asked four questions for `PRODUCT.md` as multiple choice, with a
free-text option. The options picked:

- Why Ledger: all four offered (reads like a record; clean like Stripe; holds
  many events; apps side by side).
- Still to change: overview hierarchy.
- Build next: all four offered (gap check; processing receipts; real-world
  alerts; managing sources and apps).
- Hours spent: 5 to 10.

### 11. 2026-12-26, after reviewing the live site

The first lines are Mayank's. The rest is a review from a separate session,
pasted in.

> <pasted_content id="48e1">
> I rewrote the PRODUCT.md so refer to that, I left arch as it is as this looks betetr then what i cna come up with.
> I reviewwed the site manually and found the following issues, make sure you:
> - Confirm each problem yourself before changing it, and tell me if you disagree.
> - One commit per fix. For logic changes, write a failing test first.
>
> Failing deliveries look healthy (most important)
> Problem: an app that answers 422 to every event stays on a green "Receiving", and the overview says "6 deliveries are on the way". Nothing alerts until retries run out, about 10 hours on the default schedule. One event sent to an app answering 500 also shows only "Waiting" for about a minute.
> Where: app/(app)/page.tsx:15-23, DELIVERY_WORDS and AppState in app/ui.tsx, lib/alerts.ts, lib/queries.ts.
> Want:
> - A delivery that has failed and will be tried again says "Retrying", not "Waiting".
> - An app that is up but has failing deliveries shows an amber "Retrying, 6 failed", not green.
> - The overview headline says deliveries failed and are being retried.
> - A new alert, one per app, when deliveries have kept failing for longer than that app's alert_after_s. It gives the count, the last answer (such as 422) and that we are still retrying.
> - It closes when nothing is failing. It must not appear beside "app down" or "retries used up" for the same problem, or for a paused app.
> Watch out: this needs a new migration. alerts.kind has a check constraint, and relay.work_due() must know about the new alert or the scheduler won't wake up for it.
> Tests: all 422s alerts once; a failure that recovers before the delay does not alert; the alert closes on recovery; paused and down apps don't get it.
>
> Overview order
> Problem: four big numbers sit above the alert, then a red box and an amber box describe the same outage.
> Where: app/(app)/page.tsx, from Balance to the banner.
> Want: what needs Riya comes straight after the headline, in one box per outage with the reason, start time, customers affected and "See who". The numbers go below it.
>
> Outage report is hard to read
> Problem: lib/samples.ts has only 12 customers, so 300 events give each one 20 to 30 order numbers in a block.
> Where: lib/samples.ts:8, app/(app)/outages/[id]/page.tsx.
> Want: a few hundred made-up customers, all @example.com, with some repeats. Show the first few orders per customer, then "+ 12 more" that can be opened. Search must still find hidden orders.
>
> Apps page never refreshes itself
> Problem: app/refresh.tsx:22 skips when any input is checked, and the Apps page has source boxes checked by default.
> Want: skip only when someone is really selecting rows or editing a form. Unsaved edits on the Apps page must not be lost.
>
> Long data and small screens
> - A long customer value pushes the event page sideways at 390px. Wrap long text in the h1 and the facts list.
> - The "set aside" box on Sources has no padding, because .problems only pads its li items.
> - A 1.5 MB payload is re-sent every 5 seconds. Show the first part with a way to see it all, and stop refreshing once every delivery is finished.
> - Moving between pages on a slow connection shows no loading sign. Check whether app/loading.tsx needs to be inside app/(app).
>
> Using it without instructions
> - The empty overview should point to Try it.
> - After sending one event, Try it should show what happened at each app, with a link to the event.
>
> When the fixes are done
> - Run npm test, typecheck and build, then migrate, deploy and run npm run scenarios on the live site.
> - Check the live site at 390px and on a laptop: one healthy app with one failing, an app answering 422, an outage and its recovery, and the empty overview.
> - Add this review to ai/REVIEW.md, saying it came from a separate session, with what was fixed and what wasn't. Update ai/TEST-RUNS.md, docs/ and the README known problems to match.
> - Finish with a short list: fixed, not fixed and why, and what I need to do.
>
>
> </pasted_content id="48e1">

### 12. 2026-12-26, while those fixes were being made

> This will be last part of this project do this i will do one fianl reveiw then we will wrpa up here.
> This is enough for time being. make sure to check it overall properly once these fixes are in so i dont get them twice.

> what is the demo password?

> [Image #2] just seen as well, even a held event says waiting when it shodl say otherwise check this and make sure all state are correct

The last one came with a screenshot of an event held for a down app and labelled
"Waiting".

### 13. 2026-12-26, when the demo recording started

> ok all fixes done or anything still left?

> ok I am starting demo recording for this project, please dont depoy anything you can validate the stuff as you see fit later for now check the code and see if we missed anything then wrap up thanks

### 14. 2026-12-26, with the demo video recorded

> https://www.loom.com/share/5cf5519c96914d32bd2c79f6deaee238 demo video, give me commadn so i can get upload this sesison to paxel, also do a qucik sacn on the ai fodler for any env and external project if it is tehre rmeove ti befor e i amke the repo public. Using it without instructions                                                   │ Not checked; needs a person is tchecked i just reported and recored it whole.

> the command?

### 15. 2026-12-26, after the Paxel upload

> I ran the script here is the public reort please mention in the repo. leave old history as it is repo is already public now. llink: https://paxel.ycombinator.com/results/ey7plvax
