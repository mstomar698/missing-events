# Prompts

## How the agent was set up

- `CLAUDE.md` in the repo root holds the working rules: who decides what, four
  check-ins where the agent stops and waits, commit rules and the document rules.
- `BRIEF.md` is the assignment as received.
- Raw sessions are in `ai/sessions`, written by `ai/save_sessions.py`, which
  replaces keys and personal data with `[redacted:...]`.
- A Stop hook in `.claude/settings.local.json` (not committed) runs
  `ai/sync_sessions.sh`, which exports the sessions, commits and pushes them.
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
