// The show without end (ADR 0126). `?show=tiny` gives it small grids and short scenes (src/ui/show/show.ts). The
// tests wait for a scene, not for a time.
import { expect, test, type Page } from '@playwright/test';
import { smallScene, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };
const APP = '/?show=tiny';

const controls = (page: Page) => page.locator('.ui').filter({ visible: true });
const past = (page: Page) => page.evaluate(() => history.length);

/** What the page keeps for the tests, from its start on: a scene can come and go between two looks of a test. */
interface Diary {
  /** The scenes that came out of the dark, in their order. */
  came: string[];
  /** Every control and every text of the app that showed. */
  seen: Set<string>;
  /** The different lights on the ground of the circuit. */
  lights: Set<string>;
  /** The names over the circuit that showed. */
  names: Set<string>;
  /** The zooms of the camera, and the speeds of the run in steps per second. */
  zooms: Set<number>;
  paces: Set<number | undefined>;
  /** How often the brightness jumped to its level, in this page. */
  settled: number;
}
const diary = (page: Page) =>
  page.addInitScript(() => {
    const kept: Diary = {
      came: [],
      seen: new Set(),
      lights: new Set(),
      names: new Set(),
      zooms: new Set(),
      paces: new Set(),
      settled: 0,
    };
    let known: typeof globalThis.physarum;
    Object.assign(globalThis, { diary: kept });
    let dark = true;
    const look = () => {
      requestAnimationFrame(look);
      const layer = document.querySelector<HTMLElement>('.show-layer');
      for (const el of document.querySelectorAll<HTMLElement>('.ui, .hint, .notice, .error, .wait'))
        if (el.checkVisibility() && el.innerText.trim()) kept.seen.add(el.innerText.trim());
      const { entry, phase } = layer?.dataset ?? {};
      if (entry && dark && phase !== 'dark') kept.came.push(entry);
      dark = phase === 'dark' || !entry;
      const e = globalThis.physarum;
      if (e && e !== known) {
        known = e;
        const settle = e.settle.bind(e);
        e.settle = () => (kept.settled++, settle());
      }
      if (!e || !entry || dark || e.busy) return;
      kept.paces.add(e.pace);
      kept.zooms.add(Number((e.fittedView().scale / e.view.scale).toFixed(5)));
      if (entry !== 'two-of-three') return;
      kept.lights.add(JSON.stringify(e.envList().filter((x) => x.kind === 'light')));
      for (const el of document.querySelectorAll<HTMLElement>('.circuit .names'))
        if (el.checkVisibility()) kept.names.add(el.innerText.trim());
    };
    requestAnimationFrame(look);
  });
const read = <T>(page: Page, what: (d: Diary) => T): Promise<T> =>
  page.evaluate<T>(`(${what.toString()})(globalThis.diary)`);
/** Waits until these scenes came out of the dark, and no other one. */
const came = async (page: Page, ...ids: string[]) => {
  await expect.poll(() => read(page, (d) => d.came), LONG).toEqual(ids);
};

test('#show plays one scene after another without a control, and keeps its address', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await diary(page);
  // So small that the grids are sharper than they must be: the camera has room to move.
  await page.setViewportSize({ width: 240, height: 135 });
  await page.goto(`${APP}#show`);
  // The first two go on by their steps, the last one with the key N. Then comes the first one again.
  await came(page, 'closed-rim', 'two-of-three', 'tokyo');
  await expect(page.locator('.scene-name')).toHaveText('Tokyo rail network');
  const length = await past(page);
  await page.keyboard.press('n');
  await came(page, 'closed-rim', 'two-of-three', 'tokyo', 'closed-rim');
  expect(new URL(page.url()).hash).toBe('#show');
  expect(await past(page)).toBe(length);
  expect(await read(page, (d) => [...d.seen])).toEqual([]);
  // The switches of the circuit turned, with their names. The camera moved, at the speed of the entries.
  expect(await read(page, (d) => d.lights.size)).toBeGreaterThan(1);
  expect(await read(page, (d) => d.names.size)).toBeGreaterThan(0);
  expect(await read(page, (d) => d.zooms.size)).toBeGreaterThan(3);
  expect(await read(page, (d) => [...d.paces])).toEqual([60]);
  // Each scene waited until its brightness was settled.
  expect(await read(page, (d) => d.settled)).toBe(4);

  // A run that the engine starts again, as it does for want of memory, goes back into the dark first.
  await page.keyboard.press('n');
  await expect.poll(() => read(page, (d) => d.came.slice(4)), LONG).toEqual(['two-of-three', 'tokyo']);
  await page.evaluate(() => globalThis.physarum?.reset());
  await expect.poll(() => read(page, (d) => d.came.slice(4)), LONG).toEqual(['two-of-three', 'tokyo', 'tokyo']);

  // Escape ends it: the controls come back, the scene stays, and the address is the link of the scene.
  await page.keyboard.press('Escape');
  await expect(page.locator('.show-layer')).toHaveCount(0);
  await expect(controls(page)).not.toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#s=/);
  expect(await past(page)).toBe(length);
  expect(errors).toEqual([]);
});

test('a lost graphics device leads to the next scene; the names can be off, the credit of the map stays', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await diary(page);
  await page.goto(`${APP}#show&names=off&from=two-of-three`);
  await came(page, 'two-of-three');
  await expect(page.locator('.scene-name')).toHaveCount(0);
  await expect(page.locator('.names').filter({ visible: true })).toHaveCount(0);
  const length = await past(page);
  const loaded = page.waitForEvent('load', LONG);
  await page.evaluate(() => {
    const { backend } = globalThis.physarum as unknown as { backend: { gpu?: { device: GPUDevice } } };
    backend.gpu?.device.destroy();
  });
  await expect(page.locator('.wait')).toBeVisible();
  // One look: the page is gone in 3 s.
  expect(await read(page, (d) => [...d.seen])).toEqual(['The show goes on in a moment.']);
  await loaded;
  await came(page, 'tokyo');
  expect(new URL(page.url()).hash).toBe('#show&names=off&from=tokyo');
  expect(await past(page)).toBe(length);
  await expect(page.locator('.credit')).toBeVisible();
  await expect(page.locator('.rails')).toHaveCount(0); // the entry asks for none
  // Space rests the run.
  await page.keyboard.press(' ');
  const step = () => page.evaluate(() => globalThis.physarum?.sim.step);
  const rests = await step();
  await page.waitForTimeout(300);
  expect(await step()).toBe(rests);
});

test('P starts the show from the app, and Back brings the scene of the user back', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await diary(page);
  await page.goto((await smallScene({ resolution: 256, seed: 77 })).replace('/#', `${APP}#`));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
  await page.keyboard.press('p');
  await expect.poll(() => read(page, (d) => d.came[0]), LONG).toBe('closed-rim');
  await expect(controls(page)).toHaveCount(0);
  expect(new URL(page.url()).hash).toBe('#show');
  await page.goBack();
  await expect(page.locator('.show-layer')).toHaveCount(0);
  expect(await controls(page).count()).toBeGreaterThan(3);
  await page.waitForFunction(() => globalThis.physarum?.settings.seed === 77, undefined, LONG);
  expect(errors).toEqual([]);
});

test('the card Video starts the show, and copies its address for OBS', async ({ page, context }) => {
  test.setTimeout(300_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // No slow camera for a person who asked for less motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await diary(page);
  await page.goto((await smallScene({ resolution: 256 })).replace('/#', `${APP}#`));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
  await page.keyboard.press('v');
  const card = page.getByRole('region', { name: 'Video' });
  await card.getByLabel('Names of the scenes').uncheck();
  await card.getByRole('button', { name: 'Copy address for OBS' }).click();
  await expect(card.getByText(/^Copied\. In OBS/)).toBeVisible();
  const address = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(address).hash).toBe('#show&names=off');
  await card.getByRole('button', { name: 'Start the show' }).click();
  const layer = page.locator('.show-layer');
  await expect(layer).not.toHaveAttribute('data-phase', 'dark', LONG);
  await expect(card).toBeHidden();
  await expect(layer.locator('.scene-name')).toHaveCount(0);
  await page.setViewportSize({ width: 240, height: 135 });
  await expect.poll(() => read(page, (d) => d.came), LONG).toContain('two-of-three');
  expect(await read(page, (d) => [...d.zooms])).toEqual([1]);
  await page.keyboard.press('Escape');
  await expect(layer).toHaveCount(0);
});
