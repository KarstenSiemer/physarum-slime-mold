# 0148: The app opens with Living dish, and a lattice stands beside the panel

- Status: accepted. The owner asked on 2026-12-30 for the joined model as the default wherever it works. The start scene
  and the place beside the panel are choices of an agent under the owner's delegation of 2026-11-12.
- Date: 2027-01-01
- Extends [ADR 0147](0147-slime-mold-in-most-scenes.md) (the scenes that run on Slime mold). Changes the start scene of
  [ADR 0064](0064-the-scenes-run-the-rules-of-the-organism.md) and
  [ADR 0106](0106-the-start-scene-on-1024-cells.md). Extends
  [ADR 0026](0026-scenes-of-jones-on-their-lattices.md) and
  [ADR 0121](0121-a-slime-gate-that-computes-by-growing.md) (where the view puts a lattice).

## Context

- 23 of 53 scenes start with the model Slime mold, but the app opened with Three strains on Extended. So a new user saw
  another model first than the default one.
- Three strains can not move: on Slime mold the nets of several strains lie on each other (ADR 0147).
- The first point of the owner of 2026-12-20 was a long wait at the first start. In Three strains the first seconds show
  three small dots (`TODO.md`).
- A lattice stood in the middle of the window, so the open panel covered a part of it. Only the slime gate and the
  circuits moved aside (ADR 0121, ADR 0122). `TODO.md` held this as an open decision. Now most scenes have a lattice.

## Options

1. **Keep Three strains.** Three colours, and the only start scene with rivals.
2. **Living dish.** The default model, and the scene with the most measured experiments (ADR 0133 to ADR 0145).
3. **Maze or Tokyo.** Better known, but their result needs 16,000 steps or more.

## Decision

1. The app opens with **Living dish** (`START` in `src/model/presets.ts`). It is the first scene of the list and the
   first picture of the dialog Scenes. Three strains is the second.
2. **A lattice stands beside the open panel** on a wide screen (`covered()` in `src/App.svelte`). It gets smaller only
   where the free part is too narrow for it. A closed panel gives it the whole window. A grid shaped like the screen
   fills the screen as before. A view that the user moved stays.

## Results

The first opening in a fresh browser without a cache, on the M3 Pro, window 1440 × 900, 2 runs each (2027-01-01). Both
runs differ by 2 % or less in the steps after 40 s, and by 3 % on WebGL2.

| Scene         | Backend | Step 6 after | Steps after 2 s | after 10 s | after 40 s |
| ------------- | ------- | ------------ | --------------- | ---------- | ---------- |
| Three strains | WebGPU  | 0.40 s       | 54              | 295        | 1,204      |
| Living dish   | WebGPU  | 0.34 s       | 102             | 568        | 2,310      |
| Three strains | WebGL2  | 0.47 s       | 48              | 275        | 1,127      |
| Living dish   | WebGL2  | 0.34 s       | 102             | 568        | 1,816      |

After 2 s the colony of Living dish is about a quarter of the dish wide, and after 20 s its net fills most of the dish. In Three
strains the meshes meet after about 40 s.

## Consequences

- **Less memory.** Living dish needs 318 MiB on WebGPU, Three strains 453. A device with a memory hint of 2 GB or less
  still cannot hold it: it runs on a smaller grid of the same shape, and a notice says so.
- **Fewer cells.** The owner chose 1,024 × 1,024 cells for the start scene (ADR 0106). Living dish has 896 × 896, the grid
  on which its rules were measured. Another grid is another size of the dish.
- The old start scene keeps its settings, and a link names its scene. So no old link changes.
- The thinning takes long: tubes without flow close from about step 10,000 on, after nearly 3 minutes at 60 steps per second.
- A slow device gets no smaller grid, as before (ADR 0026).
