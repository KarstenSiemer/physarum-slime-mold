// Pictures of any scene at given steps, in each style of the app, for the work on the looks. Not part of CI. It writes
// PNG files to test-results/pictures/, which git ignores, and prints one line per step:
//
//   npm run build && SCENE=closed-rim npx playwright test --project=pictures tests/pictures/look.spec.ts
//
// A file is named <name>-<step>-<style>.png. Without variables it runs seed 1 to the steps 500 and 1,500.
//   SCENE=three-networks the scene (the id in presets.ts)
//   STEPS=700,2500       other steps, in rising order
//   STYLES=gel,agents    these styles only
//   SEED=2               another seed
//   BACKEND=webgl2       the app on WebGL2
//   NAME=mix-g1          another first part of the file names (default: the scene)
//   OUT=<folder>         another folder
//   SIZE=1200            the side of the square window
// Two variables change the scene, as JSON: STRAIN the settings of every strain, PATCH the settings of the run. LOOKS,
// a JSON list of patches, makes one picture per patch at every step (for the settings of a look), named by its index.
// Detail from agents (ADR 0113) draws the mean of the agents over the last frames. So while a style or a look has it,
// the last steps before each picture run as the app runs them: WARM frames (30) of PER steps (2), each drawn.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { LOOK_KEYS, type Settings, type Strain, STYLES } from '../../src/model/params';
import { PRESETS } from '../../src/model/presets';

const steps = (process.env.STEPS ?? '500,1500').split(',').map(Number);
const styles = STYLES.filter((s) => !process.env.STYLES || process.env.STYLES.split(',').includes(s));
const seed = Number(process.env.SEED ?? 1);
const backend = process.env.BACKEND;
const sceneId = process.env.SCENE ?? 'closed-rim';
const name = process.env.NAME ?? sceneId;
const looks = JSON.parse(process.env.LOOKS ?? '[{}]') as Partial<Settings>[];
const side = Number(process.env.SIZE ?? 1200);
const strain = JSON.parse(process.env.STRAIN ?? '{}') as Partial<Strain>;
const patch = JSON.parse(process.env.PATCH ?? '{}') as Partial<Settings>;
const out = process.env.OUT ?? 'test-results/pictures';
const per = Number(process.env.PER ?? 2);
const warmFrames = Number(process.env.WARM ?? 30);
mkdirSync(out, { recursive: true });

// A square window.
test.use({ viewport: { width: side, height: side }, deviceScaleFactor: 1 });

test(name, async ({ page }) => {
  test.setTimeout(3_600_000);
  const preset = PRESETS.find((p) => p.id === sceneId);
  if (!preset) throw new Error(`no scene ${sceneId}`);
  const scene = preset.settings();
  const settings: Settings = { ...scene, seed, strains: scene.strains.map((s) => ({ ...s, ...strain })), ...patch };
  // Each look starts from the looks of the scene. The run holds the largest Detail from agents of the looks, so that
  // a look does not change the fit of the grid, and the mean of the agents stays from one picture to the next.
  const base = Object.fromEntries(LOOK_KEYS.map((k) => [k, settings[k]])) as Partial<Settings>;
  const detail = Math.max(settings.detail, ...looks.map((l) => l.detail ?? 0));
  const detailed = detail > 0 && styles.some((st) => st === 'gel' || st === 'glow');
  const warm = detailed ? warmFrames : 0;
  // The pictures with the detail first: a look without it frees the mean.
  const shots = styles
    .flatMap((style) => looks.map((look, k) => ({ style, look, k })))
    .sort((a, b) => Number((b.look.detail ?? settings.detail) > 0) - Number((a.look.detail ?? settings.detail) > 0));
  await page.goto(backend ? `/?backend=${backend}` : '/');
  await page.waitForFunction(() => globalThis.physarum?.sim !== undefined);
  // Pause through the UI: the startup auto-tune runs only while playing, and it would apply the UI's settings.
  await page.keyboard.press('Space');
  await page.waitForFunction(() => globalThis.physarum?.paused === true);
  // Without the panel the canvas has the whole window.
  await page.getByRole('button', { name: 'Hide settings' }).click();
  // The scene's own food and walls, as the app loads a scene (state.svelte.ts).
  const kind = await page.evaluate(
    async ([s, env]) => {
      const e = globalThis.physarum;
      if (!e) throw new Error('no engine');
      await e.load(s, env);
      e.fitView();
      return e.backend.kind;
    },
    [{ ...settings, detail }, preset.env ?? []] as const,
  );
  if (backend) expect(kind).toBe(backend);
  let done = 0;
  for (const target of steps) {
    await page.evaluate(
      async (n) => {
        const e = globalThis.physarum;
        if (!e) throw new Error('no engine');
        for (let i = 0; i < n; i += 16) {
          e.sim.run(Math.min(16, n - i));
          // Keep the GPU queue short: a long queue on a busy GPU can trigger a GPU reset.
          if (i % 64 === 0) await e.sim.finish();
        }
        await e.sim.finish();
      },
      target - done - Math.min(warm * per, target - done),
    );
    // The last steps as frames of the app, each drawn with the detail.
    await page.evaluate(
      async ([frames, per, detail]) => {
        const e = globalThis.physarum;
        if (!e) throw new Error('no engine');
        const s = { ...e.settings, style: 'gel' as const, detail };
        for (let f = 0; f < frames; f++) {
          e.sim.run(per);
          e.backend.draw(e.sim, s, e.view, true);
          await e.sim.finish();
        }
      },
      [Math.floor(Math.min(warm * per, target - done) / Math.max(per, 1)), per, detail] as const,
    );
    // Steps that the frames above left out, so that the pictures show the step asked for.
    await page.evaluate(
      async (n) => {
        const e = globalThis.physarum;
        if (!e) throw new Error('no engine');
        if (n > 0) e.sim.run(n);
        await e.sim.finish();
      },
      target - (await page.evaluate(() => globalThis.physarum?.sim.step ?? 0)),
    );
    done = target;
    for (const { style, look, k } of shots) {
      const png = await page.evaluate(
        async ([style, look]) => {
          const e = globalThis.physarum;
          if (!e) throw new Error('no engine');
          await e.apply({ ...e.settings, ...look, style });
          await e.settle();
          const bytes = new Uint8Array(await (await e.snapshot()).arrayBuffer());
          let s = '';
          for (const b of bytes) s += String.fromCharCode(b);
          return btoa(s);
        },
        [style, { ...base, ...look }] as const,
      );
      const tag = looks.length > 1 ? `-${k}` : '';
      writeFileSync(`${out}/${name}-${String(target).padStart(6, '0')}-${style}${tag}.png`, Buffer.from(png, 'base64'));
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
