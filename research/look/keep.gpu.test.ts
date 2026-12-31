// How much of the net of Agents only the gel and the glow keep (README.md): pictures of the full view and of a crop, and
// the share of the lines that show and of the gaps that stay open (measure.ts keptOf()), to out/<tag>.jsonl.
// Variables: VITE_LOOK_SCENES, VITE_LOOK_STEP, VITE_LOOK_LOOKS (looks by name, a JSON object of patches), VITE_LOOK_TAG.
import { it } from 'vitest';
import type { View } from '../../src/engine/types';
import type { Settings } from '../../src/model/params';
import { keptOf } from './measure';
import { levelsOf, list, option, picture, round, savePng, saveRows, start } from './run';
import { rivals } from './run-rivals';

const SCENES = list(
  'SCENES',
  'rivals,living-dish,three-strains,wide-weave,two-strains,closed-rim,siege,cyclones,network,three-networks,crown,tokyo',
);
const STEP = Number(option('STEP', '1500'));
const LOOKS = JSON.parse(option('LOOKS', '{"now":{}}')) as Record<string, Partial<Settings>>;
const TAG = option('TAG', 'keep');
const SIDE = 1200;
const KIND = option('KIND', 'webgpu');

it('draws what the looks keep', async () => {
  const rows: object[] = [];
  for (const id of SCENES) {
    const run = id === 'rivals' ? await start('closed-rim', SIDE, KIND, rivals()) : await start(id, SIDE, KIND);
    await run.to(STEP);
    const levels = await levelsOf(run);
    const { sim, settings } = run.engine;
    rows.push({
      scene: id,
      grid: [sim.width, sim.height],
      agents: sim.agents,
      black: round(levels.black, 5),
      gain: levels.gain,
      collisions: settings.collisions,
      style: settings.style,
    });
    const full = { ...run.engine.view };
    const views: [string, View][] = [
      ['full', full],
      ['crop', { center: full.center, scale: full.scale / 4 }],
    ];
    for (const [name, view] of views) {
      await savePng(`${TAG}-${id}-agents-${name}`, await picture(run, { style: 'agents' }, view, SIDE));
      for (const style of ['gel', 'glow'] as const)
        for (const [look, patch] of Object.entries(LOOKS))
          await savePng(
            `${TAG}-${id}-${style}-${look}-${name}`,
            await picture(run, { style, ...patch }, view, SIDE, levels),
          );
    }
    // The numbers, at one pixel per cell. "levels" is the picture of before ADR 0145.
    const near: View = { center: full.center, scale: 1 };
    const agents = await picture(run, { style: 'agents' }, near, 600);
    for (const style of ['gel', 'glow'] as const)
      for (const [look, patch] of Object.entries({ levels: { collisions: true }, ...LOOKS })) {
        const { lines, open } = keptOf(agents, await picture(run, { style, ...patch }, near, 600, levels));
        rows.push({ scene: id, step: STEP, style, look, lines: round(lines, 3), open: round(open, 3) });
      }
    run.destroy();
  }
  await saveRows(TAG, rows);
}, 3_600_000);
