// The view Nebula (ADR 0120). `?nebula=tiny` makes it small enough for SwiftShader in CI (src/nebula/sizes.ts), and
// each wait is for steps of a simulation, not for a time.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { decodeLink } from '../../src/model/url';
import { smallScene, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };

const slime = (page: Page) =>
  page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    return { step: e.sim.step, frames: e.frames, paused: e.paused, settings: JSON.stringify(e.settings) };
  });
const slimeReaches = (page: Page, step: number) =>
  page.waitForFunction((s) => (globalThis.physarum?.sim.step ?? 0) > s, step, LONG);
/** The nebula has run for so many seconds of its own time. */
const nebulaReaches = (page: Page, seconds: number) =>
  page.waitForFunction((s) => (globalThis.nebula?.time ?? 0) > s, seconds, LONG);

test('Nebula opens and explains itself, while the slime mold rests and then goes on', async ({ page }) => {
  const errors = watchErrors(page);
  const scene = await smallScene();
  await page.goto(scene.replace('/#', '/?nebula=tiny#'));
  await slimeReaches(page, 5);
  const button = page.getByRole('button', { name: 'Nebula', exact: true });
  await button.click();
  const view = page.getByRole('dialog', { name: 'Nebula' });
  await expect(view.getByText('Art, no simulation of a real nebula', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe('#nebula');
  await nebulaReaches(page, 0.1);
  const before = await slime(page);

  // On a large screen the explanation is open; the button closes and opens it.
  const text = view.getByRole('region', { name: 'What is this?' });
  await expect(text).toContainText(/chance to turn = d1s \/ \(d0s \+\s+d1s\)/);
  await expect(text).toContainText('32 of 33 cases (97 %)');
  const axe = await new AxeBuilder({ page }).include('dialog[open]').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  await view.getByRole('button', { name: 'What is this?' }).click();
  await expect(text).toBeHidden();

  // Another seed makes another web, and Space pauses it.
  const knot = () => page.evaluate(() => JSON.stringify(globalThis.nebula?.web.knots[0]?.p));
  const first = await knot();
  await page.keyboard.press('n');
  await expect.poll(knot).not.toBe(first);
  await nebulaReaches(page, 0.1);
  await page.getByLabel(/^Nebula\. Glowing threads/).focus();
  await page.keyboard.press(' ');
  await expect(view.getByRole('button', { name: 'Play' })).toBeVisible();

  // No step and no picture of the slime mold meanwhile; then it goes on as before.
  expect(await slime(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(view).toBeHidden();
  await expect(button).toBeFocused();
  await slimeReaches(page, before.step + 3);
  const { paused, settings } = await slime(page);
  expect({ paused, settings }).toEqual({ paused: before.paused, settings: before.settings });
  expect(await page.evaluate(() => globalThis.nebula)).toBeUndefined();
  // The address holds the same scene. The app may have written it anew, and the browser packs a link in other bytes
  // than Node does: compare what the link says.
  const linked = async (address: string) => (await decodeLink(new URL(address).hash.slice(1)))?.settings;
  expect(await linked(page.url())).toEqual(await linked(`http://localhost${scene}`));
  expect(errors).toEqual([]);

  // Forward opens it again. A lost device says so and does not stop the slime mold, which has a device of its own.
  await page.goForward();
  await nebulaReaches(page, 0.05);
  await page.evaluate(() => {
    (globalThis.nebula as unknown as { device: GPUDevice }).device.destroy();
  });
  await expect(view.getByRole('alert')).toContainText('lost the graphics device');
  const { step } = await slime(page);
  await view.getByRole('button', { name: 'Close' }).click();
  await slimeReaches(page, step + 3);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an address opens Nebula, and back closes it', async ({ page }) => {
  // A small device memory keeps the start scene small on SwiftShader in CI.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
  });
  await page.goto('/?nebula=tiny#nebula');
  const view = page.getByRole('dialog', { name: 'Nebula' });
  await nebulaReaches(page, 0.05);
  await view.getByRole('button', { name: 'Close' }).click();
  await expect(view).toBeHidden();
  await slimeReaches(page, 3);
  // The address is the link of the scene again.
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#s=/);

  await page.getByRole('button', { name: 'Nebula', exact: true }).click();
  await nebulaReaches(page, 0.05);
  await page.goBack();
  await expect(view).toBeHidden();
  await slimeReaches(page, (await slime(page)).step + 2);
});

test('Nebula says that it needs WebGPU, and the slime mold goes on with WebGL2', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto((await smallScene()).replace('/#', '/?backend=webgl2#'));
  await slimeReaches(page, 2);
  await page.getByRole('button', { name: 'Nebula', exact: true }).click();
  const view = page.getByRole('dialog', { name: 'Nebula' });
  await expect(view.getByRole('alert')).toContainText('The nebula needs WebGPU');
  const { step } = await slime(page);
  await view.getByRole('button', { name: 'Close' }).click();
  await expect(view).toBeHidden();
  await slimeReaches(page, step + 2);
  expect(errors).toEqual([]);
});
