// The dialog Scenes, the keys after a click with the mouse, the way back to the last scene and the line of help (ADR
// 0125). The tests start on the small scene and pick scenes with a small grid: each needs a few steps only. The Maze
// runs Slime mold on a larger one (ADR 0147), so a test that needs just some scene takes Two strains.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { GROUPS, presetById, PRESETS } from '../../src/model/presets';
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
/** The scene `id` runs: its food strength, which the small scene and Turing spots do not have. */
const runs = (page: Page, id: string) => foodIs(page, presetById(id)?.settings().foodStrength ?? NaN);

test('keys go to the picture after the mouse, and stay in a list that the keyboard reached', async ({ page }) => {
  const errors = watchErrors(page);
  await openSmallScene(page);
  await preset(page).selectOption('two-networks');
  await runs(page, 'two-networks');
  // A click on the list, and Escape closes its choices. D is no shortcut: it must not pick Dunes. R starts the run again
  // and does not pick Rival networks.
  await preset(page).click();
  await page.keyboard.press('Escape');
  await expect.poll(() => preset(page).evaluate((list) => list.matches(':open'))).toBe(false);
  const before = await restarts(page);
  await page.keyboard.press('d');
  await expect(preset(page)).toHaveValue('two-networks');
  await page.keyboard.press('r');
  await expect.poll(() => restarts(page)).toBe(before + 1);
  await expect(preset(page)).toHaveValue('two-networks');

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
  // The page has no time to write the link with this one before the scene goes.
  await page.mouse.click(360, 400);
  await strokesPainted(page);

  await preset(page).selectOption('two-networks');
  await expect(page.getByRole('status')).toHaveText(
    'Two strains is loaded. Back in the browser brings your drawing back.',
  );
  await runs(page, 'two-networks');
  expect(await strokes(page)).toBe(0);
  await page.goBack();
  await expect(preset(page)).toHaveValue('spots');
  await expect.poll(() => strokes(page)).toBe(2);
  await expect(page.getByRole('status')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.physarum?.settings.speed)).toBe(30);
  await page.mouse.click(420, 400);
  await strokesPainted(page);
  await page.goForward();
  await expect(preset(page)).toHaveValue('two-networks');
  await expect.poll(() => strokes(page)).toBe(0);

  // After a reload the link of the entry must do.
  const entries = await page.evaluate(() => history.length);
  await expect.poll(async () => (await linked())[0]).toBe('two-networks');
  await page.reload();
  await expect(preset(page)).toHaveValue('two-networks');
  await page.goBack();
  await expect(preset(page)).toHaveValue('spots');
  await expect.poll(() => strokes(page), LONG).toBe(3);
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect(errors).toEqual([]);
});

test('scenes on the way through the list fill no history, and one can be picked while the Nebula loads', async ({
  page,
}) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => (release = done));
  await page.route(/\/Nebula-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto((await smallScene()).replace('/#', '/?nebula=tiny#'));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 2, undefined, LONG);
  const name = page.locator('.scene-label .name');
  const entries = () => page.evaluate(() => history.length);
  const first = await entries();
  // At once, as with the arrows in the list.
  await preset(page).evaluate((list: HTMLSelectElement) => {
    for (const id of ['spots', 'closed-rim', 'maze']) {
      list.value = id;
      list.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await expect(name).toHaveText('Maze');
  expect(await entries()).toBe(first + 1);
  await page.goBack();
  await expect(name).toHaveText('Custom settings');
  await page.goForward();
  await expect(name).toHaveText('Maze');

  // The entry of the view becomes the one of the scene, and the list keeps the focus.
  await page.getByRole('button', { name: 'Nebula', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Loading…' })).toBeVisible();
  await preset(page).focus();
  await preset(page).selectOption('spots');
  await expect(page.getByRole('button', { name: 'Nebula', exact: true })).toBeVisible();
  await expect(preset(page)).toBeFocused();
  expect(await page.evaluate(() => location.hash)).not.toContain('nebula');
  expect(await entries()).toBe(first + 2);
  await page.goBack();
  await expect(name).toHaveText('Maze');

  // The dialog Scenes does not wait below the view.
  await page.getByRole('button', { name: 'Nebula', exact: true }).click();
  await page.keyboard.press('g');
  await expect(dialog(page)).toBeVisible();
  release();
  await expect(page.getByRole('dialog', { name: 'Nebula' })).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Nebula' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Nebula', exact: true })).toBeFocused();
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
  await expect.poll(focused).toContain('Living dish');
  await page.keyboard.press('ArrowRight');
  expect(await focused()).toContain('Three strains');
  await page.keyboard.press('ArrowDown');
  expect(await focused()).toContain('Wide weave');
  await page.keyboard.press('ArrowUp');
  expect(await focused()).toContain('Three strains');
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
  await runs(page, 'maze');
  expect(errors).toEqual([]);
});

test('Scenes and Learn open again at once after they closed', async ({ page }) => {
  await openSmallScene(page);
  // The browser says in a later task that a dialog is closed. This opens it again before that task.
  const again = (name: string) =>
    page.evaluate(async (label) => {
      const open = [...document.querySelectorAll<HTMLElement>('header button')].find(
        (b) => b.innerText.trim() === label,
      );
      const shut = [...document.querySelectorAll<HTMLElement>('dialog[open] button')].find(
        (b) => b.innerText === 'Close',
      );
      if (!open || !shut) throw new Error('no button');
      shut.click();
      await Promise.resolve();
      open.click();
      await new Promise((done) => setTimeout(done, 100));
    }, name);
  for (const name of ['Scenes', 'Learn']) {
    const open = page.getByRole('dialog', { name });
    await page.getByRole('button', { name, exact: true }).click();
    await expect(open).toBeVisible();
    await again(name);
    await expect(open).toBeVisible();
    // The key Escape asks first, and the state changes with the question.
    await page.evaluate(() => {
      document.querySelector('dialog[open]')?.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    await expect(open).toBeHidden();
  }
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
  // The empty space below the names is a part of the dialog. A click on a button of the bar above opens what it says.
  await page.setViewportSize({ width: 1280, height: 1400 });
  await button.click();
  await page.mouse.click(640, 1370);
  await expect(dialog(page)).toBeVisible();
  const settings = page.locator('header').getByRole('button', { name: 'Settings', includeHidden: true });
  await expect(settings).toHaveText('Settings');
  const learn = await page.locator('header button', { hasText: 'Learn' }).boundingBox();
  await page.mouse.click((learn?.x ?? 0) + 9, (learn?.y ?? 0) + 9);
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('dialog[open]')).toHaveAttribute('aria-labelledby', 'learn-title');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'All scenes with pictures' }).click();
  await dialog(page)
    .getByRole('button', { name: /^Rival networks Two colonies/ })
    .click();
  await expect(preset(page)).toHaveValue('rival-networks');
  await expect(dialog(page)).toBeHidden();
  await button.click();
  await expect(dialog(page).locator('[aria-current]')).toHaveCount(2);
  await dialog(page)
    .getByRole('button', { name: /^Nebula/ })
    .click();
  await page.waitForFunction(() => (globalThis.nebula?.time ?? 0) > 0.05, undefined, LONG);
  await page.goBack();
  await expect(page.getByRole('dialog', { name: 'Nebula' })).toBeHidden();
  await expect(preset(page)).toHaveValue('rival-networks');
  // Back changes the scene behind the dialog, so the dialog goes.
  await page.keyboard.press('g');
  await expect(dialog(page)).toBeVisible();
  await page.goBack();
  await expect(dialog(page)).toBeHidden();
  await expect(preset(page)).not.toHaveValue('rival-networks');
});

test('the line of help goes with the first stroke of a tool', async ({ page }) => {
  await openSmallScene(page);
  const help = page.getByText('Pick a tool below and draw on the picture. H hides all controls.');
  await expect(help).toBeVisible();
  // To move the picture is no drawing yet.
  await page.mouse.move(300, 400);
  await page.mouse.down();
  await page.mouse.move(340, 420);
  await page.mouse.up();
  await page.mouse.wheel(0, 100);
  await expect(help).toBeVisible();
  // A circuit has switches, not tools.
  await preset(page).selectOption('stair-light');
  await expect(help).toBeHidden();
  await preset(page).selectOption('two-networks');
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
    const phone = width === 375;
    if (phone) await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: phone ? 'All scenes with pictures' : 'Scenes', exact: true }).click();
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
    // The last name comes into view.
    const last = dialog(page).getByRole('button', { name: 'Dot grid' });
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(dialog(page)).toBeHidden();
    // On a phone the settings would hide the new scene.
    await expect(page.locator('#settings')).toHaveCount(phone ? 0 : 1);
    await page.getByRole('button', { name: 'Scenes', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog(page)).toBeHidden();
  });
