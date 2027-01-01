// The time of a frame with the looks of ADR 0113 and ADR 0116, and with the style Agents of ADR 0114 against the shader
// of before.
// Run it only while nothing else uses the GPU or many cores (README.md). The cases take turns on one state, so a load
// falls on all of them. A sample is 60 frames; the row holds the median of the samples, and the least and the most.
// "draw" draws one state again; "step" runs one step and draws. It writes out/time-<case>.jsonl.
// Variables: VITE_LOOK_CASE (looks or agents), VITE_LOOK_KINDS (webgpu,webgl2), VITE_LOOK_RUNS (a list of
// scene:side of the window:grid, the grid is optional), VITE_LOOK_ROUNDS.
import { it } from 'vitest';
import renderFrag from '../../src/engine/gl/glsl/render.frag?raw';
import renderWgsl from '../../src/engine/shaders/render.wgsl?raw';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { WebGpuBackend } from '../../src/engine/webgpu';
import type { Settings } from '../../src/model/params';
import { BEFORE, BLOOM_BEFORE, levelsOf, list, option, PLAIN, round, type Run, saveRows, start, tent } from './run';

const CASE = option('CASE', 'looks');
const KINDS = list('KINDS', 'webgpu,webgl2');
const RUNS = list(
  'RUNS',
  CASE === 'agents'
    ? 'network:1200,shrinking:1200,shrinking:1200:2048,network:2400'
    : 'closed-rim:1200,siege:1200,dot-grid:1200,dunes:1200',
);
const ROUNDS = Number(option('ROUNDS', '7'));
const FRAMES = 60;

function once(source: string, from: string, to: string) {
  if (source.split(from).length !== 2) throw new Error(`Not found once: ${from}`);
  return source.replace(from, to);
}
/** The style Agents of before ADR 0114: the agents of the cell under the pixel. */
const ONE_CELL = {
  webgpu: once(renderWgsl, 'dots = agentsAt(p);', 'dots = agentCell(vec2i(floor(p)));'),
  webgl2: once(renderFrag, 'V.style == 3u ? agentsAt(p)', 'V.style == 3u ? agentCell(ivec2(floor(p)))'),
};

interface Case {
  name: string;
  patch: Partial<Settings>;
  /** Draws with the shader of before ADR 0114. */
  before?: boolean;
}

it('measures the time of a frame', async () => {
  const rows: object[] = [];
  for (const kind of KINDS)
    for (const text of RUNS) {
      const [id = '', side = '1200', grid] = text.split(':');
      const patch: Partial<Settings> = grid ? { lattice: null, resolution: Number(grid) } : {};
      const run = await start(id, Number(side), kind, patch);
      const { sim, settings, view } = run.engine;
      await run.to(1500);
      await levelsOf(run);
      const before: Partial<Settings> = { ...BEFORE, bloom: BLOOM_BEFORE[id] ?? settings.bloom };
      const cases: Case[] =
        CASE === 'agents'
          ? [
              { name: 'before', patch: { style: 'agents' }, before: true },
              { name: 'tent', patch: { style: 'agents' } },
            ]
          : [
              { name: 'gel before', patch: { ...before, style: 'gel' } },
              { name: 'gel plain', patch: { ...PLAIN, style: 'gel' } },
              { name: 'gel scene', patch: { style: 'gel' } },
              // One agent per cell in the view alone: the levels of before the whole net (ADR 0145).
              { name: 'gel levels', patch: { style: 'gel', collisions: true } },
              { name: 'glow before', patch: { ...before, style: 'glow' } },
              { name: 'glow plain', patch: { ...PLAIN, style: 'glow' } },
              { name: 'glow scene', patch: { style: 'glow' } },
              { name: 'glow levels', patch: { style: 'glow', collisions: true } },
            ];
      const times = cases.map(() => ({ draw: [] as number[], step: [] as number[] }));
      for (let r = 0; r < ROUNDS; r++)
        for (const [k, c] of cases.entries()) {
          use(run, c.before === true);
          const s: Settings = { ...settings, ...c.patch };
          const frames = async (steps: number, n: number) => {
            const t0 = performance.now();
            for (let f = 0; f < n; f++) {
              if (steps > 0) sim.run(steps);
              run.backend.draw(sim, s, view, true);
              await sim.finish();
            }
            return (performance.now() - t0) / n;
          };
          // The passes build here, not in a sample.
          await run.backend.capture(sim, s, view, 16, 16);
          await frames(1, 10);
          times[k]?.draw.push(await frames(0, FRAMES));
          times[k]?.step.push(await frames(1, FRAMES));
        }
      for (const [k, { name }] of cases.entries())
        rows.push({
          scene: id,
          kind,
          case: name,
          window: Number(side),
          width: sim.width,
          height: sim.height,
          scale: round(view.scale, 2),
          draw: spread(times[k]?.draw ?? []),
          step: spread(times[k]?.step ?? []),
        });
      run.destroy();
    }
  await saveRows(`time-${CASE}`, rows);
}, 3_600_000);

/** Draws with the shader of before ADR 0114, or with the shipped one. */
function use({ backend }: Run, before: boolean) {
  tent(backend, true); // the case `agents` compares the pictures of ADR 0114
  if (backend instanceof WebGpuBackend) backend.renderFrom(before ? ONE_CELL.webgpu : undefined);
  else if (backend instanceof WebGl2Backend) backend.renderFrom(before ? ONE_CELL.webgl2 : undefined);
}

/** The median, the least and the most of the samples, in ms. */
function spread(samples: number[]) {
  const s = samples.toSorted((a, b) => a - b);
  return [s[s.length >> 1], s[0], s[s.length - 1]].map((v) => round(v ?? 0, 2));
}
