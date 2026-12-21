# 0108: Rules by the trail give a closed rim

- Status: accepted. The owner approved the rules as settings and the scene on 2026-12-21, and said to keep researching
  until the look of the video is reached. An agent chose the form and the values under the owner's delegation of
  2026-11-12.
- Date: 2026-12-21
- The study: [how-the-closed-rim-forms.md](../../research/front/how-the-closed-rim-forms.md) and
  [margin-rules-numbers.md](../../research/front/margin-rules-numbers.md).
- This record holds the study and the choice of the form. The next pull request brings the rules into the app, with an
  ADR of its own (0109). The scene comes after it.

## Context

The owner showed a video of a simulation and wants this look: a net of thick tubes with large holes, and filled fans
at the ends of the tubes that join to a closed, lobed rim. The video is not in the repository and its source is
unknown. It shows a program, not the organism.

The rules of the growth front do not give this look. In Crown of veins 40 changes left a sheet of 8.5 to 19 cells
behind the rim and gave no fine veins (three changes that break the colony or fill the box are left out).

Parts of the form are known from others:

- **Settings of an agent depend on the trail**: "36 Points" by Sage Jenson (<https://www.sagejenson.com/36points>), and
  the notes of Etienne Jacob, known as Bleuje (<https://bleuje.com/physarum-explanation/> and
  <https://github.com/Bleuje/interactive-physarum>).
- **The agent reads the trail at a point ahead of it, along its heading**: the same notes describe such a point.
- **A cell gets a deposit by the root of the number of its agents, with a largest number**: the same notes describe
  this too.

Uneven steps are not in the notes. Both sources are under CC BY-NC-SA 3.0. This project takes the ideas only. No code
and no numbers come from there.

## Options

1. **The sharp full sheet behind the rim** (more levers of the growth front). It keeps the flow and one agent per
   cell. 40 changes did not give the look.
2. **Fixed settings and a cap of the trail**, agents share cells. The cheapest form. It gives a net or a cloud and no
   fans. The best total of the score is 2.89 (0 is the picture of the video).
3. **Sensors and steps that grow with the trail**, with all that the searches had: a cap, angles by the trail, a free
   power for each share. Six starts ran with 2 seeds each (steps 300 and 500). The best total is 1.26. The two starts of
   the list ab have 1.31 and 1.41. About ten settings per strain.
4. **The same with only the parts that the picture needs.** Six settings per strain. Total 1.29 with 3 seeds
   (steps 400 to 1,000). The steps are not those of option 3, so the totals do not rank the two options.

## Decision

Option 4. T is the trail of the own strain, and dir(h) the direction of the heading h:

    k(h)     = min(T(p + lookAhead · dir(h)) / thickTrail, 1)
    sensors  = sensorOffset + sensorAdd · k(heading before the turn)³
    step     = (stepSize + stepAdd · k(heading after the turn)) · (1 + stepNoise · (2 · rand − 1)), at most 8 cells
    deposit  = depT · √min(n, crowdLimit) for a cell with n agents of the strain, or depT · n when crowdLimit is 0

The rules run in the extended model only, where agents share cells. They are off by default.

What the runs say for each part. The list ab leaves out or changes a rule, from two starts, with 2 seeds each. In two
cases it changes two rules at once, and the text says so. The look ahead was left out alone in the app, with 3 seeds:

- **The look ahead** stays. Without it the total goes from 1.43 to 2.04 (steps 400 and 700), and the seeds of one case
  lie 0.10 to 0.22 apart. By eye the heads, the points in the holes and the sharp edge go. The thick tubes stay in the
  middle of a wide pale net, and the colony is lopsided and covers about twice the ground at step 1,000.
- **The root of the deposit** stays. In the start without a cap the total goes from 1.41 to 1.64 without it. In the
  other start it goes from 1.31 to 1.80, but that run lost its cap of 60 too, so this is not the root alone. Most of
  it is the group of the net: a few bright tubes take all the trail.
- **Uneven steps** stay. Without them all four colonies are diamonds, by eye. The total moves little (1.31 to 1.36, and
  1.41 to 1.61).
- **The cap of the trail** goes. In one start it never acts beside the root. In the other it makes the total worse (1.41
  to 1.80).
- **The angles by the trail** go. Without them the total is 0.09 and 0.07 worse. That is within the noise, and it saves
  two settings. The fans lose a little: their group is worse in both starts.
- **The powers** are constants: the cube for the sensors and the plain share for the step. The plain share for the
  step gives 1.32 against 1.31 in one start, so it is equal there. The other start had it already. No run changes the
  cube alone: 2 for both powers gives 1.43 and 1.89. So the cube rests on the means of the random search rc: 1.67 with
  power 3 (14 runs), 1.73 with 2.5 (26 runs) and 1.95 with 2 (19 runs).

The first values for the scene come from form A of the list fi. Runs in the app on the same day found better ones, with
more agents and a Rotation angle just below the Sensor angle. The ADR of the scene records them. A and B have the same score (1.29 and 1.31, 3 seeds each). A
is rounder in all three seeds and has the better net (0.96 against 1.12). B has the better fans (1.05 against 1.39) and
larger holes. The forms C and D have totals of 1.54 and 1.50 and lean to a diamond.

| Setting               | A   | Setting         | A    | Setting        | A             |
| --------------------- | --- | --------------- | ---- | -------------- | ------------- |
| Sensor distance       | 1.5 | Step size       | 0.45 | Crowd limit    | 16            |
| Extra sensor distance | 30  | Extra step      | 4.55 | Sensor angle   | 45            |
| Thick trail           | 40  | Uneven steps    | 0.5  | Rotation angle | 45            |
| Look ahead            | 4   | Random turn     | 0.05 | Decay          | 0.4           |
| Diffusion             | 1   | Agents per cell | 0.6  | Grid           | 1,536 × 1,536 |

The deposit is 5, the order is move first, and the grid has no edges.

## Consequences

- The app can show a look that Jones' rules with fixed settings do not give. It is a look, not a claim about
  _Physarum_: `docs/model.md` and the help texts must say so.
- **The score did not choose alone.** It throws out bad runs, but it does not order the good ones: among the 9 best
  of 19 graded dumps it does not agree with grades by eye (rank correlation −0.04). The owner chooses by the picture.
- **Both backends give the same run.** The trail map of form A in the app is equal byte for byte on WebGPU and WebGL2:
  6 seeds at step 1,000 and 4 seeds at step 1,500 (M3 Pro).
- **The four styles of the app show the look**: the fine veins and the heads at step 1,000.
- **The rim is most closed at steps 400 to 1,000, and it opens after that.** At 2,500 and 4,000 a fringe of thin twigs
  with gaps stands in place of the filled heads (one run, seed 1). The colony is still round at step 4,000 and does not
  touch the edges of the grid. It comes to them near step 8,000, its thick tubes get thinner, and at step 16,000 an
  even net of polygons fills the grid. From step 4,000 on, the holes look grey. That is the
  slime that the colony leaves (Slime life time, ADR 0055), not dust: without it in the picture the holes are dark.
- The scene has 1,415,578 agents. A step takes 2.36 ms on WebGPU and 5.85 ms on WebGL2 (M3 Pro, measured in the next
  pull request).
- Watch: a longer look ahead slows the colony. At 12 cells no colony left its disc in 400 steps (18 of 18 runs).
- Open: the look of the video is not reached. The branches are still coarser and softer, the rim does not last, and the
  owner has not yet seen the scene in the app. The points are in `TODO.md`.
