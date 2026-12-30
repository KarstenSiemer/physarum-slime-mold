// The time of a frame of the style Agents only with one agent per cell: the light of the agents (exposure-trace.ts)
// against the tent of ADR 0114 (ADR 0117), in turns on one state, in a window of 2,400 × 1,500 pixels.
// Run it only while nothing else uses the GPU:
//   VITE_LOOK_RUNS=three-networks:3000 npx vitest run --config research/vitest.config.ts research/look/agents/time.gpu.test.ts
// VITE_LOOK_RUNS: scene:step, and :zoom:density:resolution for a view closer than the fitted one, for another count of
// agents and for a larger grid.
// VITE_LOOK_KINDS: webgpu,webgl2.
// "draw" draws one state again, "step" runs one step and draws: ms, the median of the samples, the least, the most.
import { it } from 'vitest';
import type { Settings } from '../../../src/model/params';
import { list, option, round, start, tent } from '../run';

const ROUNDS = Number(option('ROUNDS', '7'));
const FRAMES = Number(option('FRAMES', '30'));

it('measures the time of a frame', async () => {
  for (const kind of list('KINDS', 'webgpu,webgl2'))
    for (const text of list('RUNS', 'six-points:1500,network:1500,three-networks:3000,shrinking:7000')) {
      const [id = '', step = '1500', zoom = '1', density, resolution] = text.split(':');
      const patch: Partial<Settings> = {
        collisions: true,
        style: 'agents',
        ...(density ? { density: +density } : {}),
        ...(resolution ? { resolution: +resolution, lattice: null } : {}),
      };
      const run = await start(id, [2400, 1500], kind, patch);
      const { sim, settings, view: whole } = run.engine;
      const view = { ...whole, scale: whole.scale / Number(zoom) };
      await run.to(Number(step));
      const { backend } = run;
      const cases = [false, true].map((traces) => ({ traces, draw: [] as number[], step: [] as number[] }));
      for (let r = 0; r <= ROUNDS; r++)
        for (const c of cases) {
          tent(backend, !c.traces);
          await backend.capture(sim, settings, view, 16, 16);
          const frames = async (steps: number, n: number) => {
            const t0 = performance.now();
            for (let f = 0; f < n; f++) {
              if (steps > 0) sim.run(steps);
              backend.draw(sim, settings, view, true);
              await sim.finish();
            }
            return (performance.now() - t0) / n;
          };
          await frames(1, 5);
          const [draw, both] = [await frames(0, FRAMES), await frames(1, FRAMES)];
          if (r === 0) continue;
          c.draw.push(draw);
          c.step.push(both);
        }
      const alive = (await sim.alive()).reduce((a, b) => a + b, 0);
      const spread = (v: number[]) => {
        const s = v.toSorted((a, b) => a - b);
        return [s[s.length >> 1], s[0], s[s.length - 1]].map((x) => round(x ?? 0, 2));
      };
      const size = { grid: `${String(sim.width)}x${String(sim.height)}`, slots: sim.agents, alive };
      for (const c of cases)
        console.log(
          JSON.stringify({
            scene: id,
            kind,
            look: c.traces ? 'light' : 'tent',
            ...size,
            px: round(1 / view.scale, 2),
            draw: spread(c.draw),
            step: spread(c.step),
          }),
        );
      run.destroy();
    }
}, 3_600_000);
