import { expect, test } from '@playwright/test';
import { openSmallScene, smallScene, watchErrors } from './helpers';

// Every box that the app opens over the picture closes by a cross or by itself (ADR 0139).

test('the text about a tool goes with a press, with the pointer and after the time to read it', async ({ page }) => {
  const errors = watchErrors(page);
  await openSmallScene(page);
  const tip = page.locator('.tip');
  const wall = page.getByRole('radio', { name: 'Wall' });
  await expect(wall).toHaveAccessibleDescription(/Draw walls/);
  await wall.hover();
  await expect(tip).toContainText('Draw walls');
  // Clear of its control and inside the window.
  const [t, b, view] = [await tip.boundingBox(), await wall.boundingBox(), page.viewportSize()];
  if (!t || !b || !view) throw new Error('no box');
  expect(t.y + t.height).toBeLessThanOrEqual(b.y);
  expect(t.x).toBeGreaterThanOrEqual(0);
  expect(t.x + t.width).toBeLessThanOrEqual(view.width);
  await wall.click();
  await expect(tip).toHaveCount(0);
  // The pointer still rests there: the text stays away.
  await page.waitForTimeout(1000);
  await expect(tip).toHaveCount(0);

  const reset = page.getByRole('button', { name: 'Reset', exact: true });
  await reset.hover();
  await expect(tip).toHaveText('R');
  await page.mouse.move(view.width / 2, view.height / 2);
  await expect(tip).toHaveCount(0);
  // By itself, with the pointer still on the control: 4 s for a short text.
  await reset.hover();
  await expect(tip).toHaveText('R');
  await expect(tip).toHaveCount(0, { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('a notice closes by its cross', async ({ page }) => {
  await openSmallScene(page);
  // The tool finds no dead agent in this scene; its notice stays 14 s, longer than the wait below.
  await page.getByRole('radio', { name: 'Inoculate' }).click();
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('no canvas');
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down();
  await expect(page.locator('.notice')).toContainText('All agents of strain A are alive.', { timeout: 60_000 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Close the notice' }).click();
  await expect(page.locator('.notice')).toHaveCount(0, { timeout: 3000 });
});

test('the legend of the scent closes by its cross, the glow stays, and the switch brings the legend back', async ({
  page,
}) => {
  await openSmallScene(page);
  const scent = page.getByRole('button', { name: 'Scent', exact: true });
  const legend = page.getByRole('figure', { name: 'Scent per cell' });
  await scent.click();
  await legend.getByRole('button', { name: 'Close the legend' }).click();
  await expect(legend).toHaveCount(0);
  await expect(scent).toHaveAttribute('aria-pressed', 'true');
  await scent.click();
  await scent.click();
  await expect(legend).toBeVisible();
});

test('the line of help closes by its cross', async ({ page }) => {
  await openSmallScene(page);
  const help = page.getByText('Pick a tool below');
  await expect(help).toBeVisible();
  await page.getByRole('button', { name: 'Close the help' }).click();
  await expect(help).toHaveCount(0);
});

test('the message of a failure closes by its cross', async ({ page }) => {
  await page.goto(await smallScene());
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  await page.evaluate(() => globalThis.physarum?.onError?.(new Error('test failure')));
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('test failure');
  await alert.getByRole('button', { name: 'Close the message' }).click();
  await expect(alert).toHaveCount(0);
});
