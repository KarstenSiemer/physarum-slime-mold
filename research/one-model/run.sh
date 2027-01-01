#!/usr/bin/env bash
# Runs one scene in the real engine, through the lock of the graphics card. job.ts has the words.
#   OUT=<folder> bash research/one-model/run.sh maze joined 101-105 14400 dumps=1000,7200,14400
set -euo pipefail
cd "$(dirname "$0")/../.."
here=research/one-model
export OUT=${OUT:-research/one-model/out/base}
mkdir -p "$OUT"/{runs,dumps,pics,logs}
job=$(node --import ./research/flow/register.mjs $here/job.ts "$@")
name=$(tr -c 'a-zA-Z0-9.\n' '-' <<<"$1-$2-$3-$4-${*:5}" | cut -c1-120)
began=$(date +%s)
if VITE_OUT=$OUT VITE_OM_JOB=$job lockf -k /tmp/slime-gpu.lock npx vitest run --config $here/vitest.config.ts \
  $here/run.gpu.test.ts >"$OUT/logs/$name.log" 2>&1 </dev/null
then echo "ok $name $(($(date +%s) - began)) s with the wait"
else echo "FAILED $name"; grep -m5 -E "Error|error" "$OUT/logs/$name.log"; exit 1; fi
