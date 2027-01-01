# One model for every scene: the runs and their measures

2026-12-27. The question: does the joined model (Slime mold in the panel, [ADR 0133](../../docs/adr/0133-the-joined-rules-and-living-dish.md))
show in every scene what the real slime mold does, with one set of values? These scripts run any scene of the app with that
model and measure the result. They change nothing in `src/`.

## The scripts

| File                      | What it answers                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `joined.ts`               | Which settings does a scene get with the joined model, and on which grid? The top names what comes from where |
| `layouts.ts`, `fields.ts` | The experiments that are no scene of the app: controls, a lit field, two drops that meet                      |
| `run.sh`                  | Runs one job through the lock of the graphics card (`job.ts` reads the words, `run.gpu.test.ts` runs it)      |
| `measure.ts`              | Does one net join all foods, how long is it, does it have loops? In a maze: are the dead ends empty?          |
| `fields-measure.ts`       | Light, electrodes, Voronoi, Crown and two strains: what does each show?                                       |
| `window.ts`               | Does a net without food get coarser, in the window of Baumgarten 2015?                                        |
| `net.ts`, `maze.ts`       | The graph of the thick tubes, and the ways of a maze. `net.test.ts` checks the graph on drawn pictures        |
| `dump.ts`                 | Reads the dumps of a run                                                                                      |
| `life.sh`                 | Do the versions live that the app makes for a model (ADR 0144)? `life.md` has the result                      |

## How to run

WebGPU is needed. Give each study its own folder `OUT`; without it the scripts use `research/one-model/out/base`. Git ignores
`out/`.

```bash
export OUT=research/one-model/out/maze
bash research/one-model/run.sh maze joined 101-105 14400 dumps=7200,14400
node --import ./research/flow/register.mjs research/one-model/measure.ts maze-joined
```

The words are: the scene, `today` (the model of the scene) or `joined`, the seeds, the last step, and then `name=value`. `every`, `dumps`,
`pics`, `touch`, `end`, `tag`, `kind=webgl2`, `drops` and `tools` steer the run. Each other name is a setting, for a test of the model
itself. A verdict on a scene uses no setting.

The two runs of ADR 0143 with tools, two foods close together and a wall across the tube:

```bash
bash research/one-model/run.sh living-dish joined 101-102 27000 every=500 tag=away 'tools=[{"step":6000,"kind":"erase","at":[0,0],"r":0.5},{"step":9000,"kind":"food","at":[-0.05,0.02],"r":0.012},{"step":9000,"kind":"food","at":[0.16,0.14],"r":0.012}]'
bash research/one-model/run.sh shortest-path joined 101-104 50000 every=500 tag=wall 'tools=[{"step":40000,"kind":"wall","at":[0,-0.15],"to":[0,0.15],"r":0.01}]'
```

A run writes `runs/<name>.jsonl` (counts), `dumps/<name>-<step>.gz` (trail, tubes, memory and agents) and `pics/<name>-<step>.jpg`.
`measure.ts` adds `measures.jsonl` and pictures of what it counted, `fields-measure.ts` adds `fields.jsonl` and `window.ts` adds
`window.jsonl`.

`measure.ts` gives up to three readings of a dump. `body`, the tube body of the engine, decides.
