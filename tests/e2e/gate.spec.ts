// The slime gate OR and AND (ADR 0121): the switches of its card, the table and a link that keeps the inputs. A run needs
// 8,000 steps for its verdict, too many for the CPU of CI: the unit tests hold the verdict, the study holds the counts.
import { expect, test, type Page } from '@playwright/test';
import { smallScene, watchErrors } from './helpers';

const card = (page: Page) => page.getByRole('region', { name: 'Scene', exact: true });
const input = (page: Page, name: 'x' | 'y') =>
  card(page).getByRole('switch', { name: new RegExp(`^Input ${name}\\b`) });

/** The strains that have living agents, once the gate runs for more than 5 steps. */
const strains = (page: Page) =>
  page.evaluate(async () => {
    const e = globalThis.physarum;
    if (!e || e.busy || e.sim.width !== 576 || e.sim.step <= 5) return undefined;
    const living = (await e.sim.readAgents()).filter((a) => (a.bits & 4) !== 0);
    return [...new Set(living.map((a) => a.bits & 3))].sort();
  });

/** The row of the table that is marked: the inputs x and y, the wanted OR and AND, and the runs of this visit. */
const row = (page: Page) => card(page).locator('tr[aria-current="true"] td');

test('the slime gate: a switch starts it with one colony, the table marks the row, and a link keeps the inputs', async ({
  page,
  context,
}) => {
  test.slow(); // two starts of the app (link.spec.ts)
  const errors = watchErrors(page);
  await page.goto(await smallScene({ resolution: 256 }));
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
  await page.getByRole('combobox', { name: 'Preset' }).selectOption('gate-or-and');
  await expect(card(page).getByRole('heading', { name: 'Slime gate: OR and AND' })).toBeVisible();
  await expect.poll(() => strains(page), { timeout: 120_000 }).toEqual([0, 1]);
  await expect(input(page, 'x')).toBeChecked();
  await expect(input(page, 'y')).toBeChecked();
  await expect(row(page)).toHaveText(['1', '1', '1', '1', '0', '0']);
  // The open panel covers no name of the picture: the gate takes the free part of the canvas.
  const panel = await page.locator('#settings').boundingBox();
  for (const name of ['x = 1', 'y = 1', /^OR = [01]$/, /^AND = [01]$/, /^step [\d,]+ of 8,000$/]) {
    const box = await page.locator('.gate-labels').getByText(name).boundingBox();
    expect(box && box.x >= 0 && box.x + box.width, String(name)).toBeLessThan(panel?.x ?? 0);
  }

  const restarts = await page.evaluate(() => globalThis.physarum?.restarts ?? 0);
  await input(page, 'y').uncheck();
  await expect(row(page)).toHaveText(['1', '0', '1', '0', '0', '0']);
  await expect.poll(() => page.evaluate(() => globalThis.physarum?.restarts ?? 0)).toBeGreaterThan(restarts);
  await expect.poll(() => strains(page), { timeout: 120_000 }).toEqual([0]);
  await expect(card(page).getByText(/Still growing: step [\d,]+ of 8,000/)).toBeVisible();
  // Another input is no change of the scene, and the names over the picture show it.
  await expect(card(page).getByText('changed', { exact: true })).toBeHidden();
  await expect(page.getByText('y = 0', { exact: true })).toBeVisible();

  // The Cut tool takes agents away: the run is no longer the measured one.
  const changed = card(page).getByText('This run is not the measured scene');
  await expect(changed).toBeHidden();
  await page.getByRole('radio', { name: 'Cut', exact: true }).click();
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await expect(changed).toBeVisible();
  await page.mouse.up();

  const kept = () => page.evaluate(() => location.hash);
  // The address follows a change a moment later.
  await expect.poll(kept).toMatch(/&e=/);
  let hash = '';
  await expect
    .poll(
      async () => {
        const [last, now] = [hash, await kept()];
        hash = now;
        return now === last;
      },
      { intervals: [1000] },
    )
    .toBe(true);
  expect(errors).toEqual([]);
  await page.close();

  const other = await context.newPage();
  const otherErrors = watchErrors(other);
  await other.goto(`/${hash}`);
  await expect.poll(() => strains(other), { timeout: 120_000 }).toEqual([0]);
  await expect(input(other, 'x')).toBeChecked();
  await expect(input(other, 'y')).not.toBeChecked();
  await expect(row(other)).toHaveText(['1', '0', '1', '0', '0', '0']);
  await expect(card(other).getByText('changed', { exact: true })).toBeHidden();
  expect(otherErrors).toEqual([]);
});
