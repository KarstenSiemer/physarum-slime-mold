# 0150: WebGL2 writes the flux every second iteration

- Status: accepted. On 2026-12-30 the owner put the speed of the app before the other open points. The form of the change is a
  choice of an agent under the owner's delegation of 2026-11-12.
- Date: 2027-01-01
- Extends [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (the solver of the joined rules).
- Extended by [ADR 0151](0151-twelve-iterations-with-another-inertia.md) (2027-01-01): 12 iterations with another inertia.

## Context

A step of Living dish takes about 22 ms on WebGL2 (M3 Pro, step 6,000), and 60 steps per second need 16.7. `TODO.md` proposed
to stop the iterations in blocks whose pressure no longer changes. Four studies and two checks of them measured where the
time goes.

- **The 16 iterations take two thirds of a step.** The arithmetic is cheap. An iteration writes 64 B per cell, and 48 of them are
  flux. Without any flux in or out the solver takes 6.9 ms in place of 17.2.
- **Almost no block is calm.** In the middle between two changes of the roles, 81 % of the blocks (step 6,000) and 94 %
  (step 18,000) still change their flux by more than 0.1 % of its largest value after 16 iterations.
- **Scattered blocks at rest save nothing on WebGL2**: 24.6 ms with every second block, 23.6 with all. Only large areas at rest would
  help, and there are none: 19 of 615 squares of 32 × 32 cells. We assume that the chip loads and stores whole tiles.

## Options

| Option                                                          | Result                                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Calm blocks rest                                                | No gain, as above                                                               |
| Two iterations in one draw                                      | Same bits, but slower: the solver takes 21 ms, not 15.7                         |
| Store the flux by edge only                                     | Same bits, 0.5 ms less                                                          |
| **Write the flux every second iteration, and store it by edge** | Chosen. Same bits, about 2.5 ms less                                            |
| Clear the targets first, points for squares, bands of rows      | Slower, or no gain                                                              |
| 8 iterations, with today's inertia                              | Fast, but the error of the flux at the walls grows from 10 to 16 % (step 6,000) |
| 8 iterations, with another inertia                              | Fast, but 27 % more living tube cells in the dish (3 seeds)                     |

## Decision

1. Two draws make a pair. The first (PASS 10 of `flow.frag`) writes only the pressure. The second (PASS 11) works out the flux of the
   first again, rounds it as the store does (`storedF()`), does the second iteration, and writes pressure and flux.
2. A texel of the flux holds the three words of one edge. The fourth edge lies in the last lane of the three layers. So most edges
   need one read in place of three.
3. The pressure between the two draws goes into the flow memory of the step before. After the update nothing reads that copy, and the next
   update writes all of it. So the change needs no new memory.
4. WebGPU and the CPU copy do not change. WebGPU already does two iterations in one pass.

## Consequences

- **Time of a step** of Living dish from step 6,000 on, both forms in turns on one net, medians of 9 rounds: 23.5 to 21.0 ms and 23.1 to 20.8.
  Two earlier runs of the prototype gave 21.6 to 19.1 and 22.4 to 19.8. The level depends on the load of the computer.
- **The target of 16.7 ms is still open.** 12 iterations with another inertia reach 16.2 to 16.5 ms in the prototype, but they change the
  results. They get an ADR of their own.
- **Every bit stays.** The digests of agents, trail, scent, flow memory and pressure on WebGL2 are those of `main` (12201be8): the 25 scenes on Slime mold
  after 3,000 steps, and the 52 other scenes and versions after 500. The tests still hold WebGL2 to the bits of WebGPU.
- New wrong rules: TP1 to TP6. SN1, SN9, SN10 and SN23 have the new texts.
- Measured on one graphics chip. A card that computes slowly and writes fast may gain less.
