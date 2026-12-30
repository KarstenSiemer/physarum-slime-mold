#!/bin/bash
# Stills and measures of a long run:  endless.sh <folder> '{"seed":302}' 60,300,1000 [width height]
# Volume dumps are 22 MB each at 224 cells and go away at the end. ROOT is the folder with src/ (default: this repository).
T=$(cd "$(dirname "$0")"; pwd); mkdir -p "$1"; N=$(echo "$2" | sed -n 's/.*"cells":\([0-9]*\).*/\1/p')
[ -x "$1/measure" ] || { clang -O3 -ffast-math -mcpu=native -Xclang -fopenmp -I/opt/homebrew/opt/libomp/include "$T/measure.c" -L/opt/homebrew/opt/libomp/lib -lomp -o "$1/measure" && cc -O3 -o "$1/bends" "$T/bends.c" -lm; }
node "$T/stills.mjs" "$1" "$2" "$3" "${4:-1920}" "${5:-1200}" dump 2>&1 | grep " s$"
f=$(ls "$1"/*.trail | sed 's/.trail$//'); "$1/measure" "${N:-224}" $f; "$1/bends" "${N:-224}" $f; rm "$1"/*.trail "$1"/*.agents
