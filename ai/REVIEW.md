# Architecture review and what was done about it

On 2026-12-26 a separate Opus agent reviewed the code and `ARCHITECTURE.md`
without changing anything. A Fable agent was asked for first but stopped for
lack of usage credits. The full report is in the session files. Verdict: keep the
design and fix specific faults.

Each fault got a test that failed before the fix.

| Finding | Done |
|---|---|
| Releasing held events twice at once deleted accepted events | Fixed |
| A zero byte or a huge number in a payload made the event impossible to store | Fixed |
| Three always-failing events kept taking a healthy app down, and never gave up | Fixed, in a narrower form than proposed |
| An event that arrived with no app attached could never be delivered | Fixed |
| "Delete all events" could deadlock with the worker | Fixed, and the same for sending again |
| An alert webhook down for about 25 s lost the message | Fixed |
| A slow app delayed alerts | Fixed |
| Successes queued behind a lock on the app | Fixed |
| A stalled instance could keep an app locked | Limits added; the stall itself was not reproduced |
| A late "unknown" overwrote the app's answer in the history | Fixed |
| Held requests capped at 200, oldest deleted | Raised to 2,000 or 20 MB, and the alert says when dropping |
| An error after the event was saved returned 500 | Fixed |
| A paused app could still alert as down | Fixed |
| Fixing a down app's address waited for the next probe | Fixed |
| An open tab used up free allowance | Slower when untouched |
| Function time limit left little room | Raised to 120 s |

## Not done

- A second message when a "gave up" alert's count grows: the rule is one alert
  per problem.
- Adding waiting deliveries to the outage when resuming: arrivals are already
  added to an open outage.
- Higher concurrency for the demo apps, and claiming inside a stored function.
- The changes that only matter at much larger scale: batching, a long-lived
  worker, partitioning, running counts, rate limits.

# Review of the live site

On 2026-12-26 a **separate session** reviewed the live site, and Mayank passed its
findings on. The request is prompt 11 in [PROMPTS.md](PROMPTS.md). Each problem
was reproduced on the old code before it was changed, and logic changes got a
test that failed first.

| Finding | Done |
|---|---|
| An app answering 422 stayed green, the overview said "on the way", nothing alerted | Fixed: "Retrying", amber "Retrying, N failed", its own headline, and a new alert |
| One event to an app answering 500 showed only "Waiting" | Fixed |
| Numbers above the alert; two boxes for one outage | Fixed: one box per outage, above the numbers |
| Twelve customers made the outage report unreadable | Fixed: a few hundred customers, long order lists folded and still searchable |
| The Apps page never refreshed | Fixed: it pauses only while you are selecting or editing |
| A long value pushed the event page sideways at 390 px | Fixed. The facts list already wrapped; it was the heading |
| The "set aside" box had no padding | Fixed |
| A 1.5 MB payload was re-sent every 5 s | Fixed: the first part, the rest on demand, and no refresh once delivered |
| No loading sign between pages | Fixed |
| The empty overview did not point to Try it | Fixed |
| Try it did not show what happened to one event | Fixed |

Nothing on the list was left out.

Found while fixing it, and fixed:

- Every refresh also re-fetched each link on the page, 17 requests each time on
  the overview, which would use up the host's monthly allowance in days.
- Long source and app names pushed five screens sideways on a phone.
- The tests had been running on whatever Postgres was on the `PATH` (14, not the
  17 the project says).
- The built-in apps had no way to answer 422, so the new alert could not be tried
  on the live site. One was added: **Refuse with 422**.

Mayank then saw a held event labelled "Waiting" and asked for every state to be
checked. Also wrong, and fixed: entries for down or paused apps; the headline for
a paused app ("on the way"); an app that had given up on deliveries shown as
"Receiving"; a paused app's outage as "Down now"; the outage report's "waiting"
while nothing was being sent; and "1 events".

The final look over the screens also found the "gave up" alert saying an app
"keeps failing 3 event(s)". Reworded.
