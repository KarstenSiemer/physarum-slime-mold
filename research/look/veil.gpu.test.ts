// Why the setting Detail from agents, which ADR 0113 dropped, drew a pale veil into the holes of a net. The setting
// mixed a mean of the agents of the last frames (a share of 0.05 of each frame) into the height of the gel. This script
// makes that mean on the CPU from the agents of each frame, and counts the cells that were bare without it and hold gel
// with it. It asks for each whether the trail lies below the black level there, and whether agents are there now. It
// writes out/veil.jsonl.
// Variables: VITE_LOOK_SCENES (a list), VITE_LOOK_STEP.
import { it } from 'vitest';
import { levelsOf, list, option, round, saveRows, start } from './run';

const SCENES = list('SCENES', 'closed-rim,two-strains');
const STEP = Number(option('STEP', '1500'));
/** Frames that the mean takes, 2 steps each, as the app runs at its usual speed. */
const FRAMES = 40;
const SHARE = 0.05;
/** The share of the mean in the height, as the scenes had it, and the height of an agent times the density. */
const DETAIL: Record<string, number> = { 'closed-rim': 0.2, 'two-strains': 0.4 };
const HEIGHT = 0.2;

it('counts the cells that the mean of the agents fills with thin gel', async () => {
  const rows: object[] = [];
  for (const id of SCENES) {
    const run = await start(id, 1200);
    const { sim, settings } = run.engine;
    await run.to(STEP - 2 * FRAMES);
    const mean = new Float32Array(sim.width * sim.height);
    let now = new Float32Array(mean.length);
    for (let f = 0; f < FRAMES; f++) {
      sim.run(2);
      await sim.finish();
      now = perCell(await sim.readCounts());
      const share = Math.max(SHARE, 1 / (f + 1));
      for (let c = 0; c < mean.length; c++) mean[c] = (mean[c] ?? 0) + ((now[c] ?? 0) - (mean[c] ?? 0)) * share;
    }
    const levels = await levelsOf(run);
    const trail = perCell(await sim.readTrail());
    const detail = DETAIL[id] ?? 0.2;
    const exposure = 2 ** settings.exposure;
    /** The agents around a cell by the filter of the height, 3 × 3 cells. */
    const around = (a: Float32Array, c: number) => {
      let sum = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++)
          sum += (((2 - Math.abs(i)) * (2 - Math.abs(j))) / 16) * (a[c + j * sim.width + i] ?? 0);
      return sum;
    };
    /** How much gel a height draws (`body` of the gel). */
    const body = (h: number) => {
      const t = Math.min(Math.max((h - 0.02) / 0.12, 0), 1);
      return t * t * (3 - 2 * t);
    };
    let [bare, veil, veilNow, below, height, past, present] = [0, 0, 0, 0, 0, 0, 0];
    for (let y = 30; y < sim.height - 30; y++)
      for (let x = 30; x < sim.width - 30; x++) {
        const c = y * sim.width + x;
        const h = ((trail[c] ?? 0) - levels.black) * levels.gain * exposure;
        if (body(h) >= 0.05) continue;
        bare++;
        const [m, n] = [around(mean, c), around(now, c)];
        const mixed = (agents: number) => h + ((agents * HEIGHT * exposure) / settings.density - h) * detail;
        if (body(mixed(n)) > 0.2) veilNow++;
        if (body(mixed(m)) <= 0.2) continue;
        veil++;
        if (h <= 0) below++;
        height += h;
        past += m;
        present += n;
      }
    rows.push({
      scene: id,
      step: sim.step,
      detail,
      black: levels.black,
      bare,
      veil,
      veilOfTheAgentsNow: veilNow,
      belowBlack: round(below / veil),
      height: round(height / veil, 4),
      agentsInTheMean: round(past / veil),
      agentsNow: round(present / veil),
    });
    run.destroy();
  }
  await saveRows('veil', rows);
}, 3_600_000);

/** The sum of the 4 strains of each cell. */
function perCell(lanes: Float32Array) {
  const out = new Float32Array(lanes.length / 4);
  for (let i = 0; i < lanes.length; i++) out[i >> 2] = (out[i >> 2] ?? 0) + (lanes[i] ?? 0);
  return out;
}
