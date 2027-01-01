// Flow in the tubes (ADR 0029): the switch of the extended model, its strength, the scene card and the link.
// The file sorts after scenes.spec.ts (it was flow.spec.ts): CI shares the e2e tests out to its shards by their count,
// in the order of the files, so its tests that wait for steps run beside the short tests of scenes.spec.ts and
// ui.spec.ts, apart from the other tests that wait for steps (ADR 0049, ADR 0102).
import { expect, test, type Page } from '@playwright/test';
import { beforeMove } from '../../src/model/before';
import { alive, colonyScene, grow, LIMIT, linked, open, steps } from './colony';
import { presetById } from '../../src/model/presets';
import { sceneLink, smallScene, watchErrors } from './helpers';

// The steps of a wait, measured on 2026-11-15 on WebGPU and WebGL2, on the GPU of an M3 Pro and on SwiftShader in the
// image of CI. The runs differ a little, so each wait has a margin.
// TUBES: the Maze on the model Extended draws more than 100 cells above their trail from step 16 to 19 on (6 runs: 16, 17,
// 17, 17, 19, 16), and 1,500 to 2,900 cells at step 27 to 32.
const TUBES = 30;
// GROWN: from a first count at step 2 to 7 (60 runs on the M3 Pro), the colony of the Tokyo scene on Extended has 20 to 44
// agents more after 10 steps, which is too few, and 50 to 133 more after 30. Each colony of Rival networks has 76 or more
// agents more after 30 steps. On Slime mold the colony of Tokyo had 60 to 94 more at step 30 than at step 2, in 4 runs
// with 256 and 1,024 cells along each side (2027-01-01).
const GROWN = 30;
/** The grid of a scene and the strength of its flow. */
const state = (page: Page) =>
  page.evaluate(() => {
    const e = globalThis.physarum;
    return e && { size: [e.sim.width, e.sim.height], lattice: e.settings.lattice, flux: e.settings.flowStrength };
  });
/** The agents alive of all strains. */
const living = async (page: Page) => (await alive(page)).alive.reduce((a, b) => a + b, 0);
const memory = (page: Page) => page.evaluate(async () => (await globalThis.physarum?.sim.readFlow())?.length ?? -1);

// A small extended scene: the switch turns the flow on while the scene runs, the simulation then holds the memory of
// the flow, and the card, the link and the help follow. The Jones model has no such section.
test('the Flow section turns the flow on in the extended model, and the Jones model has none', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, await smallScene({ resolution: 256 }));
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await page.locator('summary', { hasText: 'Flow' }).click();
  const flow = page.getByRole('checkbox', { name: 'Flow in the tubes', exact: true });
  await expect(flow).not.toBeChecked();
  await expect(page.getByLabel('Flow strength value')).toHaveCount(0);
  expect(await memory(page)).toBe(0);
  const before = await page.evaluate(() => globalThis.physarum?.sim.step ?? 0);
  await flow.check();
  await expect(page.getByLabel('Flow strength value')).toHaveValue('8');
  await page.waitForFunction(() => globalThis.physarum?.settings.flow === true);
  // The same simulation goes on: the flow needs no restart. It holds 4 values of memory per cell.
  await expect.poll(() => memory(page), { timeout: 60_000 }).toBeGreaterThan(0);
  expect(await page.evaluate(() => globalThis.physarum?.sim.step ?? 0)).toBeGreaterThanOrEqual(before);
  await expect.poll(async () => (await linked(page))?.flow).toBe(true);
  // The strength is a setting of the link too.
  const strength = page.getByLabel('Flow strength value');
  await strength.fill('2');
  await strength.press('Enter');
  await expect.poll(async () => (await linked(page))?.flowStrength).toBe(2);
  // The help names the model and the time scale.
  await page.getByRole('button', { name: 'About Flow in the tubes', exact: true }).click();
  await expect(page.getByText(/Kirchhoff’s law, as in the model of Tero, Kobayashi and Nakagaki/)).toBeVisible();
  await expect(page.getByText(/Thirty steps are one minute of model time/)).toBeVisible();
  // The scene Two strains has the flow, and its card says so. Its strength is the default again.
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('two-networks');
  await card.getByText('About this scene').click();
  await expect(card.getByText('Flow in the tubes', { exact: true })).toBeVisible();
  await expect(flow).toBeChecked();
  await expect(page.getByLabel('Flow strength value')).toHaveValue('8');
  // A scene of Jones: no section Flow, no chip, and the settings hold no flow.
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('network');
  await page.waitForFunction(() => globalThis.physarum?.settings.model === 'jones');
  await expect(page.locator('summary', { hasText: 'Flow' })).toHaveCount(0);
  await expect(card.getByText('Flow in the tubes', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.physarum?.settings.flow)).toBe(false);
  await expect.poll(async () => (await linked(page))?.flow).toBe(false);
  expect(errors).toEqual([]);
});

// The Tokyo rail network (ADR 0024, 0029): the scene runs on its square lattice on every screen, so north stays up. It
// runs Slime mold (ADR 0147), and its card names its rules and its source. Its 1.8 million agents are slow on
// SwiftShader, about 2 s for a step: this test makes the first steps only, and the next one lets the colony grow.
for (const viewport of [
  { width: 1280, height: 800 },
  { width: 375, height: 812 },
]) {
  test(`Tokyo rail network starts at Tokyo on its square lattice (${String(viewport.width)} px)`, async ({ page }) => {
    test.setTimeout(LIMIT);
    const errors = watchErrors(page);
    await page.setViewportSize(viewport);
    await open(page, await smallScene({ resolution: 256 }));
    // On a phone the panel opens with the Settings button.
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    if (await settings.isVisible()) await settings.click();
    await page.getByRole('combobox', { name: 'Preset' }).selectOption('tokyo');
    await colonyScene(page, 1024);
    expect(await state(page)).toEqual({ size: [1024, 1024], lattice: [1024, 1024], flux: 24 });
    const card = page.getByRole('region', { name: 'Scene', exact: true });
    await expect(card.getByRole('heading', { name: 'Tokyo rail network' })).toBeVisible();
    await card.getByText('About this scene').click();
    await expect(card.getByRole('button', { name: 'Tero et al. 2010, Fig. 1' })).toBeVisible();
    for (const chip of ['Model: Slime mold', 'Growth on the trail', 'Flow in the tubes'])
      await expect(card.getByText(chip, { exact: true })).toBeVisible();
    await expect(card.getByText('One agent per cell', { exact: true })).toHaveCount(0);
    await expect(card.getByText('changed', { exact: true })).toHaveCount(0);
    // A colony of about 50 agents lives at Tokyo.
    const colony = await living(page);
    expect(colony).toBeGreaterThan(20);
    expect(colony).toBeLessThan(2000);
    // The simulation holds the memory of the flow.
    expect(await memory(page)).toBe(1024 * 1024 * 4);
    expect(errors).toEqual([]);
  });
}

// The same scene on a small lattice, with a Supply reach that fits it: more agents live some steps later.
test('the colony of Tokyo rail network grows on its trail', async ({ page }) => {
  test.setTimeout(LIMIT);
  const errors = watchErrors(page);
  const p = presetById('tokyo');
  if (!p) throw new Error('no Tokyo rail network');
  await page.goto(await sceneLink(p, { lattice: [256, 256], supplyReach: 650 }));
  await colonyScene(page, 256);
  const first = await alive(page);
  const colony = first.alive.reduce((a, b) => a + b, 0);
  expect(colony).toBeGreaterThan(20);
  expect(colony).toBeLessThan(2000);
  await grow(page, first.step + GROWN);
  expect(await living(page)).toBeGreaterThan(colony + 20);
  expect(await memory(page)).toBe(256 * 256 * 4);
  expect(errors).toEqual([]);
});

// The version of before ADR 0147: the model Extended, one agent per cell, on half the cells along each side.
test('the Tokyo rail network on Extended keeps its lattice, its rules and its growth', async ({ page }) => {
  test.setTimeout(LIMIT);
  const errors = watchErrors(page);
  await page.goto(await sceneLink(beforeMove('tokyo')));
  await colonyScene(page, 512);
  // The flow strength of the scene since ADR 0054.
  expect(await state(page)).toEqual({ size: [512, 512], lattice: [512, 512], flux: 2.8 });
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await expect(card.getByRole('heading', { name: 'Tokyo rail network' })).toBeVisible();
  await expect(card).toContainText('This link runs an earlier version of the scene, made for the extended model.');
  await card.getByText('About this scene').click();
  for (const chip of ['Model: Extended', 'One agent per cell', 'Growth and shrinkage', 'Flow in the tubes'])
    await expect(card.getByText(chip, { exact: true })).toBeVisible();
  await expect(card.getByText('changed', { exact: true })).toHaveCount(0);
  // The colony of about 50 agents at Tokyo grows: more agents live some steps later.
  const first = await alive(page);
  const colony = first.alive.reduce((a, b) => a + b, 0);
  expect(colony).toBeGreaterThan(20);
  expect(colony).toBeLessThan(2000);
  await grow(page, first.step + GROWN);
  expect(await living(page)).toBeGreaterThan(colony + 20);
  expect(await memory(page)).toBe(512 * 512 * 4);
  expect(errors).toEqual([]);
});

// Rival networks (ADR 0031, 0031): two strains, each with a colony on a food of its own and a flow of its own.
test('Rival networks starts a colony of each strain, and each strain has a flow of its own', async ({ page }) => {
  test.setTimeout(LIMIT);
  const errors = watchErrors(page);
  await open(page, await smallScene({ resolution: 256 }));
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('rival-networks');
  await colonyScene(page, 384);
  const state = await page.evaluate(() => {
    const e = globalThis.physarum;
    return e && { size: [e.sim.width, e.sim.height], strains: e.settings.strains.length, layout: e.settings.layout };
  });
  expect(state).toEqual({ size: [384, 384], strains: 2, layout: 'food' });
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await expect(card.getByRole('heading', { name: 'Rival networks' })).toBeVisible();
  await card.getByText('About this scene').click();
  for (const chip of ['One agent per cell', 'Growth and shrinkage', 'Flow in the tubes'])
    await expect(card.getByText(chip, { exact: true })).toBeVisible();
  await expect(card.getByText('changed', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Start layout')).toHaveValue('food');
  // Each strain starts as a colony of about 50 agents on its own food, and both colonies grow.
  const first = await alive(page);
  expect(first.alive.length).toBeGreaterThanOrEqual(2);
  for (const n of first.alive.slice(0, 2)) {
    expect(n).toBeGreaterThan(20);
    expect(n).toBeLessThan(2000);
  }
  await grow(page, first.step + GROWN);
  const later = (await alive(page)).alive;
  for (const [i, n] of first.alive.slice(0, 2).entries()) expect(later[i]).toBeGreaterThan(n + 20);
  // The simulation holds the memory of a flow for each of the two strains, and for no third one.
  const memories = await page.evaluate(async () => {
    const sim = globalThis.physarum?.sim;
    return sim ? [(await sim.readFlow(0)).length, (await sim.readFlow(1)).length, (await sim.readFlow(2)).length] : [];
  });
  expect(memories).toEqual([384 * 384 * 4, 384 * 384 * 4, 0]);
  expect(errors).toEqual([]);
});

// The picture of the tubes (ADR 0034): its switch below the flow strength changes the view only. With it the picture
// holds another trail than the view of the model, and without it the same.
test('the switch below the flow strength draws the tubes by their flow, and changes the view only', async ({
  page,
}) => {
  test.setTimeout(LIMIT);
  const errors = watchErrors(page);
  // The Maze on the model Extended, its version of before ADR 0147: it starts with the switch on.
  await open(page, await sceneLink(beforeMove('maze')));
  expect(await page.evaluate(() => [globalThis.physarum?.settings.flow, globalThis.physarum?.sim.width])).toEqual([
    true,
    512,
  ]);
  await page.locator('summary', { hasText: 'Flow' }).click();
  const tubes = page.getByRole('checkbox', { name: 'Draw the tubes by their flow', exact: true });
  await expect(tubes).toBeChecked();
  expect(await page.evaluate(() => globalThis.physarum?.settings.showTubes)).toBe(true);
  // How many cells the picture draws with another trail than the view of the model, how many of them with more, and
  // the step. Only a tube draws a cell with more than its trail: without a tube a cell holds a quarter of its trail.
  // The simulation rests while the two are read: on a slow machine it steps between two reads, and every cell would
  // differ.
  const differs = () =>
    page.evaluate(async () => {
      const engine = globalThis.physarum;
      if (!engine) return { cells: -1, more: -1, step: -1 };
      const { sim, paused } = engine;
      engine.paused = true;
      try {
        await sim.finish();
        const [picture, view] = [await sim.readPicture(), await sim.readView()];
        let [cells, more] = [0, 0];
        for (let i = 0; i < view.length; i += 4) {
          if (picture[i] !== view[i]) cells++;
          if ((picture[i] ?? 0) > (view[i] ?? 0)) more++;
        }
        return { cells, more, step: sim.step };
      } finally {
        engine.paused = paused;
      }
    });
  // The colony holds tubes after some steps: their discs then draw many cells with more than their trail.
  await steps(page, TUBES);
  const on = await differs();
  expect(on.step).toBeGreaterThanOrEqual(TUBES);
  expect(on.more).toBeGreaterThan(100);
  const before = on.step;
  await tubes.uncheck();
  await page.waitForFunction(() => globalThis.physarum?.settings.showTubes === false);
  // The same simulation goes on, and the picture is the trail of the view again.
  const off = await differs();
  expect(off.cells).toBe(0);
  expect(off.step).toBeGreaterThanOrEqual(before);
  await expect.poll(async () => (await linked(page))?.showTubes).toBe(false);
  // The card of the scene does not count the switch as a change of the scene.
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await expect(card.getByText('changed', { exact: true })).toHaveCount(0);
  // The help states the rule and its numbers.
  await page.getByRole('button', { name: 'About Draw the tubes by their flow', exact: true }).click();
  await expect(page.getByText(/grows with the fourth root of the conductivity/)).toBeVisible();
  // The switch needs no step: the simulation kept the memory of the flow, and the next read draws the tubes from it.
  await tubes.check();
  await page.waitForFunction(() => globalThis.physarum?.settings.showTubes === true);
  expect((await differs()).more).toBeGreaterThan(100);
  // Without the flow there is no switch: the picture is the trail.
  await page.getByRole('checkbox', { name: 'Flow in the tubes', exact: true }).uncheck();
  await expect(tubes).toHaveCount(0);
  await page.waitForFunction(() => globalThis.physarum?.settings.flow === false);
  expect((await differs()).cells).toBe(0);
  expect(errors).toEqual([]);
});
