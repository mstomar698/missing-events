# Prompts

## How the agent was set up

- `CLAUDE.md` in the repo root holds the working rules: who decides what, four
  check-ins where the agent stops and waits, commit rules and the document rules.
- `BRIEF.md` is the assignment as received.
- Raw sessions are in `ai/sessions`, written by `ai/save_sessions.py`, which
  replaces keys and personal data with `[redacted:...]`.
- Tool: Claude Code. Separate agents fetch documentation pages and review the
  plan against the brief.

## Prompts as sent

### 1. 2026-12-25

> Hey, we are starting with a new project in this chat, please check if you have github access and vercel access. so we can use it properly. use my personal "mstomar698" with repo "missing-events" for this project. I already added project info and summary of what we are building in BRIEF.md and created a CLAUDE.md for you to follow. we will record the transcript and prompts as they come in and as we discuss in the designated folder.
> Start exploring the idea, come up with the plan, check it across the web, use an seaprate agent to check if it contradicst to any fact in the brief and plan ideology.
