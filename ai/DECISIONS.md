# Decisions

| Date | Decision | Why | Also considered | Who |
|---|---|---|---|---|
| 2026-12-25 | Sessions are exported by a script that works out what is private at run time | Repeatable, and the private values are never written into the repo | Editing copies by hand | Claude |
| 2026-12-25 | Created the GitHub repo as private; session files not yet committed | Anything the export missed would stay in git history | Committing sessions at once | Mayank named the repo, Claude chose the timing |
| 2026-12-25 | "App down" trips only on failures across different events, and probes rotate | One bad event could otherwise block an app's queue (found in review) | Counting consecutive failures | Claude, proposed |

Direction, stack and the extra feature are open until the first check-in; the
proposals are in `ai/PLAN.md`.
