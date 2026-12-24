import { expect, test } from '@playwright/test';
import { estimateBytes, memoryBudget } from '../../src/engine/sizing';
import { smallScene, watchErrors } from './helpers';

test('boots from a shared link, simulates and draws a network without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(await smallScene());
  // The engine exists once the WebGPU device has built the pipelines of a start: 2 to 3 s on SwiftShader in the CI
  // image, and the first step builds its diffusion passes (ADR 0049).
  await page.waitForFunction(() => globalThis.physarum !== undefined, undefined, { timeout: 120_000 });
  const adapter = await page.evaluate(() => globalThis.physarum?.backend.description ?? '?');
  test.info().annotations.push({ type: 'adapter', description: adapter });
  // On CI, SwiftShader draws about one frame per second, and the frame budget then runs one step per
  // frame (budget.ts): 100 steps did not fit this wait on GitHub runners. The contrast check below
  // passes from step 10 on in this scene (std 40 to 47 at steps 10 to 100), so 30 steps suffice.
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 30, undefined, { timeout: 120_000 });
  const { mean, std } = await page.evaluate(async () => {
    const img = await globalThis.physarum?.capture();
    if (!img) throw new Error('no engine');
    let sum = 0;
    let sq = 0;
    const n = img.width * img.height;
    for (let i = 0; i < img.data.length; i += 4) {
      const l = 0.2126 * (img.data[i] ?? 0) + 0.7152 * (img.data[i + 1] ?? 0) + 0.0722 * (img.data[i + 2] ?? 0);
      sum += l;
      sq += l * l;
    }
    return { mean: sum / n, std: Math.sqrt(sq / n - (sum / n) ** 2) };
  });
  // A network: bright filaments on a dark background, so high contrast and a dark mean.
  expect(std, `adapter ${adapter}`).toBeGreaterThan(20);
  expect(mean).toBeGreaterThan(5);
  expect(mean).toBeLessThan(200);
  expect(errors).toEqual([]);
});

test('falls back to WebGL2 and still simulates and draws (ADR 0003)', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto((await smallScene()).replace('/#', '/?backend=webgl2#'));
  // As above, 30 steps suffice for the contrast. On CI 60 steps took 1.5 of the 2 minutes, and a slow runner did not
  // reach them (2026-12-24).
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 30, undefined, { timeout: 120_000 });
  expect(await page.evaluate(() => globalThis.physarum?.backend.kind)).toBe('webgl2');
  const std = await page.evaluate(async () => {
    const img = await globalThis.physarum?.capture();
    if (!img) throw new Error('no engine');
    let sum = 0;
    let sq = 0;
    const n = img.width * img.height;
    for (let i = 0; i < img.data.length; i += 4) {
      const l = 0.2126 * (img.data[i] ?? 0) + 0.7152 * (img.data[i + 1] ?? 0) + 0.0722 * (img.data[i + 2] ?? 0);
      sum += l;
      sq += l * l;
    }
    return Math.sqrt(sq / n - (sum / n) ** 2);
  });
  expect(std).toBeGreaterThan(20);
  expect(errors).toEqual([]);
});

test('fits a shared link to the device memory before the first allocation', async ({ page }) => {
  const errors = watchErrors(page);
  // A phone with 0.25 GB: the budget is 32 MiB, far below a 2048 grid (about 280 MB).
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
  });
  await page.goto(await smallScene({ resolution: 2048, density: 1 }));
  // The notice appears before the first allocation and stays 7 s; the first steps on SwiftShader take longer.
  await expect(page.getByRole('status')).toContainText('Lowered the grid to', { timeout: 60_000 });
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  const sim = await page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    return { width: e.sim.width, height: e.sim.height, agents: e.sim.agents, grid: e.settings.resolution };
  });
  expect(sim.grid).toBeLessThan(2048);
  expect(estimateBytes(sim.width, sim.height, sim.agents)).toBeLessThanOrEqual(memoryBudget(0.25));
  // The panel shows the grid that the engine runs (startup tuning may lower it further).
  const select = page.getByRole('combobox', { name: 'Grid' });
  await expect
    .poll(
      async () =>
        (await select.inputValue()) === String(await page.evaluate(() => globalThis.physarum?.settings.resolution)),
    )
    .toBe(true);
  expect(errors).toEqual([]);
});

test('offers a fresh start without the shared settings after a failure', async ({ page }) => {
  // A small device memory keeps the start scene small on SwiftShader in CI.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
  });
  await page.goto(await smallScene());
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  expect(await page.evaluate(() => globalThis.physarum?.settings.strains.length)).toBe(2);
  await page.evaluate(() => globalThis.physarum?.onError?.(new Error('test failure')));
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('test failure');
  const reload = page.waitForEvent('load');
  await alert.getByRole('button', { name: 'Start fresh' }).click();
  await reload;
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  // The start scene has three strains; the shared link had two.
  expect(await page.evaluate(() => globalThis.physarum?.settings.strains.length)).toBe(3);
});
