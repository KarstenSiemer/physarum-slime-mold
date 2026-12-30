// Full power and the test of this computer (ADR 0124). `?bench=tiny` tests three small scenes (src/ui/bench/bench.ts).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { smallScene, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };
const running = (page: Page) =>
  page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
async function open(page: Page, query = '') {
  await page.goto((await smallScene({ resolution: 256 })).replace('/#', `/${query}#`));
  await running(page);
}
const power = (page: Page) => page.getByRole('checkbox', { name: 'Full power' });
const testButton = (page: Page) => page.getByRole('button', { name: 'Test this computer' });

test('Full power is off at first, stays after a reload, is in no link, and goes off with a lost device', async ({
  page,
}) => {
  await open(page);
  await expect(power(page)).not.toBeChecked();
  await expect(testButton(page)).toHaveCount(0);
  // The address follows the state after 400 ms, and the app writes the link of the test in its own words first.
  await page.waitForTimeout(800);
  const link = page.url();
  await power(page).check();
  await expect(testButton(page)).toBeVisible();
  expect(await page.evaluate(() => globalThis.physarum?.fullPower)).toBe(true);
  await page.getByRole('button', { name: 'About Full power' }).click();
  await expect(page.getByText('A link does not hold it.')).toBeVisible();
  await page.waitForTimeout(800);
  expect(page.url()).toBe(link);

  await page.reload();
  await running(page);
  await expect(power(page)).toBeChecked();
  expect(await page.evaluate(() => globalThis.physarum?.fullPower)).toBe(true);

  await page.evaluate(() => {
    const { backend } = globalThis.physarum as unknown as { backend: { gpu: { device: GPUDevice } } };
    backend.gpu.device.destroy();
  });
  await expect(page.getByRole('alert')).toContainText('Full power is off now. Reload the page');
  await page.reload();
  await running(page);
  await expect(power(page)).not.toBeChecked();
});

test('Full power holds a grid that the smaller memory did not, and gives it back', async ({ page }) => {
  const errors = watchErrors(page);
  // A budget of 32 MiB, and of 128 MiB with Full power.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
  });
  await page.goto(await smallScene({ lattice: [768, 512], speed: 30 }));
  await expect(page.getByRole('status').first()).toContainText('Without Full power the app cannot hold', LONG);
  await running(page);
  const grid = () => page.evaluate(() => [globalThis.physarum?.sim.width, globalThis.physarum?.sim.height]);
  expect(await grid()).not.toEqual([768, 512]);
  await power(page).check();
  await expect.poll(grid, LONG).toEqual([768, 512]);
  await power(page).uncheck();
  // The notice comes at once and goes after 7 s. On a slow runner of CI the new grid needs longer than that.
  await expect(page.getByRole('status').first()).toContainText('The scene runs on 512');
  // Not the shape of the screen, but the next smaller grid in its own shape.
  await expect.poll(grid, LONG).toEqual([512, 341]);
  expect(errors).toEqual([]);
});

test('the test of this computer gives a text to copy and brings the scene back', async ({ page, context }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, '?bench=tiny');
  // The picture of a circuit leaves room for the settings, and those are hidden during the test.
  await page.getByLabel('Preset').first().selectOption('stair-light');
  await page.waitForFunction(() => globalThis.physarum?.sim.width === 270 && globalThis.physarum.sim.step > 5);
  await page.evaluate(() => globalThis.physarum?.paint({ kind: 'food', from: [90, 60], to: [90, 60], radius: 6 }));
  await power(page).check();
  const state = () =>
    page.evaluate(() => {
      const e = globalThis.physarum;
      const [edits, settings] = [JSON.stringify(e?.envList()), JSON.stringify(e?.settings)];
      return { width: e?.sim.width, edits, settings, view: e?.view };
    });
  const before = await state();
  await testButton(page).click();
  await expect(page.getByRole('status').getByText('The test ran to its end.')).toBeVisible({ timeout: 240_000 });
  await expect(page.getByRole('table', { name: 'Times of this computer' }).getByRole('row')).toHaveCount(4);
  const copy = page.getByRole('button', { name: 'Copy result' });
  await expect(copy).toBeFocused();
  await copy.click();
  await expect(page.getByText('Copied')).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^Physarum, test of this computer\nApp \d/);
  expect(text).toContain('Closed rim, 128 × 64 cells, 9,830 agents');
  expect(text.match(/step: [\d.]+ \/ [\d.]+ \/ [\d.]+ ms/g)).toHaveLength(3);
  expect(await state()).toEqual(before);
  await running(page); // the loop goes on
  // A link without a scene has no scene card, whose heading comes before those of the strains.
  const axe = await new AxeBuilder({ page }).include('#settings').disableRules('heading-order').analyze();
  expect(axe.violations).toEqual([]);
  expect(errors).toEqual([]);
});
