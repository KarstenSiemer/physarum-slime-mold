#!/bin/bash
# go.sh <jobs.json> <folder>: runs the jobs in the real engine and prints the counts. The folder gets results.jsonl and pictures.
cd "$(dirname "$0")/../../.." || exit 1
rm -f "$2/results.jsonl"
GATE_JOBS=$(realpath "$1") GATE_OUT=$2 npx vitest run --config research/circuits/app/vitest.config.ts >"$1.log" 2>&1 || tail -30 "$1.log"
node research/circuits/app/count.ts "$2/results.jsonl"
