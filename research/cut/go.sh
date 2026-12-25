#!/usr/bin/env bash
# Runs a list of jobs.ts in the real engine. The pictures and logs go to research/worlds/out/cut (git ignores it).
#   bash research/cut/go.sh rim
set -euo pipefail
cd "$(dirname "$0")/../.."
here=research/cut out=research/worlds/out/cut list=$1
mkdir -p "$out/lists"
node --import ./research/flow/register.mjs $here/jobs.ts "$list" >"$out/lists/$list.json"
VITE_CUT_JOBS=$(cat "$out/lists/$list.json") \
  npx vitest run --config $here/vitest.config.ts $here/run.gpu.test.ts >"$out/lists/$list.log" 2>&1 ||
  { grep -E 'Error' "$out/lists/$list.log" | head -5; exit 1; }
