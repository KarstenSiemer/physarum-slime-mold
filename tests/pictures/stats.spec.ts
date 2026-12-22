// Agents per cell, the tone of the style Agents only and the time of a step for a scene (the t- and t2- lines of
// logs/engine/siege-0112, ADR 0112). Same variables as look.spec.ts, plus TIME=<steps> to time that many steps after
// the last of STEPS. Reads the occupancy only on WebGPU.
import { test } from '@playwright/test';
import type { Settings, Strain } from '../../src/model/params';
import { PRESETS } from '../../src/model/presets';

const steps = (process.env.STEPS ?? '1000').split(',').map(Number);
const seed = Number(process.env.SEED ?? 1);
const backend = process.env.BACKEND;
const sceneId = process.env.SCENE ?? 'closed-rim';
const name = process.env.NAME ?? sceneId;
const side = Number(process.env.SIZE ?? 1200);
const time = Number(process.env.TIME ?? 0);
const strain = JSON.parse(process.env.STRAIN ?? '{}') as Partial<Strain>;
const patch = JSON.parse(process.env.PATCH ?? '{}') as Partial<Settings>;

test.use({ viewport: { width: side, height: side }, deviceScaleFactor: 1 });

test(name, async ({ page }) => {
  test.setTimeout(3_600_000);
  const preset = PRESETS.find((p) => p.id === sceneId);
  if (!preset) throw new Error(`no scene ${sceneId}`);
  const scene = preset.settings();
  const settings: Settings = { ...scene, seed, strains: scene.strains.map((s) => ({ ...s, ...strain })), ...patch };
  await page.goto(backend ? `/?backend=${backend}` : '/');
  await page.waitForFunction(() => globalThis.physarum?.sim !== undefined);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => globalThis.physarum?.paused === true);
  await page.getByRole('button', { name: 'Hide settings' }).click();
  // The scene's own food and walls, as the app loads them.
  await page.evaluate(
    async ([s, env]) => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      await e.load(s, env);
      e.fitView();
    },
    [settings, preset.env ?? []] as const,
  );
  let done = 0;
  for (const target of steps) {
    await page.evaluate(async (n) => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      for (let i = 0; i < n; i += 16) {
        e.sim.run(Math.min(16, n - i));
        if (i % 64 === 0) await e.sim.finish();
      }
      await e.sim.finish();
    }, target - done);
    done = target;
    const line = await page.evaluate(async () => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      // A probe of the simulation: the counts on both backends, the occupancy only on WebGPU.
      const sim = e.sim as unknown as {
        readCounts(): Promise<Float32Array>;
        device?: GPUDevice;
        occupancy?: GPUBuffer;
      };
      const counts = await sim.readCounts();
      const cells = counts.length / 4;
      let occ: Uint32Array | undefined;
      if (e.settings.collisions && sim.device && sim.occupancy) {
        const dev = sim.device;
        const src = sim.occupancy;
        const st = dev.createBuffer({ size: src.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
        const enc = dev.createCommandEncoder();
        enc.copyBufferToBuffer(src, 0, st, 0, src.size);
        dev.queue.submit([enc.finish()]);
        await st.mapAsync(GPUMapMode.READ);
        occ = new Uint32Array(st.getMappedRange().slice(0));
        st.destroy();
      }
      const exposure = (0.4 / e.settings.density) * 2 ** e.settings.exposure;
      const edges = [1, 2, 3, 5, 9, 17, 33, 65, 1e9];
      const hist = new Array<number>(edges.length - 1).fill(0);
      let [filled, sat, sumL, agents] = [0, 0, 0, 0];
      for (let i = 0; i < cells; i++) {
        let moved = 0;
        for (let c = 0; c < 4; c++) moved += counts[4 * i + c] ?? 0;
        const n = occ ? Math.max(moved, occ[i] ?? 0) : moved;
        if (n <= 0) continue;
        filled++;
        agents += n;
        const b = edges.findIndex((edge, k) => n >= edge && n < (edges[k + 1] ?? Infinity));
        if (b >= 0 && b < hist.length) hist[b] = (hist[b] ?? 0) + 1;
        const l = 1 - Math.exp(-n * exposure);
        sumL += l;
        if (l > 0.9) sat++;
      }
      const pct = (x: number | undefined) => Math.round((1000 * (x ?? 0)) / Math.max(1, filled)) / 10;
      return {
        step: e.sim.step,
        grid: `${e.sim.width}x${e.sim.height}`,
        agents: e.sim.agents,
        scale: Math.round(e.view.scale * 1000) / 1000,
        exposure: Math.round(exposure * 1000) / 1000,
        filled: Math.round((1000 * filled) / cells) / 10,
        perFilled: Math.round((100 * agents) / Math.max(1, filled)) / 100,
        hist: `1:${pct(hist[0])} 2:${pct(hist[1])} 3-4:${pct(hist[2])} 5-8:${pct(hist[3])} 9-16:${pct(hist[4])} 17-32:${pct(hist[5])} 33-64:${pct(hist[6])} 65+:${pct(hist[7])}`,
        meanTone: Math.round((1000 * sumL) / Math.max(1, filled)) / 1000,
        saturated: pct(sat),
      };
    });
    console.log(name, e2eKind(), JSON.stringify(line));
  }
  if (time > 0) {
    const ms = await page.evaluate(async (n) => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      await e.sim.finish();
      const t0 = performance.now();
      for (let i = 0; i < n; i += 16) {
        e.sim.run(Math.min(16, n - i));
        if (i % 64 === 0) await e.sim.finish();
      }
      await e.sim.finish();
      return (performance.now() - t0) / n;
    }, time);
    console.log(name, 'time', JSON.stringify({ steps: time, msPerStep: Math.round(ms * 100) / 100 }));
  }
});

function e2eKind() {
  return backend ?? 'default';
}
