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
