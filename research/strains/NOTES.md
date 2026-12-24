# The search for good strains: the tool

Made on 2026-12-23. It runs many sets of strains in the real engine, drops the broken ones by numbers, keeps the rest
varied, and puts small pictures on sheets. The eye makes the choice: no number here says that a picture is beautiful.

## Run it

`G` stands for `node --import ./research/flow/register.mjs research/strains`. Use an output folder outside the
repository.

```sh
O=/path/to/output/round1
G/gen.ts random $O.json --mode shared --count 300 --seed 1 --prefix r1   # 1. a list of jobs
research/strains/run.sh $O.json $O                                       # 2. the GPU run
G/judge.ts $O/results.jsonl | head -40                                   # 3. a table, best first
G/gen.ts pick $O-won.json --from $O/results.jsonl --count 24             # 4. one winner per region
G/sheet.ts $O/results.jsonl $O-won.png --list $O-won.json                # 5. a contact sheet
G/gen.ts next $O-2.json --from $O/results.jsonl --count 300 --prefix r2  # 6. the next round
```

- **First of all** run `scenes.json` (11 jobs, about 40 s): six scenes, four broken sets and two strains of Closed rim.
  `judge.ts <results> --gate` must keep the `good-` jobs and drop the `bad-` jobs. Else it ends with an error.
- A run that stops goes on where it was: jobs with a row in `results.jsonl` do not run again. So a changed job needs a
  new name.
- Variables of `run.sh`: `STRAINS_MINUTES` (no new job after so many minutes), `STRAINS_SIDE` (side of a picture, 384),
  `STRAINS_PICS=0` (numbers only), `STRAINS_KEEP=1` (keeps the trails, about 3.5 MB per strain and job, for
  `remeasure.ts`: it tries a changed `measure.ts` without the GPU).
- `check.ts` tests the measures on made pictures with known answers, without the GPU.

## A job

```json
{
  "name": "rim-and-net",
  "mode": "shared",
  "lattice": [768, 768],
  "density": 2.4,
  "global": { "layout": "center", "diffusion": 1 },
  "strains": [
    { "sensorAngle": 37, "rotationAngle": 35 },
    { "sensorOffset": 14, "share": 0.5 }
  ],
  "weights": [
    [1, -1],
    [0.5, 1]
  ],
  "seed": 1,
  "steps": 1500
}
```

- `mode`: `one` (One agent per cell) or `shared`. Both use the extended model.
- `name`: letters, digits and `. + - _`. It is the name of the picture files.
- `density` is for all strains together, as in the app. Default 0.15 (`one`) and 1.2 (`shared`).
- A strain has the keys of `strainSpec` and `color`; a missing key has the value of `defaultStrain()`. An unknown key
  is an error. Every value snaps to a step of its slider.
- `weights`: row i holds how strain i weighs each trail. Default: 1 on its own, −1 on the others.
- `global`: any other setting. The defaults draw the detail: gel, Balance strains 1, Light and shade 1; for `shared`
  also Clear thin gel 1, Fine traces 1, Bloom 0.3 and the order Move first. For `one` the order is Sense first. The
  order changes the result, so a preset must keep it in mind.
- `scene`: start from a scene of the app. Missing keys then come from its strain A, as a copy of it does.
- `steps`: the late step (the early one is at 20 %, the middle one at 50 %), or a list of steps.

## The output

`pics/<name>-gel-1.webp`, `-gel-2`, `-gel-3` (early, middle, late), `-agents-1` to `-3` (shared cells only), `-crop` (the
middle at one pixel per cell). Then one line per job in `results.jsonl`: the job, the numbers, the times, or `error`.

`sheet.ts` options: `--show late|early|middle|agents|crop|all`, `--cols 6`, `--names a,b`, `--list file.json`, `--sort`,
`--keep`, `--drop` (the dropped ones with the reason). A sheet is 1,600 pixels wide and holds at most 48 pictures.

## The numbers

Per state, for each strain and for all together (`measure.ts`): ground, reach, contrast, distance between structures,
thickness and its spread, holes and pieces per 100 × 100 cells, and lines (1) against dots (0). Per strain also the
living agents, the trail and `clump` (0: the agents lie as by chance). Movement: the likeness of the late state with
the ones 1, 2 and 32 steps later, and with the middle one. Per pair: `touch`, `mix` (within 32 cells), `blend` (cells
where the two colours mix to a dull one), and `aToB` (of the new land of a, how much b held, against chance: above 1 it
hunts, below 1 it keeps away).

**Dropped** (`judge()`): a strain is gone (no agents or no trail) or drowned (under 3 % of the coloured cells), the
strains cover each other (blend above 0.6), collapsed (a few lines or fewer than 22 forms), even (contrast under 0.12),
noise, flicker, frozen.

**Score** 0 to 1: structure, ground, detail, movement, number of forms, a fair share for each strain, clear colours.
Many good jobs reach 1.00, so it orders only roughly. ADR 0110 found the same for its own score.

**Region**: strains, distance, ground, lines, thickness, and for more strains mix and touch, each cut into two or three
parts. `pick` takes the best of each region, then those that lie far apart.

## The generator

`random` draws from `RANGES` in `gen.ts` (or `--ranges file.json` in the same form). `mutate` moves about half of the
settings of a set. `cross` mixes two sets. `join` puts single strains into one job: each strain keeps the number of
agents that it had alone, and the relation is drawn (rivals, enemies, shy, ignore, friends, chase, guest). `next` makes
half mutations, a quarter crosses and a quarter new draws, from the winners. The job's `note` names the parents.

`join` gives every strain the trail level of the first one, when `--from` is a `results.jsonl` with their single runs.
A value outside a range (the candidates have some) stays there and does not jump to the end of the range.

The ranges were set by hand from what the sliders do. No numbers of 36 Points or of Bleuje's programs are in them.

## The runs behind the presets

`jobs/` holds the lists that ran, with the trail levels as measured. `candidates.ts` holds the 32 candidates as tables, and
makes the first lists again. With `--levels <results.jsonl>` it corrects the levels. The results and the pictures are not
in the repository: the lists make them again.

| List         | Jobs | What                                                                       |
| ------------ | ---- | -------------------------------------------------------------------------- |
| `rim-today`  | 19   | D0 to D6: why a second strain fails in Closed rim; the trail level         |
| `shared`     | 47   | S1 to S16 alone, 2 seeds, and S9, S11 to S14 with a limit or as before     |
| `one`        | 38   | J1 to J16 alone, 2 seeds, and two and one strains of Transport network     |
| `pairs-rim`  | 60   | Closed rim as strain A with S2 to S16 as strain B, four relations each     |
| `pairs-more` | 16   | eight pairs without Closed rim, 2 seeds                                    |
| `seeds`      | 32   | seven of the pairs with Closed rim again: more seeds, and the scene's grid |

`add.ts` makes the runs that add a preset the way the app does it, with the functions of the app:

```sh
A="node --import ./research/flow/register.mjs research/strains/add.ts"
$A $O/rim.json closed-rim --presets coral,soft-net                      # the relations that the app takes
$A $O/net.json network --presets islands --relations rivals,lodger,host # others
research/strains/run.sh $O/rim.json $O/rim
```

## Measured

M3 Pro, WebGPU, 768 × 768 cells, 1,500 steps with all pictures, while another campaign used the GPU:

| Run                    | Jobs | Time per job | Jobs per hour |
| ---------------------- | ---- | ------------ | ------------- |
| Scenes and broken sets | 11   | 2.8 s        | 1,260         |
| Generated sets         | 15   | 4.1 s        | 880           |

About 0.3 MB of pictures per job, so 1,000 jobs need about 300 MB.

## Limits

- The limits of `judge()` were set on 32 runs. Look at a `--drop` sheet of the first round before you trust them.
- The first smoke run used an earlier form of the measures. Siege, Two-strain weave and 4 generated sets ran again or
  were measured again with the present form; the other scenes and the broken sets did not. That is why `scenes.json`
  comes first.
- The judge kept one ugly cloud (`random3-001`) of the 15 sets of the second smoke run: a blurred blob in the middle. It has
  contrast and holes. The eye must drop such ones.
- The judge sees the late state only. Two strains of Closed rim look good at step 300 and are dull threads at 1,500:
  `--show all` shows that.
- 768 cells are half of the grid of Closed rim. The colony reaches the edge at about step 1,500, so run a winner again on
  the grid of its scene, with more seeds.
