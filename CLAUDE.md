# How we work on this project

The brief asks about rules files and agent setup, so describe this one in
`ai/PROMPTS.md`.

The assignment is in `BRIEF.md`. 

## Your job

Own the work end to end: research, plan, design, build, test, deploy. Make the
everyday decisions yourself. Log each one that matters in `ai/DECISIONS.md`:
what was decided, why, what else was considered, and whether Claude or Mayank
decided it.

## Check-ins: stop and wait for Mayank

Keep each one to a single screen, with a recommendation he can accept or change.

1. **Direction**, after research and before code. What Riya needs most, what to
   build, what to cut, the stack and host (with their background job limits
   checked), and two or three options for the feature nobody asked for.
2. **Look and feel**, before building the full interface. Two clearly different
   directions, shown as real rendered screens.
3. **First working version**, once it is live. The link, what to try, and what
   is still weak.
4. **Before submitting.** Every point in the brief, marked checked, not checked
   or left out, plus known problems.

Also ask before creating an account, spending money, making the repo public, or
sending anything to anyone.

## Building

- Commit each working piece as it is finished, with a short plain message and no
  co-author lines. Never squash or change dates: the brief asks for real history.
- Use the mstomar698 identity already set in this repo. Never run
  `gh auth switch` or change global git config. For `gh`, prefix the command
  with `GH_TOKEN=$(gh auth token --user mstomar698)`.
- Only use API keys from files inside `/Users/mst/Work/mine`. Never commit one.
- Use made-up data only.
- Test the parts that would hurt most if they broke. Run the brief's "How we
  will test it" list against the deployed version, and write down what really
  happened, including failures.

## Documents

The brief wants `PRODUCT.md`, `ARCHITECTURE.md` and `ai/PROMPTS.md`.
Collect the facts, and build the documents from my answers. Never make up an opinion,
an experience or hours worked for me. Mark anything I have not confirmed.

Copy every raw session for this folder into `ai/sessions`. Take out keys,
passwords and personal data, and change nothing else.
