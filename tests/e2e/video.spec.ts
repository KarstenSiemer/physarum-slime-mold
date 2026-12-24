// Films (ADR 0123): the view without controls, the card Video and its export. `?film=tiny` makes a film of 12 small
// pictures (src/ui/film/state.svelte.ts). The dialog of the browser that asks for a place on the disk cannot be driven
// here: the page gets a stand-in that writes to the private files of the page.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { smallScene, watchErrors } from './helpers';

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
  await page.getByRole('button', { name: 'Show controls' }).click();
  expect(await controls(page).count()).toBeGreaterThan(3);
  await page.keyboard.press('h');
  await expect(controls(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await controls(page).count()).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});

/** A place on the disk for the film, without the dialog; and with `madeUp` an encoder that gives four bytes per picture. */
const standIns = (page: Page, madeUp: boolean) =>
  page.addInitScript((madeUp) => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('film.mp4', { create: true });
      Object.assign(g, { filmName: suggestedName, filmHandle: handle });
      return handle;
    };
    if (!madeUp) return;
    g.VideoEncoder = class extends EventTarget {
      static isConfigSupported = () => Promise.resolve({ supported: true });
      state = 'unconfigured';
      encodeQueueSize = 0;
      constructor(private readonly init: VideoEncoderInit) {
        super();
      }
      configure() {
        this.state = 'configured';
      }
      encode({ timestamp }: VideoFrame, options?: VideoEncoderEncodeOptions) {
        const chunk = { type: options?.keyFrame ? 'key' : 'delta', timestamp, byteLength: 4, copyTo: () => undefined };
        const description = Uint8Array.of(1, 100, 0, 52).buffer;
        this.init.output(chunk as unknown as EncodedVideoChunk, {
          decoderConfig: { codec: 'avc1.640034', description },
        });
      }
      flush() {
        return Promise.resolve();
      }
      close() {
        this.state = 'closed';
      }
    };
  }, madeUp);

const card = (page: Page) => page.getByRole('region', { name: 'Video' });
const saved = (page: Page) =>
  page.evaluate(async () => {
    const g = globalThis as unknown as { filmName: string; filmHandle: FileSystemFileHandle };
    const file = await g.filmHandle.getFile();
    const head = String.fromCharCode(...new Uint8Array(await file.slice(4, 8).arrayBuffer()));
    return { name: g.filmName, size: file.size, head };
  });

test('the card Video frames the film and exports it with the same steps between all pictures', async ({ page }) => {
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
  await page.evaluate(() => {
    const e = globalThis.physarum;
    if (e) e.paused = true;
  });
  const step = await page.evaluate(() => globalThis.physarum?.sim.step ?? NaN);
  await card(page).getByRole('button', { name: 'Export video' }).click();
  await expect(card(page).getByText(/^Saved: 0\.2 s, /)).toBeVisible(LONG);
  // 12 pictures with 2 steps between them.
  expect(await page.evaluate(() => globalThis.physarum?.sim.step)).toBe(step + 22);
  expect(await view(page)).toEqual(before);
  const file = await saved(page);
  expect(file.name).toMatch(/^physarum-.*seed\d+-tiny\.mp4$/);
  expect(file.head).toBe('ftyp');

  await page.keyboard.press('v');
  await expect(card(page)).toBeHidden();
  await expect(page.locator('.stage.framed')).toHaveCount(0);
  expect(errors).toEqual([]);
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
