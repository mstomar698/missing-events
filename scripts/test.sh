#!/usr/bin/env bash
# Runs the tests against a throwaway local Postgres, never the real database.
# Set TEST_DATABASE_URL to use a server you already have (its relay schema is dropped).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${TEST_DATABASE_URL:-}" ]; then
  # Homebrew's 17 first: an older initdb may be on the PATH, and production runs 17.
  if command -v brew >/dev/null && [ -x "$(brew --prefix postgresql@17)/bin/initdb" ]; then
    PATH="$(brew --prefix postgresql@17)/bin:$PATH"
  fi
  if ! initdb --version 2>/dev/null | grep -q ' 17\.'; then
    echo "Install Postgres 17, or set TEST_DATABASE_URL."; exit 1
  fi
  dir="$(mktemp -d)"
  trap 'pg_ctl -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
  initdb -D "$dir/data" -U postgres -A trust >/dev/null
  port="${TEST_PG_PORT:-54331}"
  pg_ctl -D "$dir/data" -o "-p $port -k ''" -l "$dir/log" -w start >/dev/null
  export TEST_DATABASE_URL="postgres://postgres@127.0.0.1:$port/postgres"
fi

npx vitest run "$@"
