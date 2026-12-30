#!/bin/bash
# research/strains/run.sh <jobs.json> <output folder>
# Variables: STRAINS_MINUTES (stop after so many minutes; a second start goes on), STRAINS_KEEP=1 (keep the tones for
# remeasure.ts), STRAINS_SIDE (side of a picture, 384), STRAINS_PICS=0 (numbers only).
set -euo pipefail
cd "$(dirname "$0")/../.."
[ $# -eq 2 ] || { echo "usage: $0 <jobs.json> <output folder>"; exit 2; }
export STRAINS_JOBS=$1 STRAINS_OUT=$2
mkdir -p "$2"
exec npx vitest run --config research/strains/vitest.config.ts
