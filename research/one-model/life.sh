#!/usr/bin/env bash
# Runs the versions of the scenes that the app made (life.gpu.test.ts), through the lock of the graphics card.
#   bash research/one-model/life.sh <name> '{"models":["jones","extended"],"steps":{"jones":3000,"extended":3000}}'
set -euo pipefail
cd "$(dirname "$0")/../.."
export OUT=${OUT:-research/one-model/out/life}
mkdir -p "$OUT"/pics
VITE_OUT=$OUT VITE_TAG=$1 VITE_LIFE=$2 lockf -k /tmp/slime-gpu.lock npx vitest run \
  --config research/one-model/vitest.config.ts research/one-model/life.gpu.test.ts >"$OUT/$1.log" 2>&1 </dev/null
grep -c error "$OUT/$1.jsonl" || true
