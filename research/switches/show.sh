#!/usr/bin/env bash
# The counts of single runs by their names: bash research/switches/show.sh stair-door-1 stair-flow-1
cd "$(dirname "$0")/../.."
out=research/worlds/out/switches
for n in "$@"; do head -1 "$out/runs/$n.jsonl"; done | node -e "
const l=require('fs').readFileSync(0,'utf8').trim().split('\n').map((x)=>JSON.parse(x).job);
require('fs').writeFileSync('$out/lists/show.json',JSON.stringify(l))"
node --import ./research/flow/register.mjs research/switches/tally.ts "$out/lists/show.json" $LONG
