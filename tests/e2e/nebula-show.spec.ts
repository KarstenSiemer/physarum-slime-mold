// The growing net of the Nebula in the show without end (ADR 0130). `?show=net` puts a small one between two small scenes
// (src/ui/show/show.ts). The tests wait for an entry, not for a time.
import { expect, test, type Page } from '@playwright/test';
import type { RimNebula } from '../../src/nebula/rim/rim';
import { smallScene, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };

/** What the page keeps from its start on: an entry can come and go between two looks of a test. */
interface Diary {
  came: string[];
  /** Every control, notice and error that showed. */
  seen: string[];
  /** The nets, by seed and colors. */
  nets: string[];
  /** The steps of the slime mold while a net showed. */
  steps: number[];
  /** Graphics devices that are not freed. */
  devices: number;
  /** The next device is refused. */
  refuse?: boolean;
}
const diary = (page: Page) =>
  page.addInitScript(() => {
    const kept: Diary = { came: [], seen: [], nets: [], steps: [], devices: 0 };
    Object.assign(globalThis, { diary: kept });
    const add = <T>(list: T[], x: T) => list.includes(x) || list.push(x);
    if ('gpu' in navigator) {
      const ask = Reflect.get(GPUAdapter.prototype, 'requestDevice');
      GPUAdapter.prototype.requestDevice = async function (o) {
        if (kept.refuse) throw new Error('made up');
        const device = await ask.call(this, o);
        kept.devices++;
        void device.lost.then(() => kept.devices--);
        return device;
      };
    }
    let dark = true;
    const look = () => {
      requestAnimationFrame(look);
      for (const el of document.querySelectorAll<HTMLElement>('.ui, .hint, .notice, .error'))
        if (el.checkVisibility() && el.innerText.trim()) add(kept.seen, el.innerText.trim());
      const { entry, phase } = document.querySelector<HTMLElement>('.show-layer')?.dataset ?? {};
      if (entry && dark && phase !== 'dark') kept.came.push(entry);
      dark = phase === 'dark' || !entry;
      const net = document.querySelector<HTMLElement>('.show-layer canvas');
      if (!net || dark) return;
      add(kept.nets, `${net.dataset.seed} ${net.dataset.palette}`);
      add(kept.steps, globalThis.physarum?.sim.step ?? -1);
    };
    requestAnimationFrame(look);
  });
const read = <T>(page: Page, what: (d: Diary) => T): Promise<T> =>
  page.evaluate<T>(`(${what.toString()})(globalThis.diary)`);
/**
 * Waits until these entries came out of the dark, and no other one between them. The next one can be there already.
 * After a lost device the address changes a moment before the page loads again: a look in that moment fails and does not
 * count.
 */
const came = async (page: Page, ...ids: string[]) => {
  const look = () =>
    read(page, (d) => d.came).then(
      (all) => all.slice(0, ids.length),
      () => undefined,
    );
  await expect.poll(look, LONG).toEqual(ids);
};
/**
 * Destroys the graphics device of the net as soon as there is one, in the same look: the small net is soon over. Returns the
 * speed of its camera.
 */
const loseNet = (page: Page) =>
  page.evaluate(async () => {
    while (!globalThis.nebula) await new Promise(requestAnimationFrame);
    const core = globalThis.nebula.core as RimNebula;
    (core as unknown as { device: GPUDevice }).device.destroy();
    return core.camera.speed;
  });
/** The brightest value on the screen in the middle of the page, 0 to 255. */
const brightest = async (page: Page) => {
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  const clip = { x: width / 4, y: height / 4, width: width / 2, height: height / 2 };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (png) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))]));
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
    ctx?.drawImage(image, 0, 0);
    const data = ctx?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray();
    return data.reduce((most, v, i) => (i % 4 < 3 ? Math.max(most, v) : most), 0);
  }, png);
};

test('the growing net has its turn in the show, over a slime mold that rests, and gives its memory back', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await diary(page);
  await page.setViewportSize({ width: 480, height: 270 });
  await page.goto((await smallScene({ resolution: 256, seed: 77 })).replace('/#', '/?show=net#'));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
  const layer = page.locator('.show-layer');
  await page.keyboard.press('p');
  await page.evaluate(() => {
    (globalThis as unknown as { diary: Diary }).diary.seen = []; // the controls before
  });
  // The net goes on by its own steps, and then the next scene comes.
  await came(page, 'closed-rim', 'growing-net', 'silk');
  await expect(layer.locator('canvas')).toHaveCount(0);
  expect(await read(page, (d) => d.steps.length)).toBe(1);
  await expect.poll(() => read(page, (d) => d.devices), LONG).toBe(1);

  // The next round has another one. Space holds it, with its name and the line that it is art.
  await page.keyboard.press('n');
  await page.waitForFunction(
    () => {
      const at = document.querySelector<HTMLElement>('.show-layer');
      // The page looks before each of its pictures, so the net cannot go by. From step 24 on it has its full light.
      if (at?.dataset.entry !== 'growing-net' || (globalThis.nebula?.clock ?? 0) < 32) return false;
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      return true;
    },
    undefined,
    LONG,
  );
  await expect(layer.locator('.scene-name')).toContainText('Growing net');
  await expect(layer.locator('.scene-name')).toContainText('Art, no simulation of a nebula or of a slime mold');
  const time = () => page.evaluate(() => globalThis.nebula?.time ?? -1);
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.paused)).toBe(true);
  const rests = await time();
  await expect.poll(() => brightest(page), LONG).toBeGreaterThan(60);
  expect(await time()).toBe(rests);
  expect(await read(page, (d) => new Set(d.nets.map((net) => net.split(' ')[1])).size)).toBe(2);
  expect(await read(page, (d) => new Set(d.nets.map((net) => net.split(' ')[0])).size)).toBe(2);
  expect(new URL(page.url()).hash).toBe('#show');
  expect(await read(page, (d) => d.seen)).toEqual([]);

  // Space goes on. Back leads out of the show, also in the middle of the net, to the scene of the user.
  await page.keyboard.press(' ');
  await page.goBack();
  await expect(layer).toHaveCount(0);
  await page.waitForFunction(() => globalThis.physarum?.settings.seed === 77, undefined, LONG);
  const step = await page.evaluate(() => globalThis.physarum?.sim.step ?? 0);
  await page.waitForFunction((s) => (globalThis.physarum?.sim.step ?? 0) > s + 3, step, LONG);
  expect(await page.evaluate(() => globalThis.nebula)).toBeUndefined();
  await expect.poll(() => read(page, (d) => d.devices), LONG).toBe(1);
  expect(errors).toEqual([]);
});

test('without the code or a graphics device for the net the show goes on, and says nothing', async ({ page }) => {
  test.setTimeout(480_000);
  await diary(page);
  await page.setViewportSize({ width: 240, height: 135 });
  // The files of the Nebula do not come.
  let file = '';
  await page.route(/\/assets\/stage[^/]*\.js/, (route) => ((file = route.request().url()), route.abort()));
  await page.goto('/?show=net#show');
  await came(page, 'closed-rim', 'silk');
  expect(file).not.toBe('');
  // They come later, but no second device: the net leaves its turn from the dark.
  await page.unroute(/\/assets\/stage[^/]*\.js/);
  await page.evaluate(() => {
    (globalThis as unknown as { diary: Diary }).diary.refuse = true;
  });
  await page.evaluate((url) => import(url), file); // so the net does not miss its turn on a slow runner
  const left = page.waitForEvent('console', {
    predicate: (m) => m.text().includes('leaves the entry growing-net'),
    ...LONG,
  });
  await page.keyboard.press('n');
  await came(page, 'closed-rim', 'silk', 'closed-rim');
  await left;
  await came(page, 'closed-rim', 'silk', 'closed-rim', 'silk');
  // With a device again it has its turn.
  await page.evaluate(() => {
    (globalThis as unknown as { diary: Diary }).diary.refuse = false;
  });
  await page.keyboard.press('n');
  await came(page, 'closed-rim', 'silk', 'closed-rim', 'silk', 'closed-rim', 'growing-net', 'silk');
  expect(await read(page, (d) => d.seen)).toEqual([]);

  // A lost device of the net loads the page again with the next entry, and the net has the blame.
  await page.goto('/favicon.svg');
  await page.goto('/?show=net#show&from=growing-net');
  expect(await loseNet(page)).toBe(1);
  await expect(page).toHaveURL(/from=silk$/, LONG);
  await came(page, 'silk');
  expect(await page.evaluate(() => sessionStorage.getItem('physarum.show'))).toContain('"ran":{"growing-net":1}');
  expect(await read(page, (d) => d.seen)).toEqual([]);

  // The second loss waits longer. Who ends the show meanwhile has the slime mold back, without an error. Without the slow
  // camera the net stays before it.
  await page.goto('/favicon.svg');
  await page.evaluate(() => {
    localStorage.setItem('physarum.full-power', 'on');
  });
  await page.goto('/?show=net#show&camera=off&from=growing-net');
  expect(await loseNet(page)).toBe(0);
  await expect(page.getByText('The show goes on in a moment.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.notice')).toContainText('Full power is off now.');
  const step = await page.evaluate(() => globalThis.physarum?.sim.step ?? 0);
  await page.waitForFunction((s) => (globalThis.physarum?.sim.step ?? 0) > s + 3, step, LONG);
  await expect(page.locator('.error')).toHaveCount(0);

  // With WebGL2 there is no net.
  await page.goto('/favicon.svg');
  await page.goto('/?show=net&backend=webgl2#show');
  await came(page, 'closed-rim', 'silk');
});
