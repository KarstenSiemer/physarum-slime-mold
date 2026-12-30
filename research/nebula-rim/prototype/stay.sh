#!/bin/sh
# Does the colony at 256 cells keep its tubes? 3000 steps with the settings of best.json, three new seeds, 30 minutes.
cd "$(dirname "$0")"
mkdir -p out
C="N=256 agents=2000000 init=1 R0=.09 SO=4 blur=.5 SA=34 RA=32 SS=.9 leave=1 fly=40 swap=420 steps=3000 every=500 w=1600 h=900 inside=1 L.far=330 L.fog=3.2 L.open=40 L.near=6 L.dens=.02 L.warm=40 L.gain=.95 L.shade=.9 L.dark=.12 L.gas=.2"
for s in 302 303 304; do nice -n 10 ./run $C seed=$s out=out/seed$s; done
