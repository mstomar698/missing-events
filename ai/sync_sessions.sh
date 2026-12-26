#!/bin/sh
# Exports the sessions, then commits and pushes them if they changed.
# Nothing is committed if the export fails or a key survives redaction.
#
# Automatic publishing was agreed while the repository was private. It is public
# now, so this does nothing unless asked: sh ai/sync_sessions.sh --publish
[ "${1:-}" = "--publish" ] || exit 0
cd "$(dirname "$0")/.." || exit 1

out=$(python3 -I ai/save_sessions.py 2>&1) || { echo "Sessions not saved: $out" >&2; exit 1; }
[ "$(git branch --show-current)" = main ] || exit 0
git add -- ai/sessions || exit 1
git diff --cached --quiet -- ai/sessions && exit 0
git commit -q -m "chore(ai): update session transcripts" -- ai/sessions || exit 1
git push -q origin main || { echo "Sessions committed but not pushed." >&2; exit 1; }
