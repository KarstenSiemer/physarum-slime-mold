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

  // H hides every control for a film of the screen, and Escape brings them back before it closes the view (ADR 0123).
  await page.keyboard.press('h');
  await expect(view.getByText('Art, no simulation of a real nebula', { exact: true })).toBeHidden();
  await expect(view.getByRole('button', { name: 'New nebula' })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(view.getByRole('button', { name: 'New nebula' })).toBeVisible();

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

test('Nebula says when its code does not load, and one Back closes it after a double click', async ({ page }) => {
  await page.goto((await smallScene()).replace('/#', '/?nebula=tiny#'));
  await slimeReaches(page, 3);
  const button = page.getByRole('button', { name: 'Nebula', exact: true });
  const view = page.getByRole('dialog', { name: 'Nebula' });
  const css = /Nebula-[^/]*\.css$/;
  await page.route(css, (route) => route.abort());
  await button.click();
  await expect(page.getByText('The nebula could not be loaded.')).toBeVisible();
  await slimeReaches(page, (await slime(page)).step + 3);
  await page.unroute(css);

  // While the code loads, the slime mold goes on, and Escape ends the wait.
  let go: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (go = resolve));
  await page.route(css, async (route) => {
    await held;
    await route.continue();
  });
  const entries = await page.evaluate(() => history.length);
  await button.dblclick();
  const loading = page.getByRole('button', { name: 'Loading…' });
  await expect(loading).toBeVisible();
  await slimeReaches(page, (await slime(page)).step + 3);
  await page.keyboard.press('Escape');
  await expect(loading).toBeHidden();
  await button.dblclick();
  go();
  await nebulaReaches(page, 0.05);
  // The ended try left an entry ahead, and the new one takes its place. A second new one would make the history longer.
  expect(await page.evaluate(() => history.length)).toBe(entries);
  const old = await view.elementHandle();
  await page.goBack();
  await expect(view).toBeHidden();

  // Forward at once. The dialog that has just closed says so late, and must not close the new view.
  await page.goForward();
  await nebulaReaches(page, 0.05);
  await old.evaluate((dialog) => dialog.dispatchEvent(new Event('close')));
  await nebulaReaches(page, 0.1);
  await expect(view).toBeVisible();

  // A link put into the address while the view is open opens its scene.
  const other = (await smallScene({ showScent: true })).slice(1);
  await page.evaluate((hash) => (location.hash = hash), other);
  await page.waitForFunction(() => globalThis.physarum?.settings.showScent, undefined, LONG);
  await expect(view).toBeHidden();
});

test('quick choices and an early close leave nothing of Nebula behind', async ({ page }) => {
  const errors = watchErrors(page);
  // Counts the live buffers and textures of the view, and the frame loops.
  await page.addInitScript(() => {
    const live = new Set<object>();
    const counts = { live, frames: 0 };
    Object.assign(globalThis, { counts });
    for (const name of ['createBuffer', 'createTexture'] as const) {
      const create = Reflect.get(GPUDevice.prototype, name) as (d: { label?: string }) => GPUBuffer | GPUTexture;
      Object.assign(GPUDevice.prototype, {
        [name](this: GPUDevice, d: { label?: string }) {
          const made = create.call(this, d);
          if (!d.label?.startsWith('nebula')) return made;
          live.add(made);
          const destroy = made.destroy.bind(made);
          made.destroy = () => {
            live.delete(made);
            destroy();
          };
          return made;
        },
      });
    }
    const request = requestAnimationFrame;
    globalThis.requestAnimationFrame = (f) => {
      counts.frames++;
      return request(f);
    };
  });
  const live = () => page.evaluate(() => (globalThis as unknown as { counts: { live: Set<object> } }).counts.live.size);
  /** Frame loops of the page: calls per picture, without the one of this function. */
  const loops = () =>
    page.evaluate(async () => {
      const { counts } = globalThis as unknown as { counts: { frames: number } };
      const picture = () => new Promise((resolve) => requestAnimationFrame(resolve));
      await picture();
      const from = counts.frames;
      for (let i = 0; i < 20; i++) await picture();
      return Math.round((counts.frames - from) / 20) - 1;
    });

  await page.goto((await smallScene()).replace('/#', '/?nebula=tiny#'));
  await slimeReaches(page, 3);
  const before = await loops();
  const button = page.getByRole('button', { name: 'Nebula', exact: true });
  const view = page.getByRole('dialog', { name: 'Nebula' });
  await button.click();
  await nebulaReaches(page, 0.05);
  const one = await live();
  expect(one).toBeGreaterThan(20);
  await view.getByRole('combobox').evaluate((select: HTMLSelectElement) => {
    for (const value of ['350000', '20000', '350000', '20000']) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await nebulaReaches(page, 0.05);
  expect(await live()).toBe(one);
  expect(await page.evaluate(() => globalThis.nebula?.settings.agents)).toBe(20_000);
  await page.keyboard.press('Escape');
  await expect(view).toBeHidden();
  expect(await live()).toBe(0);

  // With reduced motion the finished web comes first. Closed before it is there, the view starts no frame loop.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (let i = 0; i < 2; i++) {
    await button.click();
    await expect(view).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(view).toBeHidden();
  }
  await expect.poll(live).toBe(0);
  expect(await loops()).toBe(before);

  // Finished, it stands still until Play.
  await button.click();
  await view.getByRole('button', { name: 'Play' }).click(LONG);
  const time = await page.evaluate(() => globalThis.nebula?.time ?? 0);
  await nebulaReaches(page, time + 0.05);
  expect(errors).toEqual([]);
});
