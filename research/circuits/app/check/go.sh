#!/bin/bash
# go.sh <jobs.json> <folder> [port]
cd "$(dirname "$0")/../../../.." || exit 1
rm -f "$2/rows.jsonl"
CHECK_JOBS=$1 CHECK_OUT=$2 CHECK_PORT=${3:-4243} npx vitest run --config research/circuits/app/check/vitest.config.ts >"$2.log" 2>&1 || tail -30 "$2.log"
node research/circuits/app/check/count.ts "$2/rows.jsonl"
