# 0109: Rules of agents that share cells

- Status: accepted. The owner decided on 2026-12-21, in German, to build in the new rule and the scene. An agent chose
  the exact form under the owner's delegation of 2026-11-12.
- Date: 2026-12-21
- Extends [ADR 0022](0022-jones-and-extended-model.md): the extended model gets six settings per strain.
- Extended by ADR 0110 (2026-12-21): the scene Closed rim runs the rules.
- Extended by [ADR 0115](0115-both-worlds-stay.md) (2026-12-22): why the rules fail with One agent per cell, and why no
  limit per cell joins the two.
- Extended by [ADR 0133](0133-the-joined-rules-and-living-dish.md) (2026-12-26): growth, and a way back for starved
  plasm, where agents share cells.
- Extended by [ADR 0143](0143-tubes-with-walls-and-the-smell-of-new-food.md) (2026-12-31): in the joined model an old wall shortens the look.
- The study behind the form, with its runs and numbers, is
  [ADR 0108](0108-rules-by-the-trail-for-a-closed-rim.md). The scene is a later change.

## Context

The owner wants the look of a video of a simulation: a net of thick tubes with large holes, and filled fans that join
to a closed rim. The rules of the app with fixed settings do not give it (ADR 0108). In the study it came from agents
that share cells, creep and look near on thin trail, run and look far on thick trail, and leave little more trail in a
crowd than a few agents do.

Three of the ideas are known from others, and this project takes the ideas only. No code and no numbers come from there:

- **Settings of an agent depend on the trail**: "36 Points" by Sage Jenson (<https://www.sagejenson.com/36points>), and
  the notes of Etienne Jacob (Bleuje, <https://bleuje.com/physarum-explanation/> and
  <https://github.com/Bleuje/interactive-physarum>).
- **The agent reads that trail at a point ahead of it** (Look ahead): the same notes describe an offset along the
  heading, among the parameters of "36 Points".
- **A crowd leaves the root of its deposits, up to a largest number of agents** (Crowd limit): the same notes describe
  this deposit as an idea of their author.

Both sources are CC BY-NC-SA 3.0. The notes have no uneven steps (read on 2026-12-21).

## Decision

T is the trail of the agent's own strain, and dir(h) the direction of a heading h:

    k(h)    = min(T(p + lookAhead · dir(h)) / thickTrail, 1)
    sensors = sensorOffset + sensorAdd · k(heading before the turn)³
    step    = min((stepSize + stepAdd · k(heading after the turn)) · (1 + stepNoise · (2 · rand − 1)), 8)
    deposit = depT · √min(n, crowdLimit) for the n agents of the strain that moved into a cell; depT · n at 0

[model.md](../model.md), sections 6.12 and 7.8, states the rules in force. Each point has its reason:

1. **Off by default, per strain.** The settings are Extra sensor distance, Extra step, Thick trail, Look ahead, Uneven
   steps and Crowd limit. Sensor distance, step and deposit belong to a strain, so their rules do too. "Extra" and not
   "value on thick trail": 0 is then off, and a slider leaves 0 without a jump.
2. **Only in the extended model, and only without One agent per cell** (`sharesCells()`). With that rule a cell holds
   at most one agent, so the limit of a crowd does nothing. Thick trail would need the same k in the claim passes and
   in the rules of the growth front, and no run tested it there. The settings keep their values while the gate is shut.
   Only a browser that cannot run One agent per cell drops them with the rule (`withoutRule()`): otherwise they would
   act there alone, in a link whose sender never ran them.
3. **The cube and the plain share are constants.** The study found no need for two more settings.
4. **The look ahead does not look for walls.** It changes only the speed and the reach of an agent. Walls still stop
   the move and block the sensors. A walk to the point would cost time and would change little.
5. **k reads the trail without the trail saturation.** K acts on the sensors only (ADR 0022), and k has a limit of its
   own.
6. **The sums keep the limits of the settings**: a sensor at most 64 cells away and a step of at most 8 cells. The
   walks to a wall reach that far (ADR 0020). `thickAdds()` cuts the extras for the passes and leaves the settings as
   they are, so a move of Sensor distance up and back loses nothing. The step has its limit after the random draw.
7. **Lines cut from the source, not constants** (`//#if THICK`, `//#if CROWD`, `shaders/variant.ts`). Code that never
   runs can change the rounding of a pass (ADR 0020). So a run without the rules compiles from the lines of before.
8. **No cap of the trail and no angles by the trail.** The study shows that the picture does not need them (ADR 0108).
9. **A link holds the settings only when they are on.** So the links of all other settings stay as they are, and an old
   link opens without the rules.

## Consequences

- The app can show a look that Jones' rules with fixed settings do not give. It is a look, not a claim about
  _Physarum_ ([fidelity.md](../fidelity.md)).
- `Params` has six more lanes (544 bytes) for every pass.
- `thick.gpu.test.ts` holds both backends to a CPU copy (`thick-reference.ts`). 80 wrong rules (TH, CR and SH in
  `mutate.ts`) each fail at least one test. The cosine of SwiftShader, the GPU of CI, is up to 0.00019 off, so the
  tests allow 0.00025 cells for each cell of a step.
- **Every scene keeps its bytes.** The digests of 44 scenes and the default settings after 500 steps, on both backends,
  are equal to those of `main` at `faf6a34`: 90 of 90 runs (M3 Pro).
- **The scenes of today take the same time per step.** Two runs each of this change and of `main`, in turns, on WebGPU
  and WebGL2: Three strains 3.01 to 3.04 ms and 10.05 to 10.16 ms, Cyclones 2.76 to 2.78 ms and 9.57 to 9.62 ms.
- With all six rules on, 1,415,578 agents on 1,536 × 1,536 cells take 2.36 ms per step on WebGPU and 5.85 ms on WebGL2.
  With the same settings and the rules off they take 2.08 and 5.40 ms (steps 300 to 850, seed 1, two runs each).
  Part 37 of `research/flow/README.md` has the settings and the commands.
- Thick trail is in units of trail. A change of Deposit, Decay or the order of a step moves the point where a tube
  counts as thick.
- A step can be shorter than a cell. The agent then stays in its cell and still leaves its deposit.
- **The look ahead is needed.** Without it the heads and the sharp edge of the rim go, in 3 of 3 seeds of this app (ADR
  0108).
- **Both backends give the same run of form A.** The trail map is equal byte for byte for 6 seeds at step 1,000 and 4
  seeds at step 1,500 (M3 Pro).
