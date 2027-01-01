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
/**
 * `loseIn`: the page loses its graphics device as soon as this entry comes out of the dark. What showed on a page that
 * loads again stays in the storage of the tab.
 */
const diary = (page: Page, loseIn = '') =>
  page.addInitScript((loseIn) => {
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
    addEventListener('pagehide', () => {
      sessionStorage.setItem('seen', JSON.stringify([...kept.seen]));
    });
    let dark = true;
    const look = () => {
      requestAnimationFrame(look);
      const layer = document.querySelector<HTMLElement>('.show-layer');
      for (const el of document.querySelectorAll<HTMLElement>('.ui, .hint, .notice, .error, .wait'))
        if (el.checkVisibility() && el.innerText.trim()) kept.seen.add(el.innerText.trim());
      const { entry, phase } = layer?.dataset ?? {};
      if (entry && dark && phase !== 'dark') {
        kept.came.push(entry);
        const { backend } = (globalThis.physarum ?? {}) as { backend?: { gpu?: { device: GPUDevice } } };
        if (entry === loseIn) backend?.gpu?.device.destroy();
      }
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
  }, loseIn);
/** The graphics card says that its memory is full. */
const noMemory = () => {
  const { backend } = globalThis.physarum as unknown as {
    backend: { freeLook: () => boolean; onOutOfMemory: (message: string) => void };
  };
  backend.freeLook = () => false;
  backend.onOutOfMemory('test');
};
const cells = (page: Page) =>
  page.evaluate(() => (globalThis.physarum?.sim.width ?? 0) * (globalThis.physarum?.sim.height ?? 0));
/** What the show kept about the losses of this tab. */
const kept = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('physarum.show') ?? '{}') as Record<string, unknown>);
const read = <T>(page: Page, what: (d: Diary) => T): Promise<T> =>
  page.evaluate<T>(`(${what.toString()})(globalThis.diary)`);
/**
 * Waits until these scenes came out of the dark, and no other one. After a lost device the address changes a moment
 * before the page loads again: a look in that moment fails and does not count.
 */
const came = async (page: Page, ...ids: string[]) => {
  await expect.poll(() => read(page, (d) => d.came).catch(() => undefined), LONG).toEqual(ids);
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

  // Too little memory: the run starts again from the dark on the smaller grid. After a second time the next scene comes.
  const later = (...ids: string[]) => expect.poll(() => read(page, (d) => d.came.slice(4)), LONG).toEqual(ids);
  await page.keyboard.press('n');
  await later('two-of-three', 'tokyo');
  const large = await cells(page);
  await page.evaluate(noMemory);
  await later('two-of-three', 'tokyo', 'tokyo');
  const small = await cells(page);
  expect(small).toBeLessThan(large);
  await page.evaluate(() => globalThis.physarum?.reset());
  await later('two-of-three', 'tokyo', 'tokyo', 'closed-rim', 'two-of-three', 'tokyo');
  // The next round takes the grid that ran. N goes on also while the show rests.
  expect(await cells(page)).toBe(small);
  await page.keyboard.press(' ');
  await page.keyboard.press('n');
  await later('two-of-three', 'tokyo', 'tokyo', 'closed-rim', 'two-of-three', 'tokyo', 'closed-rim');

  // Escape ends it: the controls come back, the scene stays, and the address is the link of the scene.
  await page.keyboard.press('Escape');
  await expect(page.locator('.show-layer')).toHaveCount(0);
  await expect(controls(page)).not.toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#s=/);
  expect(await past(page)).toBe(length);
  // The slow camera had moved the picture of Closed rim: it is whole again.
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.untouched)).toBe(true);
  // The notice of the smaller grid was about another run.
  await expect(page.locator('.notice')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a lost graphics device leads to the next scene; the names can be off, the credit of the map stays', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await diary(page, 'two-of-three');
  // The site does not answer the first question of the page.
  let asked = 0;
  await page.route('**/*', (route) =>
    route.request().resourceType() === 'fetch' && asked++ === 0 ? route.abort() : route.fallback(),
  );
  await page.goto('/favicon.svg');
  await page.evaluate(() => {
    localStorage.setItem('physarum.full-power', 'on');
  });
  await page.goto(`${APP}#show&names=off&from=two-of-three`);
  const length = await past(page);
  await expect(page).toHaveURL(/from=tokyo$/, LONG);
  await came(page, 'tokyo');
  expect(asked).toBe(2);
  // Nothing else showed on the page of the loss, no name either.
  expect(await page.evaluate(() => sessionStorage.getItem('seen'))).toBe('["The show goes on in a moment."]');
  expect(await kept(page)).toMatchObject({ ran: { 'two-of-three': 1 }, power: true });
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
  // The license of the map asks for the credit, so it is large enough for a phone: 1.1 % of the long side.
  await page.setViewportSize({ width: 1920, height: 1080 });
  const share = () =>
    page.locator('.credit').evaluate((el: HTMLElement) => {
      const scale = Number(getComputedStyle(el.closest('.over') ?? el).scale);
      return (parseFloat(getComputedStyle(el).fontSize) * scale) / innerWidth;
    });
  await expect.poll(share, LONG).toBeGreaterThan(0.0109);
  // Full power went off without a person there: the end of the show says it, once.
  await page.keyboard.press('Escape');
  await expect(page.locator('.notice')).toHaveText(/Full power is off now/);
  expect(await kept(page)).not.toHaveProperty('power');
});

test('a picture that does not come leads to the next scene, and the end of the show stops a reload', async ({
  page,
}) => {
  test.setTimeout(480_000);
  await diary(page);
  // The wait of 60 s counts at most 250 ms for a picture, so it needs 240 pictures: small ones come faster on CI.
  await page.setViewportSize({ width: 240, height: 135 });
  await page.addInitScript(() => {
    // Two losses of an entry: the show leaves it out.
    sessionStorage.setItem('physarum.show', '{"at":[],"ran":{"two-of-three":2}}');
    // From the moment on that the brightness of the first entry is measured, which never ends, time runs faster.
    const next = requestAnimationFrame.bind(globalThis);
    let [ahead, fast, first] = [0, false, true];
    globalThis.requestAnimationFrame = (f) =>
      next((now) => {
        f(now + ahead);
      });
    const count = () => {
      if (fast) ahead += 250;
      next(count);
    };
    next(count);
    let engine: typeof globalThis.physarum;
    Object.defineProperty(globalThis, 'physarum', {
      get: () => engine,
      set: (e: NonNullable<typeof engine>) => {
        engine = e;
        const [settle, load] = [e.settle.bind(e), e.load.bind(e)];
        e.settle = () => {
          if (!first) return settle();
          [first, fast] = [false, true];
          return new Promise(() => undefined);
        };
        e.load = (...args) => {
          if (!first) fast = false;
          return load(...args);
        };
      },
    });
  });
  await page.goto(`${APP}#show`);
  await expect.poll(() => read(page, (d) => d.came), { timeout: 240_000 }).toEqual(['tokyo']);
  // An error in place of the brightness: the show waits for a new page, and Escape shows the error and keeps the page.
  await page.evaluate(() => {
    if (globalThis.physarum) globalThis.physarum.settle = () => Promise.reject(new Error('made up'));
    Object.assign(globalThis, { same: true });
  });
  await page.keyboard.press('n');
  await expect(page.locator('.wait')).toBeVisible(LONG);
  await page.keyboard.press('Escape');
  await expect(page.locator('.error')).toContainText('made up');
  await page.waitForTimeout(5000); // the page would have loaded again after 3 s
  expect(await page.evaluate(() => 'same' in globalThis)).toBe(true);
});

test('a browser without a graphics device says so; after a loss the show waits, and no scene gets the blame', async ({
  page,
}) => {
  await page.addInitScript(() => {
    GPU.prototype.requestAdapter = () => Promise.resolve(null);
    const kinds = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
    const apply = (get: (...args: unknown[]) => unknown, canvas: unknown, args: unknown[]) =>
      args[0] === 'webgl2' ? null : Reflect.apply(get, canvas, args);
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      ...kinds,
      value: new Proxy(kinds?.value as (...args: unknown[]) => unknown, { apply }),
    });
  });
  await page.goto(`${APP}#show`);
  await expect(page.locator('.error')).toContainText('needs WebGPU', LONG);
  await expect(page.locator('.show-layer')).toHaveCount(0);
  await page.evaluate(() => {
    sessionStorage.setItem('physarum.show', JSON.stringify({ at: [Date.now()], ran: { maze: 1 } }));
  });
  await page.reload();
  await page.goto('/favicon.svg');
  await page.goto(`${APP}#show`);
  await expect(page.locator('.wait')).toBeVisible(LONG);
  await expect(page.locator('.error')).toHaveCount(0);
  expect((await kept(page)).ran).toEqual({ maze: 1 });
});

test('P starts the show from the app, and Back brings the scene of the user back', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await diary(page);
  await page.goto((await smallScene({ resolution: 256, seed: 77 })).replace('/#', `${APP}#`));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
  // A view of the user, a rest, a key that tells about H, and a wall that is being drawn.
  const scent = () => page.evaluate(() => globalThis.physarum?.settings.showScent);
  const walls = () => page.evaluate(() => globalThis.physarum?.envList().filter((x) => x.kind === 'wall').length);
  await page.keyboard.press('s');
  await expect.poll(scent).toBe(true);
  await page.keyboard.press('5');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(420, 320);
  await expect.poll(walls).toBeGreaterThan(0);
  await page.keyboard.press(' ');
  await page.keyboard.press('h');
  await expect(page.getByText('H brings the controls back')).toBeVisible();
  await page.keyboard.press('p');
  await expect.poll(() => read(page, (d) => d.came[0]), LONG).toBe('closed-rim');
  await expect(controls(page)).toHaveCount(0);
  // Now, not in 3 s: then it goes by itself.
  expect(await page.getByText('H brings the controls back').count()).toBe(0);
  expect(new URL(page.url()).hash).toBe('#show');
  expect(await scent()).toBe(false);
  // Neither the stroke goes on nor a new one starts, and the wheel moves nothing. Tokyo has no camera.
  await page.keyboard.press('n');
  await came(page, 'closed-rim', 'two-of-three');
  await page.keyboard.press('n');
  await came(page, 'closed-rim', 'two-of-three', 'tokyo');
  const coast = await walls();
  await page.mouse.move(700, 420, { steps: 5 });
  await page.waitForTimeout(300);
  await page.mouse.up();
  await page.mouse.down();
  await page.mouse.move(500, 300, { steps: 5 });
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(300);
  await page.mouse.up();
  expect(await walls()).toBe(coast);
  expect(await page.evaluate(() => globalThis.physarum?.untouched)).toBe(true);
  // The name of the scene grows with the picture.
  const name = page.locator('.scene-name');
  expect(await name.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) / innerHeight)).toBeGreaterThan(0.03);
  await page.goBack();
  await expect(page.locator('.show-layer')).toHaveCount(0);
  expect(await controls(page).count()).toBeGreaterThan(3);
  await page.waitForFunction(() => globalThis.physarum?.settings.seed === 77, undefined, LONG);
  expect(await scent()).toBe(true);
  expect(errors).toEqual([]);
});

test('the card Video starts the show, and copies its address for OBS', async ({ page, context }) => {
  test.setTimeout(300_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // No slow camera for a person who asked for less motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await diary(page);
  // How many parts of the page keep the computer awake. The full screen comes late.
  await page.addInitScript(() => {
    Object.assign(globalThis, { awake: 0 });
    const kept = globalThis as unknown as { awake: number };
    const request = () => {
      kept.awake++;
      return Promise.resolve({ release: () => Promise.resolve(kept.awake--) });
    };
    Object.defineProperty(navigator, 'wakeLock', { value: { request } });
    const full = Object.getOwnPropertyDescriptor(Element.prototype, 'requestFullscreen')?.value as () => Promise<void>;
    Element.prototype.requestFullscreen = async function () {
      await new Promise((done) => setTimeout(done, 400));
      return full.call(this);
    };
  });
  const awake = () => page.evaluate(() => (globalThis as unknown as { awake: number }).awake);
  await page.goto((await smallScene({ resolution: 256 })).replace('/#', `${APP}#`));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
  await page.keyboard.press('v');
  const card = page.getByRole('region', { name: 'Video' });
  await card.getByLabel('Names of the scenes and in a circuit').uncheck();
  await expect(card.getByRole('link', { name: 'How to stream with OBS' })).toHaveAttribute('href', /live-stream\.md$/);
  await card.getByRole('button', { name: 'Copy address for OBS' }).click();
  await expect(card.getByText(/^Copied\. The guide/)).toBeVisible();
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
  expect(await awake()).toBe(1);
  await page.keyboard.press('Escape');
  await expect(layer).toHaveCount(0);
  await expect.poll(awake).toBe(0);
  // Ended before the full screen is there: the page leaves it again.
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await card.getByRole('button', { name: 'Start the show' }).click();
  await page.keyboard.press('h');
  await expect(layer).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  // Closed rim is there already, on the grid of the show. The show does not keep the zoom of the user.
  const rounds = () => read(page, (d) => d.came.filter((id) => id === 'closed-rim').length);
  const before = await rounds();
  await page.mouse.move(500, 350);
  await page.mouse.wheel(0, -600);
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.untouched)).toBe(false);
  await page.keyboard.press('p');
  await expect.poll(rounds, LONG).toBe(before + 1);
  expect(await read(page, (d) => [...d.zooms])).toEqual([1]);
});

test('the key P in the moment before the page is ready starts one show, and nothing of it goes on after its end', async ({
  page,
}) => {
  test.setTimeout(300_000);
  // The first page presses P as soon as its engine exists, the second one does not.
  await page.addInitScript(() => {
    const press = sessionStorage.getItem('second') === null;
    let engine: typeof globalThis.physarum;
    Object.defineProperty(globalThis, 'physarum', {
      get: () => engine,
      set: (e: typeof engine) => {
        engine = e;
        if (press) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true }));
      },
    });
  });
  await page.goto((await smallScene({ resolution: 256 })).replace('/#', `${APP}#`));
  await expect(page.locator('.show-layer')).toHaveAttribute('data-phase', /in|run/, LONG);
  await page.keyboard.press('Escape');
  /** The loops of the page: how many functions wait for the next picture. */
  const loops = () =>
    page.evaluate(async () => {
      const next = requestAnimationFrame.bind(globalThis);
      let calls = 0;
      globalThis.requestAnimationFrame = (f) => (calls++, next(f));
      for (let i = 0; i < 20; i++) await new Promise(next);
      globalThis.requestAnimationFrame = next;
      return Math.round(calls / 20);
    });
  await expect(page.locator('.show-layer')).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).hash).toMatch(/^#s=/); // the second page shows the same scene
  const after = await loops();
  await page.evaluate(() => {
    sessionStorage.setItem('second', 'yes');
  });
  await page.reload();
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
  expect(after).toBe(await loops());
});
