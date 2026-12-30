#!/bin/bash
# go.sh <jobs.json> <folder>: runs the jobs in the real engine and prints the counts. The folder gets results.jsonl and pictures.
cd "$(dirname "$0")/../.." || exit 1
mkdir -p "$2"
rm -f "$2/results.jsonl"
LOGIC_JOBS=$(realpath "$1") LOGIC_OUT=$2 npx vitest run --config research/light-circuits/vitest.config.ts >"$1.log" 2>&1 || tail -30 "$1.log"
node research/light-circuits/${3:-score}.ts "$2/results.jsonl"
