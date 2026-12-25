// The dialog Scenes, the keys after a click with the mouse, the way back to the last scene and the line of help (ADR
// 0125). The tests start on the small scene and pick scenes with a small grid: each needs a few steps only.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { GROUPS, PRESETS } from '../../src/model/presets';
import { decodeLink } from '../../src/model/url';
import { openSmallScene, smallScene, strokesPainted, watchErrors } from './helpers';

const LONG = { timeout: 120_000 };
const preset = (page: Page) => page.getByRole('combobox', { name: 'Preset' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Scenes' });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Simulation controls' });
const restarts = (page: Page) => page.evaluate(() => globalThis.physarum?.restarts ?? 0);
/** The strokes that the user has painted. */
const strokes = (page: Page) =>
  page.evaluate(() => globalThis.physarum?.envList().filter((e) => e.grid !== undefined).length);
const foodIs = (page: Page, foodStrength: number) =>
  page.waitForFunction(
    (f) => globalThis.physarum?.settings.foodStrength === f && !globalThis.physarum.busy,
    foodStrength,
    LONG,
  );
const MAZE_FOOD = PRESETS.find((p) => p.id === 'maze')?.settings().foodStrength ?? 0;

test('keys go to the picture after the mouse, and stay in a list that the keyboard reached', async ({ page }) => {
  const errors = watchErrors(page);
  await openSmallScene(page);
  await preset(page).click();
  await page.keyboard.press('Escape'); // the choices close
  await preset(page).click();
  await preset(page).selectOption('maze');
  await page.keyboard.press('Escape');
  await foodIs(page, MAZE_FOOD);
  // A click on the list itself, and then R: the run starts again, and the list picks no scene with an R.
  await preset(page).click();
  await page.keyboard.press('Escape');
  await preset(page).dispatchEvent('pointerdown');
  const before = await restarts(page);
  await page.keyboard.press('r');
  await expect.poll(() => restarts(page)).toBe(before + 1);
  await expect(preset(page)).toHaveValue('maze');

  // Space pauses after a click on a button, and does not press the button again.
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.keyboard.press(' ');
  await page.waitForFunction(() => globalThis.physarum?.paused);

  // The keyboard: the list keeps its keys. No name begins with H.
  await page.keyboard.press('Tab');
  await preset(page).focus();
  await page.keyboard.press('h');
  await expect(toolbar(page)).toBeVisible();
  await page.getByLabel('Speed value').click();
  await page.keyboard.press('h');
  await expect(toolbar(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Back returns the scene before with its drawing, and Forward the one after', async ({ page }) => {
  const errors = watchErrors(page);
  await openSmallScene(page);
  await preset(page).selectOption('spots');
  await page.waitForFunction(() => globalThis.physarum?.settings.collisions === true && !globalThis.physarum.busy);
  await page.getByRole('radio', { name: 'Food' }).click();
  await page.mouse.click(300, 400);
  await strokesPainted(page);
  expect(await strokes(page)).toBe(1);
  await page.getByLabel('Speed value').fill('30');
  await page.getByLabel('Speed value').press('Enter');
  // The page writes the link a moment after a change.
  const linked = async () => {
    const link = await decodeLink(await page.evaluate(() => location.hash.slice(1)));
    return [link?.drawing?.scene, link?.drawing?.strokes.length, link?.settings.speed];
  };
  await expect.poll(linked).toEqual(['spots', 1, 30]);

  await preset(page).selectOption('maze');
  await expect(page.getByRole('status')).toHaveText('Maze is loaded. Back in the browser brings your drawing back.');
  await foodIs(page, MAZE_FOOD);
  expect(await strokes(page)).toBe(0);
  await page.goBack();
  await expect(preset(page)).toHaveValue('spots');
  await expect.poll(() => strokes(page)).toBe(1);
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.physarum?.settings.speed)).toBe(30);
  await page.goForward();
  await expect(preset(page)).toHaveValue('maze');
  await expect.poll(() => strokes(page)).toBe(0);

  // After a reload the link of the entry must do.
  const entries = await page.evaluate(() => history.length);
  await expect.poll(async () => (await linked())[0]).toBe('maze');
  await page.reload();
  await expect(preset(page)).toHaveValue('maze');
  await page.goBack();
  await expect(preset(page)).toHaveValue('spots');
  await expect.poll(() => strokes(page), LONG).toBe(1);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect(errors).toEqual([]);
});

test('Scenes shows twelve pictures and every scene by its name, and opens one by the keyboard', async ({ page }) => {
  const errors = watchErrors(page);
  const pictures: string[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('.webp')) pictures.push(r.url());
  });
  await openSmallScene(page);
  const button = page.getByRole('button', { name: 'Scenes', exact: true });
  await button.focus();
  expect(pictures).toEqual([]);
  await page.keyboard.press('g');
  await expect(dialog(page)).toBeVisible();
  const images = dialog(page).locator('img');
  await expect(images).toHaveCount(12);
  await expect
    .poll(() => images.evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth === 600)))
    .toBe(true);
  expect(new Set(pictures).size).toBe(12);
  expect(await dialog(page).locator('.name').allInnerTexts()).toEqual(PRESETS.map((p) => p.name));
  expect(await dialog(page).getByRole('heading').allInnerTexts()).toEqual(GROUPS.map((g) => g.label));
  const axe = await new AxeBuilder({ page }).include('dialog[open]').analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);

  // The arrows go from picture to picture and down to the names.
  const focused = () => page.evaluate(() => document.activeElement?.textContent.trim() ?? '');
  await expect.poll(focused).toContain('Three strains');
  await page.keyboard.press('ArrowRight');
  expect(await focused()).toContain('Closed rim');
  await page.keyboard.press('ArrowDown');
  expect(await focused()).toContain('Paris');
  await page.keyboard.press('ArrowUp');
  expect(await focused()).toContain('Closed rim');
  await page.keyboard.press('End');
  expect(await focused()).toBe('Dot grid');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(button).toBeFocused();

  await page.keyboard.press('Enter');
  await dialog(page).getByRole('button', { name: 'Maze', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(preset(page)).toHaveValue('maze');
  await foodIs(page, MAZE_FOOD);
  expect(errors).toEqual([]);
});

test('a picture opens its scene, the one of the Nebula its view, and a click beside the dialog closes it', async ({
  page,
}) => {
  await page.goto((await smallScene()).replace('/#', '/?nebula=tiny#'));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 2, undefined, LONG);
  const button = page.getByRole('button', { name: 'Scenes', exact: true });
  await button.click();
  await expect(dialog(page)).toBeVisible();
  await page.mouse.click(700, 6);
  await expect(dialog(page)).toBeHidden();

  await page.getByRole('button', { name: 'All scenes with pictures' }).click();
  await dialog(page)
    .getByRole('button', { name: /^Food ring One colony/ })
    .click();
  await expect(preset(page)).toHaveValue('food-ring');
  await expect(dialog(page)).toBeHidden();
  await button.click();
  await expect(dialog(page).locator('[aria-current]')).toHaveCount(2);
  await dialog(page)
    .getByRole('button', { name: /^Nebula/ })
    .click();
  await page.waitForFunction(() => (globalThis.nebula?.time ?? 0) > 0.05, undefined, LONG);
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Nebula' })).toBeHidden();
  await expect(preset(page)).toHaveValue('food-ring');
});

test('the line of help goes with the first action on the picture', async ({ page }) => {
  await openSmallScene(page);
  const help = page.getByText('Pick a tool below and draw on the picture. H hides all controls.');
  await expect(help).toBeVisible();
  await page.getByRole('radio', { name: 'Food' }).click();
  await page.keyboard.press('v');
  await expect(help).toBeHidden();
  await page.keyboard.press('v');
  await expect(help).toBeVisible();
  await page.mouse.click(300, 400);
  await expect(help).toBeHidden();
  // Style and Speed come first in the settings (ADR 0125).
  const labels = await page.locator('#settings label').evaluateAll((all) => all.map((l) => l.textContent.trim()));
  expect(labels.slice(0, 3).map((l) => l.split(/\s/)[0])).toEqual(['Style', 'Speed', 'Preset']);
});

for (const [width, height] of [
  [375, 812],
  [812, 375],
  [1280, 800],
] as const)
  test(`the dialog Scenes fits the window (${width} × ${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openSmallScene(page);
    await page.getByRole('button', { name: 'Scenes', exact: true }).click();
    await expect(dialog(page)).toBeVisible();
    const box = await dialog(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        right: innerWidth - r.right,
        bottom: innerHeight - r.bottom,
        wide: el.scrollWidth - el.clientWidth,
      };
    });
    expect(Math.min(box.left, box.right, box.bottom)).toBeGreaterThanOrEqual(0);
    expect(box.wide).toBe(0);
    // The last name comes into view above the button Close.
    const last = dialog(page).getByRole('button', { name: 'Dot grid' });
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(dialog(page)).toBeHidden();
    await page.getByRole('button', { name: 'Scenes', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog(page)).toBeHidden();
  });
