// The slime circuits with light as the switch (ADR 0122), at the smallest one: the tube grows, the lamp goes on, a switch
// turns it off while the run goes on, and a link keeps the switches. The test runs the steps itself and reads after
// each group of them: so the picture is drawn only a few times, and a slow runner of CI needs no more steps.
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { smallScene, watchErrors } from './helpers';

const card = (page: Page) => page.getByRole('group', { name: 'Slime circuit', exact: true });
const toggle = (page: Page, name: 'A' | 'B') => card(page).getByRole('switch', { name: new RegExp(`^${name}\\b`) });
const result = (page: Page) => page.locator('.circuit .result strong');
const phase = (page: Page) => page.locator('.circuit .phase');

/** Runs the circuit in groups of 30 steps, each with a frame and a reading, until its answer is right. */
const right = (page: Page, most: number) =>
  page.evaluate(async (most) => {
    const e = globalThis.physarum;
    if (!e) throw new Error('no engine');
    const from = e.sim.step;
    const isRight = () => document.querySelector('.circuit .phase')?.classList.contains('right') === true;
    while (!isRight() && e.sim.step - from < most) {
      e.sim.run(30);
      await e.sim.alive();
      // The reading starts in the next frame and ends a moment later.
      for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done));
    }
    return isRight();
  }, most);

test('the stair light: slime lights the lamp, a switch turns it off without a new start, and a link keeps the switches', async ({
  page,
  context,
}) => {
  test.setTimeout(480_000); // two starts of the app and about 1,000 steps on a slow runner (colony.ts)
  const errors = watchErrors(page);
  await page.goto(await smallScene({ resolution: 256 }));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 150_000 });
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('stair-light');
  await expect(result(page)).toHaveText('Lamp …');
  await expect(page.locator('.circuit .hint')).toHaveText('The slime grows to the lamp');
  await expect(phase(page)).toHaveText('Growing');
  await page.waitForFunction(
    () => {
      const e = globalThis.physarum;
      if (!e || e.busy || e.sim.width !== 270 || e.sim.step === 0) return false;
      e.paused = true;
      return true;
    },
    undefined,
    { timeout: 150_000 },
  );
  await expect(toggle(page, 'A')).toBeChecked();
  await expect(toggle(page, 'B')).not.toBeChecked();

  // The lamp was on after 330 to 390 steps, on both backends (ADR 0132, research/switches).
  expect(await right(page, 1500)).toBe(true);
  await expect(result(page)).toHaveText('Lamp on');
  await expect(page.locator('.circuit .lamp.on')).toHaveCount(1);
  await expect(card(page).getByText('1 of 4 rows tried.')).toBeVisible();

  await expect(page.locator('.circuit .hint')).toHaveText('Flip a switch, or tap a bar of light');

  // Save PNG holds the lamp that shines on the page: at its rim beside the drawn bulb the picture is nearly white.
  const lamp = await page.locator('.circuit .lamp svg').boundingBox();
  const wide = await page.evaluate(() => innerWidth);
  if (!lamp) throw new Error('no lamp');
  // The lamp fades in, and a slow runner needs far longer for it than the 0.6 s of the style.
  await page.locator('.circuit .lamp').evaluate(async (lamp) => {
    await Promise.all(lamp.getAnimations({ subtree: true }).map((fade) => fade.finished));
  });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save PNG' }).click(),
  ]);
  const bytes = (await readFile(await file.path())).toString('base64');
  const pixel = await page.evaluate(
    async ({ bytes, x, y, wide }) => {
      const raw = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([raw], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx?.drawImage(image, 0, 0);
      const k = image.width / wide;
      return Array.from(ctx?.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data ?? []);
    },
    { bytes, x: lamp.x + 0.2 * lamp.width, y: lamp.y + 0.5 * lamp.height, wide },
  );
  expect(pixel[0]).toBeGreaterThan(240);
  expect(pixel[1]).toBeGreaterThan(220);

  const [restarts, step] = await page.evaluate(() => [
    globalThis.physarum?.restarts,
    globalThis.physarum?.sim.step ?? 0,
  ]);
  await toggle(page, 'B').check();
  await expect(phase(page)).toHaveText('Switching');
  await expect(page.locator('.circuit .hint')).toBeEmpty();
  await expect(page.locator('.circuit').getByText('needs B off')).toHaveCount(1);
  expect(await right(page, 600)).toBe(true);
  await expect(result(page)).toHaveText('Lamp off');
  await expect(page.locator('.circuit .lamp.on')).toHaveCount(0);
  await expect(card(page).getByText('2 of 4 rows tried.')).toBeVisible();
  // The run went on, and another position of a switch is no change of the scene.
  expect(await page.evaluate(() => globalThis.physarum?.restarts)).toBe(restarts);
  expect(await page.evaluate(() => globalThis.physarum?.sim.step ?? 0)).toBeGreaterThan(step);
  await expect(page.getByText('changed', { exact: true })).toBeHidden();

  // The address follows a change a moment later.
  let hash = '';
  await expect
    .poll(
      async () => {
        const [last, now] = [hash, await page.evaluate(() => location.hash)];
        hash = now;
        return now === last && now.length > 2;
      },
      { intervals: [1000] },
    )
    .toBe(true);
  expect(errors).toEqual([]);
  await page.close();

  const other = await context.newPage();
  const otherErrors = watchErrors(other);
  await other.goto(`/${hash}`);
  await expect(toggle(other, 'A')).toBeChecked({ timeout: 120_000 });
  await expect(toggle(other, 'B')).toBeChecked();
  expect(otherErrors).toEqual([]);
});
