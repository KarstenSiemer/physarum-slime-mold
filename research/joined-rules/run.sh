#!/usr/bin/env bash
# Runs a list of jobs.ts in the real engine, one job after the other. The logs, pictures and measures go to
# research/worlds/out/joined-rules (git ignores it). It needs a graphics card with WebGPU, and cc for measure.c.
#   bash research/joined-rules/run.sh dish [seeds, as 1,2]
set -euo pipefail
cd "$(dirname "$0")/../.."
here=research/joined-rules out=${OUT:-research/worlds/out/joined-rules}
mkdir -p "$out"/{runs,shape,tmp}
cc -O2 -o "$out/measure" $here/measure.c -lm
node --import ./research/flow/register.mjs $here/jobs.ts "$1" "${2:-}" >"$out/tmp/$1.jobs"
while read -r job <&3; do
  run=$(sed -E 's/.*"name":"([^"]*)".*/\1/' <<<"$job")
  VITE_OUT=$out VITE_JR_JOB=$job npx vitest run --config $here/vitest.config.ts $here/run.gpu.test.ts \
    >"$out/tmp/$run.log" 2>&1 </dev/null || { echo "FAILED $run"; grep -m3 Error "$out/tmp/$run.log"; continue; }
  if ls "$out/tmp/$run"-*.bin >/dev/null 2>&1; then
    side=$(head -1 "$out/runs/$run.jsonl" | sed -E 's/.*"w":([0-9]+).*/\1/')
    "$out/measure" "$side" "$out/tmp/$run"-*.bin | tee "$out/shape/$run.txt"
  fi
  if ls "$out/tmp/$run"-*.b64 >/dev/null 2>&1; then
    cp "$out/runs/$run.jsonl" "$out/tmp/"
    DIR="$out/tmp/" node --import ./research/flow/register.mjs research/flow/engine/measure-maze.ts "$run" | tee "$out/shape/$run.txt"
  fi
  rm -f "$out/tmp/$run"*
  echo "$run $(tail -1 "$out/runs/$run.jsonl")"
done 3<"$out/tmp/$1.jobs"
