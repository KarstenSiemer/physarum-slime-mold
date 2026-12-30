// How much of the detail of Agents only the gel and the glow keep, with the looks of a scene and with those of before
// ADR 0113 (README.md). It writes the numbers to out/detail.jsonl, and the pictures of the full view and of a crop at
// one pixel per cell to out/<scene>-<step>-<picture>-<full or crop>.png.
// Variables: VITE_LOOK_SCENES, VITE_LOOK_STEPS (lists), VITE_LOOK_LOOKS (more looks, a JSON object of patches by name).
import { it } from 'vitest';
import type { View } from '../../src/engine/types';
import type { Settings } from '../../src/model/params';
import { detailOf } from './measure';
import { BEFORE, BLOOM_BEFORE, levelsOf, list, option, picture, PLAIN, round, savePng, saveRows, start } from './run';

const SCENES = list('SCENES', 'closed-rim,siege,dot-grid,dunes');
const STEPS = list('STEPS', '1000,1500').map(Number);
const MORE = JSON.parse(option('LOOKS', '{}')) as Record<string, Partial<Settings>>;
const SIDE = 1200;
const CROP = 600;
/** The centre of the crop, in cells, where a scene has one of its own: the crown of Closed rim, the rim of Siege. */
const CENTER: Record<string, [number, number]> = { 'closed-rim': [768, 480], siege: [1024, 700] };

it('measures the detail that the looks keep', async () => {
  const rows: object[] = [];
  for (const id of SCENES) {
    const run = await start(id, SIDE);
    for (const step of STEPS) {
      await run.to(step);
      const levels = await levelsOf(run);
      rows.push({ scene: id, step, black: round(levels.black), whites: levels.whites?.map((w) => round(w)) });
      const views: [string, View, number][] = [
        ['full', { ...run.engine.view }, SIDE],
        ['crop', { center: CENTER[id] ?? [500, 500], scale: 1 }, CROP],
      ];
      const before: Partial<Settings> = { ...BEFORE, bloom: BLOOM_BEFORE[id] ?? run.engine.settings.bloom };
      for (const [name, view, side] of views) {
        const agents = await picture(run, { style: 'agents' }, view, side);
        await savePng(`${id}-${String(step)}-agents-${name}`, agents);
        for (const style of ['gel', 'glow'] as const) {
          const old = await picture(run, { ...before, style }, view, side, levels);
          for (const [look, patch] of Object.entries({ before, plain: PLAIN, scene: {}, ...MORE })) {
            const img = await picture(run, { ...patch, style }, view, side, levels);
            await savePng(`${id}-${String(step)}-${style}-${look}-${name}`, img);
            if (name !== 'crop') continue;
            const d = detailOf(agents, old, img);
            rows.push({
              scene: id,
              step,
              style,
              look,
              dark: round(d.dark),
              ground: round(d.ground, 1),
              fine: round(d.fine),
              tone: round(d.tone),
            });
          }
        }
      }
    }
    run.destroy();
  }
  await saveRows('detail', rows);
}, 3_600_000);
