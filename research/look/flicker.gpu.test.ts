// The flicker of the gel and the glow while the scene runs, with the looks of the scene and with those of before ADR
// 0113 (measure.ts flicker()). The frames run and measure the levels as those of the app do. It writes out/flicker.jsonl.
// Variables: VITE_LOOK_RUNS (a list of scene:steps per frame), VITE_LOOK_TAG (the name of the file).
import { it } from 'vitest';
import type { View } from '../../src/engine/types';
import type { Settings } from '../../src/model/params';
import { flicker } from './measure';
import { BEFORE, BLOOM_BEFORE, levelsOf, list, option, picture, PLAIN, round, saveRows, start } from './run';

const RUNS = list('RUNS', 'closed-rim:1,closed-rim:4,siege:16,dot-grid:2,dunes:2');
const WARM = 60;
const FRAMES = 24;
const CROP = 500;

it('measures the flicker of the looks', async () => {
  const rows: object[] = [];
  for (const text of RUNS) {
    const [id = '', per = '1'] = text.split(':');
    const run = await start(id, 800);
    const { sim, settings } = run.engine;
    await run.to(1500 - WARM * Number(per));
    await levelsOf(run);
    const view: View = { center: [sim.width * 0.6, sim.height * 0.6], scale: 1 };
    const before: Partial<Settings> = { ...BEFORE, bloom: BLOOM_BEFORE[id] ?? settings.bloom };
    const looks: { style: Settings['style']; look: string; patch: Partial<Settings> }[] = [
      // For comparison: Agents only, which no look changes.
      { style: 'agents', look: 'scene', patch: { style: 'agents' } },
      ...(['gel', 'glow'] as const).flatMap((style) => [
        { style, look: 'before', patch: { ...before, style } },
        { style, look: 'plain', patch: { ...PLAIN, style } },
        { style, look: 'scene', patch: { style } },
        // The levels of before the whole net (ADR 0145).
        { style, look: 'levels', patch: { style, collisions: true } },
      ]),
    ];
    const shots = looks.map(() => [] as Uint8ClampedArray[]);
    for (let f = 0; f < WARM + FRAMES; f++) {
      sim.run(Number(per));
      // A frame of the app: it measures the levels, with those of each strain.
      run.backend.draw(sim, { ...settings, style: 'gel' }, run.engine.view, true);
      await sim.finish();
      if (f < WARM) continue;
      for (const [k, { patch }] of looks.entries())
        shots[k]?.push((await picture(run, patch, view, CROP, run.backend.levels())).data);
    }
    for (const [k, { style, look }] of looks.entries()) {
      const { jitter, change } = flicker(shots[k] ?? []);
      rows.push({ scene: id, per: Number(per), style, look, jitter: round(jitter, 2), change: round(change, 2) });
    }
    run.destroy();
  }
  await saveRows(option('TAG', 'flicker'), rows);
}, 3_600_000);
