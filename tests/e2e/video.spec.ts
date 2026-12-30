// Films (ADR 0123): the view without controls, the card Video and its export. `?film=tiny` makes a film of 12 small
// pictures (src/ui/film/state.svelte.ts). The dialog of the browser that asks for a place on the disk cannot be driven
// here: the page gets a stand-in that writes to the private files of the page.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { saved, smallScene, standIns, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };

async function open(page: Page, query = '') {
  await page.goto((await smallScene({ resolution: 256 })).replace('/#', `/${query}#`));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, LONG);
}

/** Every control that shows. */
const controls = (page: Page) => page.locator('.ui').filter({ visible: true });
const view = (page: Page) =>
  page.evaluate(() => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    return { ...e.view, width: e.canvas.width, height: e.canvas.height, restarts: e.restarts };
  });

test('H hides every control, and nothing but the picture shows; the view stays', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  expect(await controls(page).count()).toBeGreaterThan(3);
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -300);
  const before = await view(page);

  await page.keyboard.press('h');
  await expect(controls(page)).toHaveCount(0);
  await expect(page.getByText('H brings the controls back')).toBeVisible();
  expect(await view(page)).toEqual(before);
  await expect(page.getByText('H brings the controls back')).toBeHidden();
  // A pointer that rests hides.
  await expect(page.locator('html')).toHaveClass(/pointer-rests/);
  await page.mouse.move(410, 300);
  await expect(page.locator('html')).not.toHaveClass(/pointer-rests/);

  // Another size of the window keeps the middle and the cells along the short side.
  await page.setViewportSize({ width: 900, height: 600 });
  await expect.poll(async () => (await view(page)).height).not.toBe(before.height);
  const after = await view(page);
  expect(after.center).toEqual(before.center);
  const short = (v: typeof after) => Math.min(v.width, v.height) * v.scale;
  expect(short(after)).toBeCloseTo(short(before), 1);
  expect(after.restarts).toBe(before.restarts);

  // The button comes when the pointer is near the lower edge; Escape works too.
  await page.mouse.move(300, 590);
  const show = page.getByRole('button', { name: 'Show controls' });
  await expect(show).toHaveClass(/near/);
  // It stays under a pointer that rests on it, for longer than the 2 s after which the pointer hides elsewhere.
  const box = await show.boundingBox();
  if (!box) throw new Error('no button');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(2500);
  await expect(page.locator('html')).not.toHaveClass(/pointer-rests/);
  await page.mouse.down();
  await page.mouse.up();
  await expect(controls(page)).not.toHaveCount(0);
  expect(await controls(page).count()).toBeGreaterThan(3);
  await page.keyboard.press('h');
  await expect(controls(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await controls(page).count()).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});

const card = (page: Page) => page.getByRole('region', { name: 'Video' });

test('the card Video frames the film and exports it with the same steps between all pictures', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await standIns(page, true);
  await open(page, '?film=tiny');
  await page.keyboard.press('v');
  await expect(card(page)).toBeVisible();
  const axe = await new AxeBuilder({ page }).include('#video').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  // The frame has the shape of the film, and lies beside the card.
  const [frame, box] = [await page.locator('.stage').boundingBox(), await card(page).boundingBox()];
  if (!frame || !box) throw new Error('no frame');
  expect(frame.width / frame.height).toBeCloseTo(16 / 9, 1);
  expect(frame.x + frame.width).toBeLessThanOrEqual(box.x);

  // Tools rest: a drag moves the picture.
  const middle = (await view(page)).center;
  await page.mouse.move(frame.x + 200, frame.y + 100);
  await page.mouse.down();
  await page.mouse.move(frame.x + 260, frame.y + 120);
  await page.mouse.up();
  const before = await view(page);
  expect(before.center).not.toEqual(middle);

  await card(page).getByLabel('From now').check();
  await card(page).getByLabel('Fade').selectOption('both');
  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (e) e.paused = true;
  });
  const step = await page.evaluate(() => globalThis.physarum?.sim.step ?? NaN);
  await card(page).getByRole('button', { name: 'Export video' }).click();
  await expect(card(page).getByText(/^Saved: 0\.2 s, /)).toBeVisible(LONG);
  // 12 pictures with 4 steps between them, the 240 steps per second of the scene.
  expect(await page.evaluate(() => globalThis.physarum?.sim.step)).toBe(step + 44);
  expect(await view(page)).toEqual(before);
  const file = await saved(page);
  expect(file.name).toMatch(/^physarum-.*seed\d+-tiny\.mp4$/);
  expect(file.head).toBe('ftyp');

  // It comes out of black and goes back into it.
  const light = await page.evaluate(() => (globalThis as unknown as { filmLight: number[] }).filmLight);
  expect([light.length, light[0], light.at(-1)]).toEqual([12, 0, 0]);
  expect(Math.min(...light.slice(4, 8))).toBeGreaterThan(20);

  // The button went while the film was made: the focus lies on what comes next.
  const youTube = card(page).getByRole('button', { name: 'Copy text and open YouTube' });
  await expect(youTube).toBeFocused();
  // It opens the page of YouTube only with the text in the clipboard, and that page learns nothing of this one.
  await page.evaluate(() => {
    const opened: unknown[] = [];
    Object.assign(globalThis, { opened });
    globalThis.open = (...what) => (opened.push(what), null);
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await youTube.click();
  await expect(card(page).getByText('Copied', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Seed 1, 4 steps per picture');
  expect(await page.evaluate(() => (globalThis as unknown as { opened: unknown[] }).opened)).toEqual([
    ['https://studio.youtube.com', '_blank', 'noopener,noreferrer'],
  ]);
  // Escape closes the card.
  await page.keyboard.press('Escape');
  await expect(card(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Video', exact: true })).toBeFocused();
  await expect(page.locator('.stage.framed')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a film gets a length in minutes, a time lapse and the music of a file', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await standIns(page, true);
  await open(page, '?film=tiny');
  await page.keyboard.press('v');
  // An hour is a length like any other.
  const minutes = card(page).getByRole('spinbutton', { name: 'Length in minutes' });
  const seconds = card(page).getByRole('spinbutton', { name: 'Seconds of the length' });
  await expect(minutes).toHaveValue('0');
  await expect(seconds).toHaveValue('30');
  await minutes.fill('60');
  await seconds.fill('75');
  await seconds.press('Tab');
  await expect(minutes).toHaveValue('61');
  await expect(seconds).toHaveValue('15');

  // The scene has 240 steps per second: 4 per picture, and 12 at three times the speed.
  await card(page).getByLabel('Speed').selectOption('3 × (12 steps per picture)');
  await card(page).getByLabel('From now').check();
  await card(page).getByRole('combobox', { name: 'Music' }).selectOption('Your own files');
  const button = card(page).getByRole('button', { name: 'Export video' });
  await expect(button).toBeDisabled();
  // Two seconds of a tone, as a WAV file.
  const wav = Buffer.alloc(44 + 2 * 96_000);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48_000, 24);
  wav.writeUInt32LE(96_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2 * 96_000, 40);
  for (let i = 0; i < 96_000; i++) wav.writeInt16LE(Math.round(16_000 * Math.sin(i / 10)), 44 + 2 * i);
  await card(page).getByLabel('Music files').setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: wav });
  await expect(card(page).getByText('tone.wav: 2 s')).toBeVisible(LONG);
  const axe = await new AxeBuilder({ page }).include('#video').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (e) e.paused = true;
  });
  const step = await page.evaluate(() => globalThis.physarum?.sim.step ?? NaN);
  await button.click();
  await expect(card(page).getByText(/^Saved: 0\.2 s, /)).toBeVisible(LONG);
  expect(await page.evaluate(() => globalThis.physarum?.sim.step)).toBe(step + 11 * 12);
  const sound = await page.evaluate(
    () => (globalThis as unknown as { filmSound: { parts: number; samples: number; loudest: number } }).filmSound,
  );
  expect(sound).toMatchObject({ parts: 12, samples: 9600 });
  expect(sound.loudest).toBeGreaterThan(0.4);
  expect(errors).toEqual([]);
});

test('an export ends the count to the hidden controls, and the page stays as it is until the end', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await standIns(page, true);
  // The dialog stays open until the test answers it, longer than the count takes. The seconds of the count pass only
  // when the test says so: on a slow runner of CI the three seconds were over before the second click, and the button
  // was gone. Only the count waits for 1,000 ms (VideoCard.svelte).
  await page.addInitScript(() => {
    const g = globalThis as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const pick = g.showSaveFilePicker;
    const [later, clear] = [setTimeout.bind(globalThis), clearTimeout.bind(globalThis)];
    const seconds = new Map<number, () => void>();
    let last = 0;
    Object.assign(globalThis, {
      setTimeout: (run: () => void, ms?: number, ...rest: unknown[]) => {
        if (ms !== 1000) return later(run, ms, ...rest);
        seconds.set(--last, run);
        return last;
      },
      clearTimeout: (id?: number) => {
        if (id === undefined || !seconds.delete(id)) clear(id);
      },
      /** Lets `n` seconds of the count pass, and says how many of them the count waited for. */
      countOn: async (n: number) => {
        let passed = 0;
        for (let i = 0; i < n; i++) {
          const due = [...seconds.values()];
          seconds.clear();
          for (const run of due) run();
          passed += due.length;
          await new Promise((done) => later(done, 50));
        }
        return passed;
      },
    });
    g.showSaveFilePicker = async (options) => {
      await new Promise((done) => {
        document.addEventListener('answer', done, { once: true });
      });
      return pick?.(options);
    };
  });
  await open(page, '?film=tiny');
  await page.keyboard.press('v');
  const hide = card(page).getByRole('button', { name: /^Hide/ });
  const full = () => page.evaluate(() => document.fullscreenElement !== null);
  const countOn = (n: number) =>
    page.evaluate((n) => (globalThis as unknown as { countOn: (n: number) => Promise<number> }).countOn(n), n);

  // A second press ends the count, and the page leaves the full screen again.
  await hide.click();
  await expect.poll(full).toBe(true);
  expect(await countOn(1)).toBe(1);
  await expect(hide).toHaveText('Hides in 2 … press again to cancel');
  await hide.click();
  await expect(hide).toHaveText('Hide all controls');
  await expect.poll(full).toBe(false);

  // Without the full screen only the export itself can end the count: the end of the full screen would end it too.
  await card(page).getByRole('checkbox', { name: 'Full screen' }).uncheck();
  await hide.click();
  await expect(hide).toHaveText('Hides in 3 … press again to cancel');
  await card(page).getByRole('button', { name: 'Export video' }).click();
  await expect(card(page).getByText('Choose a place for the file.')).toBeVisible();
  const step = await page.evaluate(() => globalThis.physarum?.sim.step);
  const frame = await page.locator('.stage').boundingBox();
  // The export ended the count: no second of it is left, nothing hides, and the run rests.
  expect(await countOn(4)).toBe(0);
  await page.waitForTimeout(500);
  await page.keyboard.press('h');
  expect(await page.locator('.stage').boundingBox()).toEqual(frame);
  expect(await page.evaluate(() => globalThis.physarum?.sim.step)).toBe(step);

  // The address changes meanwhile: the view that it asks for opens after the film.
  await page.evaluate(() => {
    history.pushState(null, '', '#nebula');
    dispatchEvent(new PopStateEvent('popstate'));
    document.dispatchEvent(new Event('answer'));
  });
  await expect(page.getByRole('dialog')).toBeVisible(LONG);
  await expect(card(page).getByText(/^Saved: 0\.2 s, /)).toBeAttached();
  expect(errors).toEqual([]);
});

test('the lines and the texts have the same share of the film in every window', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('tokyo');
  // The coast comes from OpenStreetMap, so its credit shows also without the rails.
  await expect(page.locator('.credit')).toHaveText('Map: © OpenStreetMap contributors (ODbL 1.0)');
  await page.keyboard.press('v');
  await card(page).getByLabel('Size').selectOption('shorts');
  /** In one moment: the height of the window, and the widths of the page of the texts and of the credit in the frame. */
  const widths = () =>
    page.evaluate(() => {
      const width = (what: string) => document.querySelector(what)?.getBoundingClientRect().width ?? NaN;
      return [innerHeight, width('.laid') / width('.stage'), width('.credit') / width('.stage')] as const;
    });
  const at = [];
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1920, height: 1200 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.locator('.stage').evaluate((s) => s.clientHeight)).toBeLessThan(size.height - 100);
    await expect.poll(async () => (await view(page)).height).toBeGreaterThan(size.height / 2);
    // The frame has its new size a moment before the page of the texts, which then covers it again.
    let credit = NaN;
    await expect(async () => {
      const now = await widths();
      expect(now[0]).toBe(size.height);
      expect(now[1]).toBeCloseTo(1, 2);
      credit = now[2];
    }).toPass(LONG);
    at.push(credit);
  }
  expect(at[0]).toBeGreaterThan(0.3);
  expect(at[0]).toBeLessThan(0.6);
  expect(at[1]).toBeCloseTo(at[0] ?? NaN, 2);

  // The keys choose the tool for the time without controls. The frame still moves the picture.
  await page.keyboard.press('3');
  await expect(card(page).getByLabel('Tool in your hand')).toHaveValue('food');
  await expect(page.locator('canvas.tool-pan')).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.locator('canvas.tool-food')).toBeVisible();
  expect(errors).toEqual([]);
});

test.describe('a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('says first that it cannot export, and a tap brings the controls back', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(globalThis, 'showSaveFilePicker');
    });
    await open(page);
    await page.getByRole('button', { name: 'Video', exact: true }).tap();
    await expect(card(page).getByText('This browser cannot export.')).toBeInViewport();
    await expect(card(page).getByRole('button', { name: 'Export video' })).toHaveCount(0);
    await card(page).getByRole('button', { name: 'Hide all controls' }).tap();
    await expect(controls(page)).toHaveCount(0, { timeout: 10_000 });
    // The button goes by itself, so that a recording is clean.
    const show = page.getByRole('button', { name: 'Show controls' });
    await expect(show).toHaveCSS('opacity', '1');
    await expect(show).toHaveCSS('opacity', '0', { timeout: 10_000 });
    const box = await show.boundingBox();
    if (!box) throw new Error('no button');
    // The button stays for 3 s after a tap. A slow runner of CI needs longer to look at it first, so the two taps follow
    // each other at once, and again when the second came too late.
    await expect(async () => {
      await page.touchscreen.tap(200, 300);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(controls(page)).not.toHaveCount(0, { timeout: 2000 });
    }).toPass();
  });
});

test('a circuit is filmed with its lamps, and with its names only when the user asks', async ({ page }) => {
  test.setTimeout(480_000);
  const errors = watchErrors(page);
  await standIns(page, true);
  await open(page, '?film=tiny');
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('stair-light');
  await page.waitForFunction(
    () => globalThis.physarum?.sim.width === 270 && !globalThis.physarum.busy,
    undefined,
    LONG,
  );
  await page.getByRole('button', { name: 'Video', exact: true }).click();
  await expect(page.locator('.circuit .lamp')).toBeVisible();
  await expect(page.locator('.circuit .result strong')).toBeHidden();
  await card(page).getByLabel('Show names in the picture').check();
  await expect(page.locator('.circuit .result strong')).toBeVisible();
  // The text about the switches is for the user, not for a film.
  await expect(page.locator('.circuit .hint')).toHaveText('');
  await card(page).getByRole('button', { name: 'Export video' }).click();
  await expect(card(page).getByText(/^Saved: /)).toBeVisible(LONG);
  await expect(page.locator('.circuit .result strong')).toHaveText('Lamp …');
  expect(errors).toEqual([]);
});

test('the real encoder makes a film that plays; a browser without one says so', async ({ page, context }, info) => {
  test.setTimeout(300_000);
  await standIns(page, false);
  await open(page, '?film=tiny');
  await page.keyboard.press('v');
  const real = await page.evaluate(async () => {
    if (typeof VideoEncoder === 'undefined') return false;
    const config = { codec: 'avc1.640034', width: 320, height: 180, bitrate: 2e6, framerate: 60 };
    return VideoEncoder.isConfigSupported(config).then(
      (s) => s.supported === true,
      () => false,
    );
  });
  const way = real ? 'the real H.264 encoder ran' : 'no H.264 encoder here: only the text of the card is checked';
  info.annotations.push({ type: 'encoder', description: way });
  console.log(`video.spec.ts: ${way}`);
  const button = card(page).getByRole('button', { name: 'Export video' });
  if (!real) {
    await expect(card(page).getByText('This browser cannot export.')).toBeVisible();
    await expect(button).toBeDisabled();
    return;
  }
  await button.click();
  await expect(card(page).getByText(/^Saved: 0\.2 s, /)).toBeVisible(LONG);
  // The page may load no film (its content security policy), so an empty page plays it.
  const bytes = await page.evaluate(async () => {
    const { filmHandle } = globalThis as unknown as { filmHandle: FileSystemFileHandle };
    return [...new Uint8Array(await (await filmHandle.getFile()).arrayBuffer())];
  });
  const player = await context.newPage();
  const played = await player.evaluate(async (bytes) => {
    const video = document.createElement('video');
    video.src = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'video/mp4' }));
    await new Promise((done, fail) => {
      video.onloadeddata = done;
      video.onerror = () => {
        fail(new Error(video.error?.message));
      };
    });
    return [video.videoWidth, video.videoHeight, video.duration];
  }, bytes);
  expect(played).toEqual([320, 180, 0.2]);
});
