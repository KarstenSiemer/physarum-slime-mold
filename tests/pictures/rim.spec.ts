// The pictures behind ADR 0110: the scene Closed rim at given steps, in each style of the app. Not part of CI. It
// writes PNG files to test-results/pictures/, which git ignores, and prints one line per step with the sum of the trail,
// its largest value and the share of the cells above 0.5:
//
//   npm run build && npx playwright test --project=pictures tests/pictures/rim.spec.ts
//
// A file is named rim-<step>-<style>.png. Without variables it runs seed 1 to the steps 500, 700, 1,000 and 1,500.
//   STEPS=700,2500       other steps, in rising order
//   STYLES=gel,agents    these styles only
//   SEED=2               another seed
//   BACKEND=webgl2       the app on WebGL2
//   NAME=mix-g1          another first part of the file names, for a run with other settings
//   OUT=<folder>         another folder
// Two variables change the scene, as JSON: STRAIN the settings of its strain, PATCH the settings of the run. So a run
// with other values is, for example:
//
//   NAME=rim-ra45 STRAIN='{"rotationAngle":45}' PATCH='{"density":0.8}' npx playwright test --project=pictures tests/pictures/rim.spec.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { type Settings, type Strain, STYLES } from '../../src/model/params';
import { PRESETS } from '../../src/model/presets';

const steps = (process.env.STEPS ?? '500,700,1000,1500').split(',').map(Number);
const styles = STYLES.filter((s) => !process.env.STYLES || process.env.STYLES.split(',').includes(s));
const seed = Number(process.env.SEED ?? 1);
const backend = process.env.BACKEND;
const name = process.env.NAME ?? 'rim';
const strain = JSON.parse(process.env.STRAIN ?? '{}') as Partial<Strain>;
const patch = JSON.parse(process.env.PATCH ?? '{}') as Partial<Settings>;
const out = process.env.OUT ?? 'test-results/pictures';
mkdirSync(out, { recursive: true });

// A square window: the lattice of the scene is square.
test.use({ viewport: { width: 1200, height: 1200 }, deviceScaleFactor: 1 });

test(name, async ({ page }) => {
  test.setTimeout(3_600_000);
  const preset = PRESETS.find((p) => p.id === 'closed-rim');
  if (!preset) throw new Error('no scene closed-rim');
  const scene = preset.settings();
  const settings: Settings = { ...scene, seed, strains: scene.strains.map((s) => ({ ...s, ...strain })), ...patch };
  await page.goto(backend ? `/?backend=${backend}` : '/');
  await page.waitForFunction(() => globalThis.physarum?.sim !== undefined);
  // Pause through the UI: the startup auto-tune runs only while playing, and it would apply the UI's settings.
  await page.keyboard.press('Space');
  await page.waitForFunction(() => globalThis.physarum?.paused === true);
  // Without the panel the canvas has the whole window.
  await page.getByRole('button', { name: 'Hide settings' }).click();
  const kind = await page.evaluate(async (s) => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    await e.load(s, []);
    e.fitView();
    return e.backend.kind;
  }, settings);
  if (backend) expect(kind).toBe(backend);
  let done = 0;
  for (const target of steps) {
    await page.evaluate(async (n) => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      for (let i = 0; i < n; i += 16) {
        e.sim.run(Math.min(16, n - i));
        // Keep the GPU queue short: a long queue on a busy GPU can trigger a GPU reset.
        if (i % 64 === 0) await e.sim.finish();
      }
      await e.sim.finish();
    }, target - done);
    done = target;
    for (const style of styles) {
      const png = await page.evaluate(async (style) => {
        const e = globalThis.physarum;
        if (!e) throw new Error('no engine');
        await e.apply({ ...e.settings, style });
        await e.settle();
        const bytes = new Uint8Array(await (await e.snapshot()).arrayBuffer());
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        return btoa(s);
      }, style);
      writeFileSync(`${out}/${name}-${String(target).padStart(6, '0')}-${style}.png`, Buffer.from(png, 'base64'));
    }
    const line = await page.evaluate(async () => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      const trail = await e.sim.readTrail();
      const cells = trail.length / 4;
      let [sum, max, held] = [0, 0, 0];
      for (let i = 0; i < cells; i++) {
        const v = trail[4 * i] ?? 0;
        sum += v;
        max = Math.max(max, v);
        if (v > 0.5) held++;
      }
      const { step, width, height, agents } = e.sim;
      return { step, width, height, agents, sum, max, held: held / cells };
    });
    console.log(name, kind, JSON.stringify(line));
  }
});
