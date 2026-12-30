#!/usr/bin/env bash
# The study of the margin of the growth front (2026-12-21): runs a list of cases of margin.gpu.test.ts one after another
# (one GPU job at a time), then measures each with margin.ts. The dumps and the measures lie in
# research/front/out/margin/<name>/ (git ignores out/). Usage:
#   bash research/front/margin.sh smoke         the Crown, seed 1, WebGPU, 2,000 steps, dumps at 1,000 and 2,000
#   bash research/front/margin.sh <file>        one case per line: the keys of margin.gpu.test.ts, VITE_NAME first, e.g.
#                                               VITE_NAME=start-s1 VITE_SCENE=three-networks VITE_RULES=1 VITE_SEED=1 VITE_STEPS=16000 VITE_DUMP=8000,16000
#                                               VITE_PATCH holds JSON in single quotes. A line with # first is a comment.
#   bash research/front/margin.sh measure <name> measures one run again
# A run deletes the old dumps and measures of its name first. With RUN_ONLY=1 a list only runs; measure later. A case with
# VITE_FIELDS=trail only runs too: its dumps lack the fields that margin.ts reads.
# A case that fails does not stop the list.
set -euo pipefail
cd "$(dirname "$0")/../.."
RUN="npx vitest run --config research/vitest.config.ts research/front/margin.gpu.test.ts"
MEASURE="node --import ./research/flow/register.mjs research/front/margin.ts"

# Runs one case (a line of keys) and measures it.
one() {
  local line="$1"
  (
    eval "export $line"
    : "${VITE_NAME:?a case needs VITE_NAME}"
    [[ "$VITE_NAME" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "bad name: $VITE_NAME" >&2; exit 1; }
    local log="research/front/out/margin/$VITE_NAME.log"
    rm -rf "research/front/out/margin/$VITE_NAME"
    mkdir -p research/front/out/margin
    echo "== $VITE_NAME"
    $RUN < /dev/null > "$log" 2>&1 || {
      echo "run failed, see $log" >&2
      exit 1
    }
    [ -n "${RUN_ONLY:-}" ] || [ "${VITE_FIELDS:-}" = trail ] || $MEASURE "research/front/out/margin/$VITE_NAME"
  )
}

case "${1:-}" in
  smoke)
    one "VITE_NAME=smoke-crown-s1 VITE_SCENE=crown VITE_SEED=1 VITE_STEPS=2000 VITE_DUMP=1000,2000 VITE_BACKEND=webgpu"
    ;;
  measure)
    $MEASURE "research/front/out/margin/${2:?a name}"
    ;;
  '')
    echo "usage: bash research/front/margin.sh smoke|measure <name>|<file of cases>" >&2
    exit 1
    ;;
  *)
    while IFS= read -r line || [ -n "$line" ]; do
      [[ -z "${line// /}" || "$line" == \#* ]] && continue
      one "$line" || echo "FAILED: $line"
    done < "$1"
    ;;
esac
