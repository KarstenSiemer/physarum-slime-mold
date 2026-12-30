// Growth and shrinkage and Capacity (ADR 0025). Each test starts the app once, from its own link: two starts per test
// took over a quarter of the time limit on SwiftShader (ADR 0010).
import { expect, test, type Page } from '@playwright/test';
import { presetById, shapeRevision } from '../../src/model/presets';
import { decodeLink, encodeLink } from '../../src/model/url';
import { smallScene, watchErrors } from './helpers';

// The start took 32 s on SwiftShader on an M3 Pro (review of 2026-11-11): 150 s keeps it under a quarter (ADR 0010).
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 150_000 });
}

const alive = (page: Page) =>
  page.evaluate(async () => (await globalThis.physarum?.sim.alive())?.reduce((a, b) => a + b, 0) ?? 0);

// Growth and shrinkage need one agent per cell: without the rule the switch is off and disabled. A scene of Jones
// offers it, its values show while it is on, the card names it and counts it as a change, and the link holds it.
test('the Growth section offers growth with the rule, and the scene card and the link follow it', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, await smallScene());
  await page.locator('summary', { hasText: 'Growth' }).click();
  const growth = page.getByRole('checkbox', { name: /^Growth and shrinkage/ });
  await expect(growth).toBeDisabled();
  await expect(growth).not.toBeChecked();
  await expect(page.getByText('Growth and shrinkage (Jones 2011): needs one agent per cell')).toBeVisible();
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('network');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  await expect(growth).toBeEnabled();
  await expect(page.getByLabel('Growth window', { exact: true })).toHaveCount(0);
  await growth.check();
  await expect(page.getByLabel('Growth window', { exact: true })).toHaveValue('9');
  await expect(page.getByLabel('Shrinkage maximum', { exact: true })).toHaveValue('20');
  await page.waitForFunction(() => globalThis.physarum?.settings.growth === true);
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await card.getByText('About this scene').click();
  await expect(card.getByText('Growth and shrinkage', { exact: true })).toBeVisible();
  await expect(card.getByText('changed', { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await decodeLink(await page.evaluate(() => location.hash.slice(1))))?.settings.growth)
    .toBe(true);
  // A window of 8 cells is 9: the field shows what the simulation uses.
  const window = page.getByLabel('Growth window value');
  await window.fill('8');
  await window.press('Enter');
  await expect(window).toHaveValue('9');
  // Both tests off: the card names no rule, and the section says why nothing happens.
  for (const label of ['Growth test every value', 'Shrinkage test every value']) {
    await page.getByLabel(label).fill('0');
    await page.getByLabel(label).press('Enter');
  }
  await expect(page.getByText('Both tests are off, so growth and shrinkage do nothing.')).toBeVisible();
  await expect(card.getByText('Growth and shrinkage', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The steps of the wait below (2026-11-15, WebGPU and WebGL2, an M3 Pro and SwiftShader in the image of CI): the
// agents alive are twice the start from step 6 to 13 on, and 14 times the start or more at step 15.
const DOUBLED = 20;

// With every agent alive, growth has no room: the section says so and offers a Capacity that makes room.
test('growth without a dead agent says so, and the offered Capacity makes room', async ({ page }) => {
  test.setTimeout(480_000); // two starts of the app and the wait for the steps below
  const errors = watchErrors(page);
  await open(page, await smallScene({ collisions: true, density: 0.01, growth: true, layout: 'mixed' }));
  await page.locator('summary', { hasText: 'Growth' }).click();
  const offer = page.getByRole('button', { name: 'Set Capacity to 1' });
  await expect(page.getByText(/Growth has no room/)).toBeVisible({ timeout: 60_000 });
  const start = await alive(page);
  const agents = await page.evaluate(() => globalThis.physarum?.sim.agents ?? 0);
  expect(agents).toBe(start);
  await offer.click();
  // The button removes itself at once: the focus goes to the Capacity it changed (ADR 0025, decision 23).
  await expect(offer).toHaveCount(0);
  await expect(page.getByRole('slider', { name: 'Capacity', exact: true })).toBeFocused();
  await page.waitForFunction(() => globalThis.physarum?.settings.capacity === 1);
  // A new Capacity rebuilds the simulation, a start of its own (ADR 0010: up to 32 s on SwiftShader).
  await expect
    .poll(() => page.evaluate(() => globalThis.physarum?.sim.agents ?? 0), { timeout: 120_000 })
    .toBeGreaterThan(50 * agents);
  // The colony grows with the steps, not with the seconds (the note at the Foraging maze below): DOUBLED steps
  // of the new simulation, then one count.
  await page.waitForFunction(
    ([most, n]) => {
      const sim = globalThis.physarum?.sim;
      return !!sim && sim.agents > most && sim.step >= n;
    },
    [50 * agents, DOUBLED] as const,
    { timeout: 300_000 },
  );
  expect(await alive(page)).toBeGreaterThan(2 * start);
  await expect(page.getByText(/Growth has no room/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

// A Capacity above Agents per cell keeps dead agents in a full scene: Inoculate places them.
test('a higher capacity gives the inoculate tool agents in a full scene', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, await smallScene({ capacity: 1 }));
  const start = await alive(page);
  expect(await page.evaluate(() => globalThis.physarum?.sim.agents)).toBeGreaterThan(start);
  await page.getByRole('radio', { name: 'Inoculate' }).click();
  const box = await page.locator('canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect.poll(() => alive(page), { timeout: 60_000 }).toBeGreaterThan(start + 50);
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'are alive' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The scene Foraging maze starts a small colony on its first food, and the colony grows (its start: engine.gpu.test.ts).
// It opens from the scene's link: one start of the app. The colony grows with the steps, not with the seconds: with
// seed 1, its 50 agents are 255 to 282 at step 30 on both backends (SwiftShader, 2026-11-12). A wait for a count in
// seconds failed on GitHub, where one run made about 0.6 steps per second (PR #31, 272 agents after 60 s).
test('the Foraging maze grows from a small colony on its food', async ({ page }) => {
  test.setTimeout(360_000); // ADR 0010: the wait below
  const errors = watchErrors(page);
  const p = presetById('foraging-maze');
  if (!p) throw new Error('no Foraging maze');
  const { hash } = await encodeLink(p.settings(), {
    scene: p.id,
    revision: shapeRevision(p),
    origins: [0],
    shapes: p.env?.map(() => true) ?? [],
    strokes: [],
  });
  await page.goto(`/#${hash}`);
  // The start and 30 steps: 22.6 s on SwiftShader on an M3 Pro, about 3 times that on GitHub (ADR 0010).
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) >= 30, undefined, { timeout: 300_000 });
  // The step and the count of one run of the engine, read together.
  const [step, count] = await page.evaluate(async () => {
    const sim = globalThis.physarum?.sim;
    const n = (await sim?.alive())?.reduce((a, b) => a + b, 0) ?? 0;
    return [sim?.step ?? 0, n];
  });
  expect(step).toBeGreaterThanOrEqual(30);
  expect(count).toBeGreaterThan(150); // three times the start
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await card.getByText('About this scene').click();
  await expect(card.getByText('Growth and shrinkage', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
