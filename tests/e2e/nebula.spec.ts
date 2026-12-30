// The view Nebula with its two kinds (ADR 0120, ADR 0127). `?nebula=tiny` makes both small enough for SwiftShader in CI
// (src/nebula/kinds.ts), and each wait is for steps of a simulation, not for a time.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { decodeLink } from '../../src/model/url';
import type { RimNebula } from '../../src/nebula/rim/rim';
import { saved, smallScene, standIns, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };

const slime = (page: Page) =>
  page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    return { step: e.sim.step, frames: e.frames, paused: e.paused, settings: JSON.stringify(e.settings) };
  });
const slimeReaches = (page: Page, step: number) =>
  page.waitForFunction((s) => (globalThis.physarum?.sim.step ?? 0) > s, step, LONG);
const NOTHING = 'Art, no simulation of a nebula or of a slime mold';
/** The nebula has run for so many seconds of its own time. */
const nebulaReaches = (page: Page, seconds: number) =>
  page.waitForFunction((s) => (globalThis.nebula?.time ?? 0) > s, seconds, LONG);

test('Nebula opens and explains itself, while the slime mold rests and then goes on', async ({ page }) => {
  const errors = watchErrors(page);
  // For the part about a slow graphics card: the news that a picture is ready comes later.
  await page.addInitScript(() => {
    const done = Reflect.get(GPUQueue.prototype, 'onSubmittedWorkDone');
    GPUQueue.prototype.onSubmittedWorkDone = async function () {
      await done.call(this);
      if ('slowCard' in globalThis) await new Promise((resolve) => setTimeout(resolve, 70));
    };
  });
  const scene = await smallScene();
  await page.goto(scene.replace('/#', '/?nebula=tiny#'));
  await slimeReaches(page, 5);
  const button = page.getByRole('button', { name: 'Nebula', exact: true });
  await button.click();
  const view = page.getByRole('dialog', { name: 'Nebula' });
  await expect(view.getByText(NOTHING, { exact: true })).toBeVisible();
  // The address names what shows, so a reload and a copied link bring the same.
  await expect.poll(() => page.evaluate(() => location.hash)).toBe('#nebula=growing,9');
  await nebulaReaches(page, 0.1);
  const before = await slime(page);

  // On a large screen the explanation is open; the button closes and opens it.
  const text = view.getByRole('region', { name: 'What is this?' });
  await expect(text).toContainText('35,000 agents start as a small ball');
  await text.getByText('More exactly').click();
  await expect(text).toContainText('4 cells away on thin trail, and up to 34 on thick trail');
  const axe = await new AxeBuilder({ page }).include('dialog[open]').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  await view.getByRole('button', { name: 'What is this?' }).click();
  await expect(text).toBeHidden();

  // H hides every control for a film of the screen, and Escape brings them back before it closes the view (ADR 0123).
  await page.keyboard.press('h');
  await expect(view.getByText(NOTHING, { exact: true })).toBeHidden();
  await expect(view.getByRole('button', { name: 'New nebula' })).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(view.getByRole('button', { name: 'New nebula' })).toBeVisible();

  // Another seed makes another nebula, and the address keeps it. After a click on a control the keys still reach the
  // view: Space pauses it.
  const runs = () => page.evaluate(() => (globalThis.nebula?.core as { runs?: number }).runs);
  const first = (await runs()) ?? 0;
  await page.keyboard.press('n');
  await expect.poll(runs, LONG).toBe(first + 1);
  expect(await page.evaluate(() => location.hash)).toMatch(/^#nebula=growing,[1-9]\d*$/);
  await nebulaReaches(page, 0.1);
  await view.getByRole('button', { name: 'Ember' }).click();
  await expect(view.getByRole('button', { name: 'Ember' })).toHaveAttribute('aria-pressed', 'true');
  await view.getByRole('combobox', { name: 'Speed' }).selectOption('2');
  const settings3d = () =>
    page.evaluate(() => {
      const { settings } = globalThis.nebula?.core as RimNebula;
      return [settings.pace, settings.look.colors[0]];
    });
  expect(await settings3d()).toEqual([60, [0.2, 0.015, 0.1]]);

  // The picture gets softer when pictures come late, and a person can take that back.
  const width = () => view.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width);
  await page.evaluate(() => Object.assign(globalThis, { slowCard: true }));
  await view.getByRole('button', { name: 'Sharp again' }).waitFor(LONG);
  const small = await width();
  await page.evaluate(() => Reflect.deleteProperty(globalThis, 'slowCard'));
  await view.getByRole('button', { name: 'Sharp again' }).click();
  await expect.poll(width, LONG).toBeGreaterThan(1.2 * small);
  const saved = page.waitForEvent('download', LONG);
  await view.getByRole('button', { name: 'Save PNG' }).click();
  expect((await saved).suggestedFilename()).toBe(
    `nebula-${(await page.evaluate(() => location.hash)).slice(8).replace(',', '-')}.png`,
  );
  await expect(view.getByRole('button', { name: 'Save PNG' })).toBeEnabled(LONG);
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
    (globalThis.nebula?.core as unknown as { device: GPUDevice }).device.destroy();
  });
  await expect(view.getByRole('alert')).toContainText('lost the graphics device', LONG);
  const { step } = await slime(page);
  await view.getByRole('button', { name: 'Close' }).click();
  await slimeReaches(page, step + 3);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('an address opens its kind of Nebula, a click the other one, and back closes it', async ({ page }) => {
  // A small device memory keeps the start scene small on SwiftShader in CI.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
    // A driver that refuses one shader of the growing net.
    const make = Reflect.get(GPUDevice.prototype, 'createShaderModule');
    GPUDevice.prototype.createShaderModule = function (d) {
      return make.call(this, 'refuses' in globalThis && d.label === 'rim rays' ? { ...d, code: 'no' } : d);
    };
  });
  // An address from before the second kind: the star web of its seed.
  await page.goto('/?nebula=tiny#nebula=42');
  const view = page.getByRole('dialog', { name: 'Nebula' });
  await nebulaReaches(page, 0.05);
  const now = () => page.evaluate(() => [globalThis.nebula?.kind, location.hash]);
  expect(await now()).toEqual(['stars', '#nebula=42']);
  await expect(view.getByText('Art, no simulation of a real nebula', { exact: true })).toBeVisible();
  const text = view.getByRole('region', { name: 'What is this?' });
  await expect(text).toContainText(/chance to turn = d1s \/ \(d0s \+\s+d1s\)/);
  await expect(text).toContainText('32 of 33 cases (97 %)');

  // When one kind fails, a click tries again or opens the other one.
  await page.evaluate(() => Object.assign(globalThis, { refuses: true }));
  await view.getByRole('button', { name: 'Growing net' }).click();
  await expect(view.getByRole('alert')).toContainText('Choose a kind of nebula to try again', LONG);
  await page.evaluate(() => Reflect.deleteProperty(globalThis, 'refuses'));

  // The other kind takes the seed, and an address put in while the view is open brings its own.
  await view.getByRole('button', { name: 'Growing net' }).click();
  await expect.poll(now, LONG).toEqual(['growing', '#nebula=growing,42']);
  await page.evaluate(() => (location.hash = '#nebula=stars,7'));
  await expect.poll(now, LONG).toEqual(['stars', '#nebula=stars,7']);
  await page.goBack();
  await expect.poll(now, LONG).toEqual(['growing', '#nebula=growing,42']);
  await nebulaReaches(page, 0.05);
  await view.getByRole('button', { name: 'Close' }).click();
  await expect(view).toBeHidden();
  await slimeReaches(page, 3);
  // The address is the link of the scene again.
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#s=/);

  // The kind of an address counts as the last one.
  await page.goto('/?nebula=tiny#nebula=stars,7');
  await nebulaReaches(page, 0.05);
  await view.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Nebula', exact: true }).click();
  await nebulaReaches(page, 0.05);
  expect(await now()).toEqual(['stars', '#nebula=stars,21']);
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
          if (!/^(nebula|rim) /.test(d.label ?? '')) return made;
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
  for (const name of ['Star web', 'Growing net', 'Star web', 'Growing net'])
    await view.getByRole('button', { name }).click();
  await view.getByRole('combobox', { name: 'Agents' }).evaluate((select: HTMLSelectElement) => {
    for (const value of ['280000', '35000', '280000', '35000']) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await nebulaReaches(page, 0.05);
  expect(await live()).toBe(one);
  expect(await page.evaluate(() => globalThis.nebula?.agents)).toBe(35_000);
  await page.keyboard.press('Escape');
  await expect(view).toBeHidden();
  expect(await live()).toBe(0);

  // With reduced motion the grown nebula comes first. Closed before it is there, the view starts no frame loop.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (let i = 0; i < 2; i++) {
    await button.click();
    await expect(view).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(view).toBeHidden();
  }
  await expect.poll(live, LONG).toBe(0);
  expect(await loops()).toBe(before);

  // Finished, it stands still until Play, and also then the camera does not move by itself.
  await button.click();
  await view.getByRole('button', { name: 'Play' }).click(LONG);
  expect(await page.evaluate(() => (globalThis.nebula?.camera as { speed?: number }).speed)).toBe(0);
  const time = await page.evaluate(() => globalThis.nebula?.time ?? 0);
  await nebulaReaches(page, time + 0.05);

  // A browser that cannot save a film says why, and offers no export.
  await page.evaluate(() => Reflect.deleteProperty(globalThis, 'showSaveFilePicker'));
  await page.keyboard.press('v');
  const card = view.getByRole('region', { name: 'Video' });
  await expect(card.getByText('This browser cannot save a film.')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Export video' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Video exports a film of the nebula, and the page and its address wait for the end', async ({ page, context }) => {
  // Four films and six starts: 33 s with software graphics on a fast computer, and a slow runner of CI needs eight times that.
  test.setTimeout(420_000);
  const errors = watchErrors(page);
  await standIns(page, true);
  // The dialog of the browser stays open until the test answers it, or closes it.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
    const g = globalThis as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const pick = g.showSaveFilePicker;
    g.showSaveFilePicker = async (options) => {
      const { type } = await new Promise<Event>((done) => {
        for (const name of ['answer', 'cancel']) document.addEventListener(name, done, { once: true });
      });
      if (type === 'cancel') throw new DOMException('closed', 'AbortError');
      return pick?.(options);
    };
  });
  const answer = () => page.evaluate(() => document.dispatchEvent(new Event('answer')));
  await page.goto((await smallScene()).replace('/#', '/?nebula=tiny&film=tiny#'));
  await slimeReaches(page, 5);
  // The card of the scenes stays open behind the view.
  await page.keyboard.press('v');
  await expect(page.getByRole('region', { name: 'Video' })).toBeVisible();
  await page.getByRole('button', { name: 'Nebula', exact: true }).click();
  await nebulaReaches(page, 0.05);
  const view = page.getByRole('dialog', { name: 'Nebula' });
  const card = view.getByRole('region', { name: 'Video' });

  // The key and Escape open and close the card, not the view.
  await page.keyboard.press('v');
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await view.getByRole('button', { name: 'Video' }).click();
  await expect(card).toContainText('60 pictures per second, seed 9, colors Nebula');
  await expect(card).toContainText('on this computer, longer if it does other work', LONG);
  await expect(card.getByRole('spinbutton', { name: 'Length in minutes' })).toBeVisible();
  // 12 pictures show no flight, and the card says so.
  await expect(card).toContainText('This film ends before the camera is inside.');
  const axe = await new AxeBuilder({ page }).include('dialog[open]').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  // From the beginning. Escape, a key and another address change nothing before the end.
  await card.getByRole('button', { name: 'Export video' }).click();
  await expect(card).toContainText('Choose a place for the file.');
  await expect(view.getByRole('button', { name: 'Close' })).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.evaluate(() => (location.hash = '#nebula=growing,7'));
  await answer();
  const said = card.getByText(/^Saved: 0\.2 s, /);
  await expect(said).toBeVisible(LONG);
  const file = await saved(page);
  expect([file.name, file.head]).toEqual(['nebula-growing-seed9-35k-tiny.mp4', 'ftyp']);
  expect(await page.evaluate(() => (globalThis as unknown as { filmLight: number[] }).filmLight)).toHaveLength(12);
  const youTube = card.getByRole('button', { name: 'Copy text and open YouTube' });
  await expect(youTube).toBeFocused();
  await expect(said).toBeInViewport({ ratio: 1 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await card.getByRole('button', { name: 'Copy text only' }).click();
  await expect(card.getByText('Copied', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^Growing net, a nebula of 35,000 small agents\nArt, [^]*\nSeed 9, [^]*#nebula=growing,9$/,
  );
  // The nebula starts again, now with the seed of the address.
  await expect(card).toContainText('seed 7', LONG);
  await nebulaReaches(page, 0.05);

  // The dialog closed without a place: the focus goes to the button, not to the text of the last film.
  const button = card.getByRole('button', { name: 'Export video' });
  await button.click();
  await page.evaluate(() => document.dispatchEvent(new Event('cancel')));
  await expect(button).toBeFocused();

  // From now: the nebula of the page goes on after the film, in the size of the page.
  const now = () =>
    page.evaluate(() => {
      const { core } = globalThis.nebula ?? {};
      return [(core as { runs?: number }).runs, (core as { gone?: boolean }).gone];
    });
  const width = () => view.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width);
  const before = await now();
  await card.getByLabel('From now').check();
  await card.getByRole('button', { name: 'Export video' }).click();
  const clock = await page.evaluate(() => globalThis.nebula?.clock ?? 0);
  await answer();
  await expect(said).toBeVisible(LONG);
  expect((await saved(page)).name).toBe('nebula-growing-seed7-35k-from-now-tiny.mp4');
  expect(await now()).toEqual(before);
  // Not that of the film. A slow graphics card can have made the picture smaller meanwhile.
  expect(await width()).not.toBe(320);
  // 11 times the way between two pictures, half a step.
  expect(await page.evaluate(() => globalThis.nebula?.clock ?? 0)).toBeGreaterThanOrEqual(clock + 5.4);
  expect(errors).toEqual([]);

  // A lost graphics card ends the film, and a click on a kind starts the view again.
  await card.getByRole('button', { name: 'Export video' }).click();
  await page.evaluate(() => {
    (globalThis.nebula?.core as unknown as { device: GPUDevice }).device.destroy();
  });
  await answer();
  await expect(card).toContainText('The graphics card stopped.', LONG);
  await expect(view.getByRole('alert')).toContainText('lost the graphics device');
  await expect(card.getByRole('button', { name: 'Export video' })).toBeDisabled();
  // The card closes all the same.
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(view).toBeVisible();
  await view.getByRole('button', { name: 'Star web' }).click();
  await nebulaReaches(page, 0.05);
  await page.keyboard.press('v');
  await expect(card).toContainText('on this computer, longer if it does other work', LONG);

  // Back to the scene during a film: the view closes at its end, and the page says what became of the film.
  await button.click();
  await page.evaluate(() => {
    history.go(-2); // before it lies the entry with the seed 9
  });
  await answer();
  await expect(view).toBeHidden(LONG);
  await expect(page.getByText(/^Saved: 0\.2 s, /)).toBeVisible();
});
