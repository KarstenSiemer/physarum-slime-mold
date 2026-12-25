// The twelve pictures of the dialog Scenes (ADR 0125): it runs each scene in the built app, seed as in the scene, and
// writes src/ui/scene-pictures/<id>.webp, 600 × 350 pixels. Run it from the root of the repository:
//
//   npm run build && npx vite preview --port 4261 --strictPort     (in another terminal)
//   node research/look/scene-pictures.mjs [id …]
//
// APP is the address of the app, http://localhost:4261/ by default. It needs a graphics card with WebGPU and takes some
// minutes. A picture is taken at 1200 × 700 pixels, without the controls and with the rails and the lamps of the scene,
// and then made half as large. The scene runs `steps` steps; `zoom` 1 shows the whole grid.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const APP = process.env.APP ?? 'http://localhost:4261/';
const OUT = process.env.OUT ?? 'src/ui/scene-pictures';
const [WIDTH, HEIGHT, QUALITY] = [600, 350, 0.82];

/** @type {{ id: string, steps?: number, seconds?: number, zoom?: number, rails?: boolean }[]} */
const PICTURES = [
  { id: 'three-networks', steps: 1700, zoom: 1.5 },
  { id: 'closed-rim', steps: 2200, zoom: 1.5 },
  { id: 'two-of-three', steps: 2400 },
  { id: 'maze', steps: 800 },
  { id: 'siege', steps: 600, zoom: 1.6 },
  { id: 'nebula', seconds: 25 },
  { id: 'wide-weave', steps: 600, zoom: 2 },
  { id: 'city-paris', steps: 2400, zoom: 1.3, rails: true },
  { id: 'rival-networks', steps: 1500, zoom: 1.1 },
  { id: 'cyclones', steps: 1000, zoom: 1.2 },
  { id: 'snail-maze', steps: 6000 },
  { id: 'food-ring', steps: 4000, zoom: 1.1 },
];

const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--disable-gpu-watchdog'],
});
let sum = 0;
for (const { id, steps = 0, seconds = 0, zoom = 1, rails } of PICTURES) {
  if (only.length > 0 && !only.includes(id)) continue;
  const page = await browser.newPage({ viewport: { width: 2 * WIDTH, height: 2 * HEIGHT } });
  await page.goto(id === 'nebula' ? `${APP}#nebula=1` : APP);
  if (id === 'nebula') {
    await page.waitForFunction((s) => globalThis.nebula?.time > s, seconds, { timeout: 300_000 });
    await page.keyboard.press('h');
  } else {
    await page.waitForFunction(() => globalThis.physarum?.sim);
    await page.getByRole('combobox', { name: 'Preset' }).selectOption(id);
    if (rails) await page.getByLabel('Show the real rail network').check();
    await page.getByRole('button', { name: 'Hide settings' }).click();
    await page.keyboard.press('h');
    // The passes of a scene are built before its first step. Then this script makes the steps, not the loop of the app.
    await page.waitForFunction(() => globalThis.physarum.sim.step > 4, undefined, { timeout: 120_000 });
    await page.keyboard.press(' ');
    await page.evaluate(
      async ([target, zoom]) => {
        const engine = globalThis.physarum;
        while (engine.sim.step < target) {
          engine.sim.run(Math.min(8, target - engine.sim.step));
          await engine.sim.finish(); // a long queue can reset the graphics card
        }
        engine.fitView();
        const { center, scale } = engine.view;
        engine.view = { center, scale: scale / zoom };
      },
      [steps, zoom],
    );
    // Some pictures more, for the brightness and for the light of the lamps.
    await page.keyboard.press(' ');
    await page.waitForTimeout(1500);
    await page.keyboard.press(' ');
  }
  // The text about the key H goes after 3 s.
  await page.waitForTimeout(3500);
  // The credit of the map stands in the dialog: here nobody could read it.
  await page.evaluate(() => {
    document.querySelectorAll('.credit').forEach((el) => {
      el.remove();
    });
  });
  const png = (await page.screenshot()).toString('base64');
  // The browser makes the picture smaller and packs it.
  const webp = await page.evaluate(
    async ([data, width, height, quality]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
      return [...new Uint8Array(await blob.arrayBuffer())];
    },
    [png, WIDTH, HEIGHT, QUALITY],
  );
  writeFileSync(`${OUT}/${id}.webp`, Buffer.from(webp));
  sum += webp.length;
  console.log(`${id}: ${(webp.length / 1000).toFixed(1)} kB`);
  await page.close();
}
console.log(`${(sum / 1000).toFixed(0)} kB together`);
await browser.close();
