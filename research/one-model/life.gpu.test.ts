// Runs the version of every scene on a model that the app made (src/model/derive.ts, ADR 0144), and writes one line and one
// picture for each: does the colony live, and does it look whole? Not a test of the app. life.sh starts it (README.md).
import { it } from 'vitest';
import { commands } from 'vitest/browser';
import { Engine } from '../../src/engine/engine';
import { fromShape, strokeOn } from '../../src/engine/environment';
import { WebGl2Backend } from '../../src/engine/gl/backend';
import { plasmLevels } from '../../src/engine/slime';
import type { Backend } from '../../src/engine/types';
import { WebGpuBackend } from '../../src/engine/webgpu';
import { RULE_SETS, ruleSet, type RuleSet } from '../../src/model/params';
import { PRESETS, shapeRevision, shapesAt, versionOf } from '../../src/model/presets';

interface Life {
  models: RuleSet[];
  steps: Partial<Record<RuleSet, number>>;
  /** The scenes, or all. */
  ids?: string[];
  kind?: 'webgpu' | 'webgl2';
  /** Also the versions that are the scene's own. */
  own?: boolean;
}
const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
const LIFE = JSON.parse(env.VITE_LIFE ?? 'null') as Life | null;
const OUT = env.VITE_OUT ?? 'research/one-model/out/life';
const { save } = commands as unknown as { save: (path: string, text: string, binary: boolean) => Promise<void> };

async function life(id: string, to: RuleSet, l: Life, rows: string[]) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p || (!l.own && !versionOf(p, to).derived)) return;
  const settings = { ...versionOf(p, to).settings(), seed: 111 };
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [1280, 800];
  const backend: Backend = l.kind === 'webgl2' ? WebGl2Backend.create(canvas) : await WebGpuBackend.create(canvas);
  const engine = await Engine.create(canvas, settings, undefined, backend);
  const shapes = shapesAt(p, shapeRevision(p)) ?? [];
  await engine.load(settings, shapes);
  const { sim } = engine;
  const [w, h] = [sim.width, sim.height];
  const first = await sim.alive();
  const steps = l.steps[to] ?? 3000;
  const began = performance.now();
  while (sim.step < steps) {
    sim.run(Math.min(20, steps - sim.step));
    await sim.finish();
  }
  const last = await sim.alive();
  const [trail, low] = [await sim.readTrail(), plasmLevels(settings)];
  const plasm = (c: number) => settings.strains.some((_, k) => (trail[c * 4 + k] ?? 0) >= (low[k] ?? 0));
  let covered = 0;
  for (let c = 0; c < w * h; c++) covered += Number(plasm(c));
  // Jones' model has no list of foods, so the places come from the scene: plasm within 3 cells of the rim of the food.
  const foods = shapes
    .filter((e) => e.kind === 'food')
    .flatMap((e) => strokeOn(fromShape(e, p.settings().boundary), w, h) ?? []);
  const fed = foods.filter(({ from: [x, y], radius }) => {
    const r = Math.ceil(radius) + 3;
    for (let v = Math.max(0, Math.floor(y) - r); v <= Math.min(h - 1, y + r); v++)
      for (let u = Math.max(0, Math.floor(x) - r); u <= Math.min(w - 1, x + r); u++) if (plasm(v * w + u)) return true;
    return false;
  }).length;
  rows.push(
    JSON.stringify({
      ...{ id, to, kind: backend.kind, w, h, steps, first: [...first], last: [...last] },
      ...{ cover: +(covered / (w * h)).toFixed(3), foods: foods.length, fed },
      s: Math.round((performance.now() - began) / 1000),
    }),
  );
  const view = { center: [w / 2, h / 2] as [number, number], scale: Math.max(w, h) / 420 };
  const levels = await backend.settle(sim, settings);
  const size = [Math.round(w / view.scale), Math.round(h / view.scale)] as const;
  const img = await backend.capture(sim, settings, view, ...size, levels);
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')?.putImageData(img, 0, 0);
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer());
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  await save(`${OUT}/pics/${id}-${to}-${backend.kind}.jpg`, btoa(text), true);
  engine.destroy();
  backend.destroy();
}

it.skipIf(!LIFE)('the versions that the app made live', { timeout: 6 * 3600_000 }, async () => {
  const rows: string[] = [];
  if (!LIFE) return;
  for (const to of RULE_SETS.filter((m) => LIFE.models.includes(m)))
    for (const { id, settings } of PRESETS) {
      if (LIFE.ids && !LIFE.ids.includes(id)) continue;
      if (!LIFE.own && ruleSet(settings()) === to) continue;
      try {
        await life(id, to, LIFE, rows);
      } catch (e) {
        rows.push(JSON.stringify({ id, to, error: String(e) }));
      }
      await save(`${OUT}/${env.VITE_TAG ?? 'life'}.jsonl`, `${rows.join('\n')}\n`, false);
    }
});
