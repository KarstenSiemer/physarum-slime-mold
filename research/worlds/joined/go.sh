#!/usr/bin/env bash
# Runs a list of jobs.ts in the real engine and measures it. It uses the GPU, some lists for hours.
#
#   bash research/worlds/joined/go.sh smoke            under a minute
#   bash research/worlds/joined/go.sh mazes 1,2,3      a list with other seeds than 7, 8 and 9
#   PLAIN=1 bash research/worlds/joined/go.sh digests  without the hooks of rim.ts, to <OUT>/plain
#
# To compare the two digests (no line of output means the same bytes):
#   for f in closed-s7 fm-s7; do diff <(grep -o '"trailSha.*' $OUT/$f.jsonl) <(grep -o '"trailSha.*' $OUT/plain/$f.jsonl); done
#
# The output goes to OUT (research/worlds/out/joined, which git ignores): <list>.json, <list>.log, one .jsonl and the
# dumps of each run, and the measures in <list>.txt. A dish of 20,000 steps writes about 100 MB.
set -euo pipefail
cd "$(dirname "$0")/../../.."
here=research/worlds/joined out=${OUT:-research/worlds/out/joined} list=$1
[ -z "${PLAIN:-}" ] || out=$out/plain
ts() { node --import ./research/flow/register.mjs "$@"; }
mkdir -p "$out"
ts $here/jobs.ts "$@" >"$out/$list.json"
file=run
if [ "$list" = time ]; then file='time'; fi
VITE_OUT=$out VITE_PLAIN=${PLAIN:-} VITE_WG_JOBS=$(cat "$out/$list.json") \
  npx vitest run --config $here/vitest.config.ts $here/$file.gpu.test.ts >"$out/$list.log" 2>&1 ||
  { grep -E 'Error' "$out/$list.log" | head -5; exit 1; }
{
  ts $here/mazes.ts "$out/$list.json"
  bins=() dishes=()
  while read -r name dish; do
    for f in "$out/$name"-[rt][0-9]*.bin; do [ ! -e "$f" ] || bins+=("$f"); done
    [ "$dish" = false ] || dishes+=("$name")
  done < <(node -p 'JSON.parse(fs.readFileSync(process.argv[1])).map((j) => `${j.name} ${!!j.bins && j.scene === "food-ring"}`).join("\n")' "$out/$list.json")
  [ ${#bins[@]} = 0 ] || python3 research/worlds/look.py "${bins[@]}"
  [ ${#dishes[@]} = 0 ] || python3 $here/net.py "$out" "${dishes[@]}"
} | tee "$out/$list.txt"
