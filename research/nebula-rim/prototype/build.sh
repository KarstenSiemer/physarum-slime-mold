#!/bin/sh
cd "$(dirname "$0")" && clang -O3 -ffast-math -mcpu=native -Xclang -fopenmp -I/opt/homebrew/opt/libomp/include "$1.c" -L/opt/homebrew/opt/libomp/lib -lomp -o "$1"
