#!/usr/bin/env bash
# Runs a list of jobs.ts in the real engine. The logs and pictures go to research/worlds/out/switches (git ignores it).
#   bash research/switches/go.sh fault
set -euo pipefail
cd "$(dirname "$0")/../.."
here=research/switches out=research/worlds/out/switches list=$1
mkdir -p "$out/lists"
node --import ./research/flow/register.mjs $here/jobs.ts "$list" >"$out/lists/$list.json"
VITE_OUT=$out VITE_SW_JOBS=$(cat "$out/lists/$list.json") \
  npx vitest run --config $here/vitest.config.ts $here/run.gpu.test.ts >"$out/lists/$list.log" 2>&1 ||
  { grep -E 'Error' "$out/lists/$list.log" | head -5; exit 1; }
node --import ./research/flow/register.mjs $here/tally.ts "$out/lists/$list.json"
