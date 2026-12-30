#!/bin/bash
# count.sh <folder> <name>...: runs <folder>/<name>.json in the real engine, one after the other, and counts (tally.ts).
cd "$(dirname "$0")/../.." || exit 1
D=$1
shift
for N in "$@"; do
  mkdir -p "$D/$N"
  rm -f "$D/$N/results.jsonl"
  LOGIC_JOBS=$D/$N.json LOGIC_OUT=$D/$N npx vitest run --config research/light-circuits/vitest.config.ts >"$D/$N.log" 2>&1 || tail -30 "$D/$N.log"
  node --import ./research/flow/register.mjs research/light-circuits/tally.ts "$D/$N/results.jsonl" "$D/$N.json"
done
