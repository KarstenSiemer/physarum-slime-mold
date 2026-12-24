#!/usr/bin/env bash
# Builds the copy of the scene Closed rim and its measure, and runs a set of cases (ADR 0115, and ADR 0119 from `today`
# on). Needs a C compiler.
#
#   bash research/worlds/run.sh check           one seed of five cases, against the logs (4 minutes)
#   bash research/worlds/run.sh moves           rooms 16 and 8 in the three ways to move, 3 seeds (15 minutes)
#   bash research/worlds/run.sh dial            the rooms from none to 1, 3 seeds (30 minutes)
#   bash research/worlds/run.sh disc            rooms 8, 4 and 2 with the disc of radius 3, 3 seeds (15 minutes)
#   bash research/worlds/run.sh one             room 1: each change alone, and both, 3 seeds (10 minutes)
#   bash research/worlds/run.sh cause           room 1, the blocked rule of the app: why it fails, 3 seeds (5 minutes)
#   bash research/worlds/run.sh births          births against no births, to step 2,500, 1 seed (20 minutes)
#   bash research/worlds/run.sh today           Closed rim to a radius of 600, seeds 7, 8 and 9 (5 minutes)
#   bash research/worlds/run.sh supply          the supply of the edge, 8 seeds (10 minutes)
#   bash research/worlds/run.sh controls        births anywhere, agents that leave anywhere, half and double (10 minutes)
#   bash research/worlds/run.sh rim             the rim rules, seeds 7, 8 and 9 (10 minutes)
#   bash research/worlds/run.sh values          each rim rule halved and doubled, seed 7 (30 minutes)
#   bash research/worlds/run.sh <file>          the cases of a file, one per line, in the keys of room.c
#   bash research/worlds/run.sh list <set>      prints the cases of a set
#
# At most JOBS runs at the same time (4), with nice. The dumps and logs go to research/worlds/out/, which git ignores.
# A dump is 1 to 4 MB. A case whose log exists does not run again, so a name stands for one case in all sets. No GPU.
set -euo pipefail
cd "$(dirname "$0")/../.."
here=research/worlds out=research/worlds/out

# The start disc of a room has the radius 200 and is 60 % full, so the number of agents grows with the room.
start() { echo "agents=$(awk -v n="$1" 'BEGIN { printf "%d", 0.6 * n * 3.14159265358979 * 200 * 200 + 0.5 }') r0=200"; }
# Room 1 with both rules, at its best values. Its disc has the radius 300, so that it has agents enough.
both='room=1 agents=169646 r0=300 disc=3 thick=12 blocked=near look=6 sensor=2'

# To a radius of 600 cells, and the rim rules.
big='steps=4600 size=430,600'
rules='tr=0.0125 da=1 na=0.5 ts=0.6 kk=0.1225'

cases() {
  local s n t m
  case $1 in
    check)
      echo "name=scene-s7 seed=7 steps=700 snap=500,700"
      echo "name=n8-order-s7 room=8 $(start 8) seed=7 steps=1000 snap=500,1000"
      echo "name=n8-exact-s7 room=8 moves=exact $(start 8) seed=7 steps=1000 snap=500,1000"
      echo "name=both1-order-s7 $both seed=7 steps=700 snap=500,700"
      echo "name=both1-exact-s7 $both moves=exact seed=7 steps=700 snap=500,700"
      ;;
    moves)
      for s in 1 2 3; do for n in 8 16; do for m in order exact one; do
        echo "name=n$n-$m-s$s room=$n moves=$m $(start $n) seed=$s steps=1000 snap=500,1000"
      done; done; done
      ;;
    dial)
      for s in 1 2 3; do
        echo "name=scene-s$s seed=$s steps=1000 snap=500,1000"
        for n in 16:30 8:30 6:30 4:21 2:15 1:3.75; do
          t=${n#*:} n=${n%:*}
          echo "name=dial$n-s$s room=$n thick=$t $(start "$n") seed=$s steps=1500 snap=500,1000,1500 size=330"
        done
      done
      ;;
    disc)
      for s in 1 2 3; do
        for n in 8:23 4:16 2:11; do
          t=${n#*:} n=${n%:*}
          for m in order exact; do
            echo "name=disc$n-$m-s$s room=$n disc=3 thick=$t moves=$m $(start "$n") seed=$s steps=1000 snap=500,1000"
          done
        done
      done
      ;;
    one)
      for s in 1 2 3; do
        t="room=1 agents=169646 r0=300 seed=$s steps=1000 snap=500,1000"
        echo "name=one-turn-s$s $t thick=3.75"
        echo "name=one-disc-s$s $t thick=4 disc=3"
        echo "name=one-near-s$s $t thick=12 blocked=near"
        for m in order exact; do
          echo "name=both1-$m-s$s $both moves=$m seed=$s steps=1000 snap=500,700,1000"
        done
      done
      ;;
    cause)
      for s in 1 2 3; do for m in order exact; do
        t="room=1 agents=169646 r0=300 moves=$m seed=$s steps=1000 snap=1000"
        echo "name=cause-turn-$m-s$s $t thick=3.75"
        echo "name=cause-lays-$m-s$s $t thick=3.75 lays=1"
      done; done
      ;;
    births)
      echo "name=plain-s1 seed=1 steps=2500 snap=700,1500,2500"
      echo "name=births80-s1 agents=607000 births=80 cap=2831155 seed=1 steps=2500 snap=700,1000,1500,2500"
      echo "name=few-s1 agents=607000 seed=1 steps=1500 snap=700,1500"
      ;;
    today) for s in 7 8 9; do echo "name=today-s$s seed=$s $big"; done ;;
    supply) for s in 1 2 3 7 8 11 12 13; do echo "name=supply-s$s supply=0.003 seed=$s $big"; done ;;
    controls)
      for s in 7 8; do
        echo "name=anywhere-s$s supply=0.003 arrive=anywhere share=0.0018 seed=$s $big"
        echo "name=everywhere-s$s supply=0.0018 leave=everywhere seed=$s $big"
        echo "name=supply-half-s$s supply=0.0015 seed=$s $big"
        echo "name=supply-double-s$s supply=0.006 seed=$s $big"
      done
      ;;
    rim) for s in 7 8 9; do echo "name=rim-s$s $rules seed=$s $big"; done ;;
    values)
      # The first values of the turn and of the starving were 0.025 and 0.6; the check chose the others.
      for v in tr=0.00625 tr=0.025 da=0.5 da=0.6 na=0.25 na=1 ts=0.3 ts=1.2 kk=0.1168 kk=0.1339; do
        echo "name=rim-$v-s7 $rules $v seed=7 $big"
      done
      ;;
    *) grep -v '^#' "$1" | grep . ;;
  esac
}

if [ "${1:-}" = list ]; then
  cases "$2"
  exit
fi
mkdir -p $out/runs $out/log
${CC:-cc} -O2 -o $out/room $here/room.c -lm
${CC:-cc} -O2 -o $out/measure $here/measure.c -lm
[ $# -gt 0 ] || exit 0
cases "$1" | tr '\n' '\0' | xargs -0 -n 1 -P "${JOBS:-4}" bash -c '
  name=${0#name=} log='$out'/log/${name%% *}.txt
  if [ ! -e "$log" ]; then nice -n 10 '$out'/room $0 > "$log.part" && mv "$log.part" "$log"; fi'
case $1 in
  check) python3 $here/tables.py check ;;
  today | supply | controls | rim | values)
    cases "$1" | while read -r name _; do f=$out/runs/${name#name=}-r0600.bin
      if [ -e "$f" ]; then echo "$f"; else echo "${name#name=}: a radius of 600 not reached" >&2; fi
    done | xargs python3 $here/look.py
    ;;
esac
