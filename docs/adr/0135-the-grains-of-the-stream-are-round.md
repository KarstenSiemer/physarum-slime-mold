# 0135: The grains of the stream are round

- Status: accepted. A review of the scene Living dish found the fault on 2026-12-26. The owner wants no jagged blocks in the
  picture (2026-11-17). An agent chose the form under the owner's delegation of 2026-11-12.
- Date: 2026-12-26
- Extends [ADR 0034](0034-the-picture-of-the-tubes.md), amendment of 2026-11-14 (the stream of the plasm), decision 5.

## Context

While the flow runs, the view draws grains that move with the plasm in the tubes. Their pattern was a smooth noise between points
2.2 cells apart. A zoomed picture showed it as a mosaic of squares, since all points lie on one square lattice. Every scene with
the flow had it. The broad tubes of Living dish made it plain in Glow and on Paper.

## Options

1. **Leave it**: at normal zoom it hardly shows.
2. **Smooth the direction of the stream.** Tried: the squares stay, since the lattice makes them.
3. **Round grains at shifted places.**

## Decision

Option 3. Each square of 2.2 cells holds one round grain, at a random place in the square and with a random brightness. A pixel
takes the brightest of the 9 grains near it. The size of a square, the speed, the swing and the limits stay as in ADR 0034.

## Consequences

- The picture changes in every scene with the flow. The simulation does not: no digest changes.
- A pixel on a tube hashes 9 squares in place of 4, for each of the two copies of the pattern. A frame of
  1920 × 1200 pixels takes 0.1 to 0.4 ms more on WebGPU (3 to 6 %) and up to 0.2 ms more on WebGL2 (0.4 to 3 %), for Maze and
  Living dish on an Apple graphics chip.
- A grain covers less of the tube than before: in the gel zoomed out it changes about a third as many values of the picture.
- `sim.gpu.test.ts` compares both backends with the CPU copy of the pattern, as before. The wrong rule JR56 (a
  pixel sees only the grain of its own square) fails there in both languages.
