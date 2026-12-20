// What a visitor of the app waits for in the start scene Three strains (ADR 0106): the app opens '/', plays at the
// speed of the scene, and prints when the engine exists, when step 10 comes, and at which second the run passes the
// steps of the scene's text. Then the steps per second over the last part. Not a test of the app: it runs only with
// the configuration of this folder, on a built site (`npm run build`):
//
//   npx playwright test --config research/start-scene/playwright.config.ts
//
// SITE: the folder of another checkout whose built site the server serves, to compare two commits. STEPS: the steps
// of the text, as a list (default 1000,2700,9000).
import { test } from '@playwright/test';

const STEPS = (process.env.STEPS ?? '1000,2700,9000').split(',').map(Number);

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

test('the start scene, as a visitor sees it', async ({ page }) => {
  test.setTimeout(1_800_000);
  const t0 = Date.now();
  const s = (t: number) => `${((t - t0) / 1000).toFixed(1)} s`;
  await page.goto('/');
  await page.waitForFunction(() => globalThis.physarum !== undefined, undefined, { timeout: 300_000 });
  const engine = Date.now();
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) >= 10, undefined, { timeout: 300_000 });
  const grid = await page.evaluate(() => [globalThis.physarum?.sim.width, globalThis.physarum?.sim.height]);
  console.log(`APP grid ${grid.join(' × ')}: engine at ${s(engine)}, step 10 at ${s(Date.now())}`);
  let last: [number, number] = [Date.now(), 0];
  for (const step of STEPS) {
    await page.waitForFunction((n) => (globalThis.physarum?.sim.step ?? 0) >= n, step, {
      timeout: 1_800_000,
      polling: 100,
    });
    const now = Date.now();
    const at = await page.evaluate(() => globalThis.physarum?.sim.step ?? 0);
    const rate = ((at - last[1]) / (now - last[0])) * 1000;
    console.log(`APP step ${String(step)} at ${s(now)}; ${rate.toFixed(1)} steps per second since the last line`);
    last = [now, at];
  }
});
