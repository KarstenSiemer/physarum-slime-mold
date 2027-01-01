// The numbers and the pictures of ADR 0104: the scenes of the maps of cities and countries. Not part of CI. It prints
// one line per reading: the agents, the food sites that the colony covers, and the share of the cells that hold
// trail. It writes PNG files to test-results/pictures/, which git ignores:
//
//   npm run build && npx playwright test --project=pictures tests/pictures/maps.spec.ts
//
// maps-<scene>-<step>.png is the simulation alone, maps-<scene>-<step>-rails.png the page with the real rail network
// over it. The seed is 1; `SEED=7` takes another one, `SCENES=city-london,country-japan` makes those scenes only, and
// `STEPS=24000` runs longer than 12,000 steps. The cities run as they were for that record, with one agent per cell:
// they moved to the model Slime mold later (ADR 0147). `TODAY=1` runs them as the app shows them now.
import { mkdirSync, writeFileSync } from 'node:fs';
import { test } from '@playwright/test';
import { beforeMove } from '../../src/model/before';
import { PRESETS, presetById } from '../../src/model/presets';

const SCENES = PRESETS.filter((p) => p.group === 'cities' || p.group === 'countries').map((p) => p.id);
const LAST = Number(process.env.STEPS ?? 12_000);
/** The steps of a reading: every 500 steps to step 3,000, then every 1,500 steps. */
const READINGS = [500, 1000, 1500, 2000, 2500, 3000, 4500, 6000, 7500, 9000, 10_500, 12_000, 18_000, 24_000].filter(
  (s) => s <= LAST,
);
/** The steps of a picture. */
const PICTURES = [2000, 6000, LAST];
const only = process.env.SCENES?.split(',');
const seed = Number(process.env.SEED ?? 1);
const out = 'test-results/pictures';
mkdirSync(out, { recursive: true });

test.use({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 });

for (const id of SCENES.filter((x) => !only || only.includes(x))) {
  test(id, async ({ page }) => {
    test.setTimeout(3_600_000);
    const preset = process.env.TODAY === '1' ? presetById(id) : beforeMove(id);
    if (!preset) throw new Error(`no scene ${id}`);
    await page.goto(process.env.BACKEND === 'webgl2' ? '/?backend=webgl2' : '/');
    await page.waitForFunction(() => globalThis.physarum?.sim !== undefined);
    // Pause through the UI: the startup auto-tune runs only while playing, and it would apply the UI's settings.
    await page.keyboard.press('Space');
    await page.waitForFunction(() => globalThis.physarum?.paused === true);
    // The scene through the panel, so that the overlay knows it; then its settings with the seed of this record.
    await page.getByRole('combobox', { name: 'Preset' }).selectOption(id);
    await page.getByRole('checkbox', { name: 'Show the real rail network' }).check();
    await page.getByRole('button', { name: 'Hide settings' }).click();
    await page.evaluate(
      async ([settings, env]) => {
        const e = globalThis.physarum;
        if (!e) throw new Error('no engine');
        await e.load(settings, env);
        e.fitView();
      },
      [{ ...preset.settings(), seed }, preset.env ?? []] as const,
    );
    let done = 0;
    for (const target of [...new Set([...READINGS, ...PICTURES])].sort((a, b) => a - b)) {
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
      if (READINGS.includes(target)) {
        const line = await page.evaluate(async () => {
          const e = globalThis.physarum;
          if (!e) throw new Error('no engine');
          const [w, h] = [e.sim.width, e.sim.height];
          const cells = w * h;
          const [alive, env, trail] = [await e.sim.alive(), await e.sim.readEnv(), await e.sim.readTrail()];
          // A food site: food cells that touch. The colony covers a site when a cell of it holds more than one
          // deposit of trail.
          const site = new Int32Array(cells).fill(-1);
          let sites = 0;
          for (let c = 0; c < cells; c++) {
            if ((env[c * 4 + 1] ?? 0) < 128 || site[c] !== -1) continue;
            const stack = [c];
            site[c] = sites;
            for (let k = stack.pop(); k !== undefined; k = stack.pop())
              for (const m of [k + 1, k - 1, k + w, k - w]) {
                const beside = Math.abs((m % w) - (k % w)) <= 1 && m >= 0 && m < cells;
                if (beside && (env[m * 4 + 1] ?? 0) >= 128 && site[m] === -1) {
                  site[m] = sites;
                  stack.push(m);
                }
              }
            sites++;
          }
          const got = new Set<number>();
          for (let c = 0; c < cells; c++) if (site[c] !== -1 && (trail[c * 4] ?? 0) > 1) got.add(site[c] ?? 0);
          let held = 0;
          for (let c = 0; c < cells; c++) if ((trail[c * 4] ?? 0) > 2 ** -10) held++;
          return (
            `step ${String(e.sim.step)}: grid ${String(w)} × ${String(h)}; agents ${alive.join(', ')}; foods covered ${String(got.size)} of ` +
            `${String(sites)}; trail on ${(held / cells).toFixed(2)} of the cells`
          );
        });
        console.log(`${id} ${line}`);
      }
      if (PICTURES.includes(target)) {
        const png = await page.evaluate(async () => {
          const blob = await globalThis.physarum?.snapshot();
          if (!blob) throw new Error('no snapshot');
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let s = '';
          for (const b of bytes) s += String.fromCharCode(b);
          return btoa(s);
        });
        writeFileSync(`${out}/maps-${id}-${String(target)}.png`, Buffer.from(png, 'base64'));
        await page.screenshot({ path: `${out}/maps-${id}-${String(target)}-rails.png` });
      }
    }
  });
}
