// Both backends with the rule `near` against its CPU copy (reference.ts), agent by agent, in one step: a cut and a
// painted wall, agents that share cells and one agent per cell, over the edges of a torus and in a box, two strains.
//   npx vitest run --config research/cut/vitest.config.ts research/cut/reference.gpu.test.ts
import { afterAll, expect, it } from 'vitest';
import { commands } from 'vitest/browser';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { AgentToolKind } from '../../src/engine/pack';
import type { Simulation } from '../../src/engine/sim';
import { plasmLevels } from '../../src/engine/slime';
import type { Backend } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { defaultSettings, defaultStrain, type Settings } from '../../src/model/params';
import { bindTrails, useRule } from './patch';
import { landing, type Ground } from './reference';

const [w, h] = [96, 80];
/** The rule counts the wall as painted a step before: the square under it is then 32 cells to each side. */
const age = 1;
const lines: string[] = [];
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };
afterAll(() => save('research/worlds/out/cut/runs/reference.jsonl', lines.join('\n') + '\n', false));
const cellOf = (a: { x: number; y: number }) => Math.floor(a.y) * w + Math.floor(a.x);

for (const kind of ['webgpu', 'webgl2'] as const)
  for (const collisions of [false, true])
    for (const boundary of ['wrap', 'box'] as const)
      for (const by of ['cut', 'wall', 'both', 'all'] as const)
        it(`${kind}, one agent per cell ${String(collisions)}, ${boundary}, ${by}`, async () => {
          useRule({ kind: 'near', draws: 8, painted: 40 - age });
          const canvas = document.createElement('canvas');
          const backend: Backend =
            kind === 'webgpu' ? await WebGpuBackend.create(canvas) : WebGl2Backend.create(canvas);
          bindTrails(backend);
          const settings: Settings = {
            ...defaultSettings(),
            strains: [defaultStrain(0), defaultStrain(1)],
            layout: 'colonies',
            density: collisions ? 0.1 : 1,
            collisions,
            boundary,
            seed: 5,
          };
          const n = Math.round(settings.density * w * h);
          const sim = (await backend.createSim(settings, w, h, n)) as unknown as Simulation;
          sim.run(40);
          const wallOn = by === 'wall' || by === 'both';
          // The colony of strain A lies around (48, 18), that of B around (48, 62). `all`: a cut over the whole grid
          // but a corner, where no living slime is.
          if (wallOn) sim.paint([{ kind: 'wall', from: [40, 14], to: [56, 22], radius: 5 }]);
          const cut =
            by === 'wall' ? undefined : by === 'all' ? { x: 48, y: 40, radius: 47 } : { x: 45, y: 8, radius: 11 };
          const env = await sim.readEnv();
          const before = await sim.readAgents();
          const trail = await sim.readTrail();
          const wall = (c: number) => (env[c * 4] ?? 0) >= 128;
          const taken = new Set(before.filter((a) => a.bits & 4).map(cellOf));
          const g: Ground = {
            w,
            h,
            boundary,
            seed: settings.seed,
            painted: 40 - age,
            trail,
            low: plasmLevels(settings),
            wall,
            cut,
            open: (c) => !wall(c) && !(collisions && taken.has(c)),
          };
          const step = sim.step;
          sim.run(1, cut ? { ...cut, kind: AgentToolKind.cut, strain: 0, revive: 0 } : undefined);
          const after = await sim.readAgents();
          let [placed, same, lost, unsure, stayed, wrong] = [0, 0, 0, 0, 0, 0];
          before.forEach((a, id) => {
            const b = after[id]!;
            expect(b.bits & 7).toBe(a.bits & 7);
            const to = landing(g, id, a.bits & 3, a.x, a.y, step);
            if (to.unsure) unsure++;
            else if (to.cell < 0) stayed++;
            else {
              placed++;
              if (b.heading === a.heading && Math.hypot(b.x - to.x, b.y - to.y) < 1e-3) same++;
              else if (collisions && b.x === a.x && b.y === a.y) lost++;
              else wrong++;
            }
          });
          const most = new Map<number, number>();
          for (const a of after) if (a.bits & 4) most.set(cellOf(a), (most.get(cellOf(a)) ?? 0) + 1);
          lines.push(
            JSON.stringify({
              kind,
              collisions,
              boundary,
              by,
              alive: taken.size,
              placed,
              same,
              lost,
              unsure,
              stayed,
              wrong,
            }),
          );
          expect(wrong).toBe(0);
          if (by !== 'all') expect(same).toBeGreaterThan(20);
          if (collisions) expect(Math.max(...most.values())).toBe(1);
          backend.destroy();
        });
