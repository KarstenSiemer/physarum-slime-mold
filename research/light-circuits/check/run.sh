#!/bin/bash
# run.sh <folder> <name>...: runs <folder>/<name>.json in the real engine, one after the other. A result is never replaced.
cd "$(dirname "$0")/../../.." || exit 1
D=$1
shift
for N in "$@"; do
  mkdir -p "$D/$N"
  CHECK_JOBS=$D/$N.json CHECK_OUT=$D/$N npx vitest run --config research/light-circuits/check/vitest.config.ts >"$D/$N.log" 2>&1 || tail -30 "$D/$N.log"
done
