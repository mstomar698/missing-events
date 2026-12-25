#!/usr/bin/env bash
# Deploys exactly what is committed to production.
#
# It uploads an export of HEAD rather than the working folder. An export has no
# git history, which matters on a Vercel Hobby account whose GitHub login is not
# connected: Vercel then cannot match the commit author and blocks the deploy.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .vercel/project.json ] || { echo "Run 'vercel link' first."; exit 1; }
git diff --quiet HEAD || { echo "Commit your changes first."; exit 1; }

out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
git archive HEAD | tar -x -C "$out"
cp -R .vercel "$out/.vercel"
rm -rf "$out/ai"
vercel deploy --prod --yes --cwd "$out"
