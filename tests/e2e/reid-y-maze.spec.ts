// The Y-maze of Reid et al. 2012 with the rules of the growth front (ADR 0088): with slime on one arm, the colony
// grows into the other arm. These rules are in the version of the scene on the model Extended: the scene of today runs
// Slime mold (ADR 0147), where the slime itself repels. CI shares the e2e tests out to its shards by their count, in
// the order of the files. The name of the file puts this test, which takes 7 minutes and more there, beside short
// tests, and apart from the slow test of veins.spec.ts (ADR 0128).
import { expect, test, type Page } from '@playwright/test';
import { beforeMove } from '../../src/model/before';
import { decodeLink } from '../../src/model/url';
import { yMaze } from '../../src/model/y-maze';
import { sceneLink, watchErrors } from './helpers';

// From step ARMS on, the territory of the colony covers more of the blank arm than of the arm with slime, by 1.47 times
// or more in each of 40 runs on the GPU of an M3 Pro (`bash research/front/e4.sh y`; 1.07 at step 1,500). The test asks
// for MARGIN times. In the app a run with a seed by chance gave 1.28 to 4.5 times in 80 runs, and once 1.18 (2026-12-31), so the
// test gives the scene the seed SEED. The colony reaches the first food only after 2,825 to 3,670 steps.
const ARMS = 1800;
const MARGIN = 1.2;
const SEED = 2 ** 31;
// SwiftShader, the GPU of CI, runs the scene at 2.2 steps per second in the app, which draws in every step, and at 16
// steps per second without the picture, in the image of CI on 4 cores of an M3 Pro (ADR 0088, decision 7); GitHub is
// about three times slower (ADR 0010). So the test pauses the app and steps the scene itself, 50 steps at a time: 1,800
// steps take about 2 minutes there. The limit guards against a scene that stands still.
const LIMIT = 1_500_000;

const linked = async (page: Page) => (await decodeLink(await page.evaluate(() => location.hash.slice(1))))?.settings;

test('the Y-maze with slime on Extended: the colony grows into the blank arm, and the Slime section holds the avoidance', async ({
  page,
}) => {
  test.setTimeout(LIMIT);
  const errors = watchErrors(page);
  await page.goto(await sceneLink(beforeMove('y-maze'), { seed: SEED }));
  await page.waitForFunction(() => globalThis.physarum?.sim.width === 129, undefined, { timeout: 150_000 });
  const card = page.getByRole('region', { name: 'Scene', exact: true });
  await expect(card.getByRole('heading', { name: 'Y-maze with slime' })).toBeVisible();
  await expect(card).toContainText('This link runs an earlier version of the scene, made for the extended model.');
  // The rules of the growth front are on, and the Slime section shows the avoidance with its defaults.
  await page.locator('summary', { hasText: 'Flow' }).click();
  await expect(page.getByRole('checkbox', { name: 'Rules of the growth front', exact: true })).toBeChecked();
  await page.locator('summary', { hasText: 'Slime' }).click();
  await expect(page.getByLabel('Weight on slime value')).toHaveValue('0.025');
  await expect(page.getByLabel('Reach to fresh ground value')).toHaveValue('6');
  // The colony starts on the base and grows into both arms; the arm with slime is the left one.
  const { left, right } = yMaze().arm;
  const arms = await page.evaluate(
    async ({ left, right, to }) => {
      const engine = globalThis.physarum;
      if (!engine) return { left: -1, right: -1, step: -1, seed: -1 };
      engine.paused = true;
      const sim = engine.sim;
      while (sim.step < to) {
        sim.run(Math.min(50, to - sim.step));
        await sim.finish();
      }
      const territory = await sim.readTerritory();
      const cover = (cells: number[]) => cells.filter((c) => ((territory[c] ?? 0) & 1) !== 0).length;
      return { left: cover(left), right: cover(right), step: sim.step, seed: engine.settings.seed };
    },
    { left, right, to: ARMS },
  );
  expect(arms.step).toBe(ARMS);
  expect(arms.seed).toBe(SEED);
  expect(arms.right).toBeGreaterThan(MARGIN * arms.left);
  // The link holds the avoidance while the rules are on.
  const weight = page.getByLabel('Weight on slime value');
  await weight.fill('1');
  await weight.press('Enter');
  await expect.poll(async () => (await linked(page))?.slimeWeight).toBe(1);
  // Without the rules the Slime section names their switch, and the link holds no avoidance.
  await page.getByRole('checkbox', { name: 'Rules of the growth front', exact: true }).uncheck();
  await expect(page.getByLabel('Weight on slime value')).toHaveCount(0);
  await expect(page.getByLabel('Reach to fresh ground value')).toHaveCount(0);
  await expect(
    page.getByText(/The weight of slime for the growth front needs the switch Rules of the growth front/),
  ).toBeVisible();
  await expect.poll(async () => (await linked(page))?.slimeWeight).toBe(0.025);
  expect(errors).toEqual([]);
});
