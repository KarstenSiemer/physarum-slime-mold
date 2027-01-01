// A scene of Jones runs on the lattice of its figure (ADR 0026): the grid choice, the hint with its way back, the
// link, and tools on the letterboxed view. Transport network and Steiner tree on Jones have 200 × 200 cells and few
// agents: fast on SwiftShader in CI. Steiner tree and Shortest path moved to another model (ADR 0147): here they run as
// they were before, on the model Jones.
import { expect, test, type Page } from '@playwright/test';
import { beforeMove } from '../../src/model/before';
import type { Settings } from '../../src/model/params';
import { presetById, shapeRevision, type Preset } from '../../src/model/presets';
import { decodeLink, encodeLink } from '../../src/model/url';
import { sceneLink, watchErrors } from './helpers';

const card = (page: Page) => page.getByRole('region', { name: 'Scene', exact: true });
const grid = (page: Page) => page.getByRole('combobox', { name: 'Grid' });
const hint = (page: Page) => page.locator('#lattice-help');

/** The grid the engine runs, once no rebuild is going on. */
const simGrid = (page: Page) =>
  page.evaluate(() => {
    const e = globalThis.physarum;
    return e && !e.busy ? [e.sim.width, e.sim.height] : undefined;
  });

const scene = (id: string) => {
  const p = presetById(id);
  if (!p) throw new Error(`no scene ${id}`);
  return p;
};

/** A scene on 200 × 200 cells from a link, paused: one page load (a new WebGPU device on SwiftShader takes seconds). */
async function openOn200(page: Page, p: Preset, query: string) {
  await page.goto(await sceneLink(p, {}, query));
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([200, 200]);
  // Paused, a frame only draws: on SwiftShader in CI that keeps input and reads fast.
  await page.getByRole('button', { name: 'Pause' }).click();
}

/**
 * The lattice in the page address. App.svelte writes the address 400 ms after a change, and later while the page is
 * busy with the start of a simulation, so a test polls this until it follows.
 */
const linkedLattice = async (page: Page) =>
  (await decodeLink(await page.evaluate(() => location.hash.slice(1))))?.settings.lattice;

for (const [backend, query] of [
  ['WebGPU', ''],
  ['WebGL2', '?backend=webgl2'],
] as const) {
  test(`a scene of Jones keeps its lattice; another grid shows why, and the hint’s button restores it (${backend})`, async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await openOn200(page, scene('network'), query);
    await expect(grid(page)).toHaveValue('200x200');
    await expect(grid(page).locator('option:checked')).toHaveText('200 × 200 cells, as in the paper');
    await expect(hint(page)).toBeHidden();
    await expect(card(page).getByText('changed', { exact: true })).toBeHidden();

    await grid(page).selectOption('256');
    await expect.poll(() => simGrid(page), { timeout: 120_000 }).not.toEqual([200, 200]);
    await expect(hint(page)).toContainText('This grid has 256 cells on the long side.');
    await expect(hint(page)).toContainText('For this figure, Jones used 200 × 200 cells.');
    await expect(hint(page)).toContainText('Sensor distance and Step size');
    await expect(hint(page)).toContainText('the pattern keeps its size in cells');
    await expect(grid(page)).toHaveAttribute('aria-describedby', 'lattice-help');
    await expect(card(page).getByText('changed', { exact: true })).toBeVisible();
    await expect(card(page)).toContainText('You changed the scene.');
    // The grid choice still lists the paper's lattice.
    await expect(grid(page).locator('option[value="200x200"]')).toHaveText('200 × 200 cells, as in the paper');
    // The link holds the grid shaped like the screen.
    await expect.poll(() => linkedLattice(page), { timeout: 30_000 }).toBeNull();

    // The button removes itself with the hint: the focus goes to the grid choice.
    await hint(page).getByRole('button', { name: 'Use 200 × 200 cells' }).click();
    await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([200, 200]);
    await expect(hint(page)).toBeHidden();
    await expect(grid(page)).toHaveValue('200x200');
    await expect(grid(page)).toBeFocused();
    await expect(card(page).getByText('changed', { exact: true })).toBeHidden();

    // The link holds the lattice. The tests below open such links.
    await expect.poll(() => linkedLattice(page), { timeout: 30_000 }).toEqual([200, 200]);
    expect(errors).toEqual([]);
  });

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 375, height: 812 },
  ])
    test(`a tool paints the cell under the pointer on a letterboxed lattice (${backend}, ${viewport.width} px)`, async ({
      page,
    }) => {
      const errors = watchErrors(page);
      await page.setViewportSize(viewport);
      // A link opens the scene on a phone too, where the settings start closed.
      await openOn200(page, beforeMove('steiner'), query);
      const box = await page.locator('canvas').boundingBox();
      if (!box) throw new Error('no canvas');
      // The lattice fills the short side of the part that the open panel leaves free, in its middle (ADR 0148). On a phone
      // the panel is closed, and the lattice has the whole canvas.
      const wide = viewport.width > 720;
      const place = async () => {
        const settings = page.locator('#settings');
        const panel = (await settings.count()) > 0 ? await settings.boundingBox() : null;
        const free = panel ? panel.x - box.x : box.width;
        const px = Math.min(free, box.height) / 200;
        return { px, left: box.x + (free - 200 * px) / 2, top: box.y + (box.height - 200 * px) / 2, panel };
      };
      const { px, left, top, panel } = await place();
      expect(panel !== null).toBe(wide);
      const edits = () => page.evaluate(() => globalThis.physarum?.envList().length);
      expect(await edits()).toBe(4);
      await page.getByRole('radio', { name: 'Food' }).click();
      const [cx, cy] = viewport.width > viewport.height ? [70, 120] : [100, 60];
      await page.mouse.click(left + (cx + 0.5) * px, top + (cy + 0.5) * px);
      await expect.poll(edits).toBe(5);
      const food = (x: number, y: number) =>
        page.evaluate(
          async ([i, j]) => {
            const env = (await globalThis.physarum?.sim.readEnv()) ?? new Uint8Array();
            return env[(j * 200 + i) * 4 + 1] ?? 0;
          },
          [x, y] as const,
        );
      // One read of the environment took 3.6 s on GitHub (PR #32): the default 5 s of expect left room for one read.
      await expect.poll(() => food(cx, cy), { timeout: 60_000 }).toBeGreaterThan(0);
      // The free space beside the dish's lattice paints nothing.
      const [fx, fy] =
        viewport.width > viewport.height
          ? [box.x + (left - box.x) / 2, top + 100 * px]
          : [left + 100 * px, box.y + (top - box.y) / 2 + 40];
      await page.mouse.click(fx, fy);
      await page.waitForTimeout(300);
      expect(await edits()).toBe(5);
      if (wide) {
        // Without the panel the lattice moves to the middle of the window.
        await page.getByRole('button', { name: 'Hide settings' }).click();
        await expect(page.locator('#settings')).toHaveCount(0);
        const middle = await place();
        expect(middle.left).toBeGreaterThan(left + 50);
        await page.mouse.click(middle.left + 130.5 * middle.px, middle.top + 120.5 * middle.px);
        await expect.poll(edits).toBe(6);
        await expect.poll(() => food(130, 120), { timeout: 60_000 }).toBeGreaterThan(0);
      }
      expect(errors).toEqual([]);
    });
}

test('a scene without a lattice shows no hint and no lattice of a paper', async ({ page }) => {
  const errors = watchErrors(page);
  // The Maze of before ADR 0147 had no lattice. On 256 cells it is cheap on SwiftShader in CI.
  await page.goto(await sceneLink(beforeMove('maze'), { resolution: 256 }));
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([256, 144]);
  await expect(card(page).getByRole('heading', { name: 'Maze' })).toBeVisible();
  await expect(hint(page)).toBeHidden();
  await expect(grid(page)).not.toHaveAttribute('aria-describedby');
  await expect(grid(page).locator('option', { hasText: '×' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

// The Maze of today has a grid of its own, which comes from the size of the experiment and not from a figure of Jones.
test('on another grid the Maze names its own grid and no paper, and the button brings the grid and the walls back', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(await sceneLink(scene('maze'), { lattice: null, resolution: 256 }));
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([256, 144]);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(card(page)).toContainText('This link changes the scene.');
  await expect(grid(page).locator('option[value="768x480"]')).toHaveText('768 × 480 cells, the scene’s grid');
  await expect(hint(page)).toContainText('This grid has 256 cells on the long side.');
  await expect(hint(page)).toContainText('The scene was made for 768 × 480 cells.');
  await expect(hint(page)).not.toContainText(/Jones|paper/);
  /** The share of the cells with a wall, and with food. */
  const shares = () =>
    page.evaluate(async () => {
      const env = (await globalThis.physarum?.sim.readEnv()) ?? new Uint8Array(4);
      const n = [0, 0];
      for (let i = 0; i < env.length; i += 4) for (const k of [0, 1]) if (env[i + k]) n[k] = (n[k] ?? 0) + 1;
      return n.map((v) => v / (env.length / 4));
    });
  const coarse = await shares();
  await hint(page).getByRole('button', { name: 'Use 768 × 480 cells' }).click();
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([768, 480]);
  await expect(hint(page)).toBeHidden();
  await expect(card(page).getByText('changed', { exact: true })).toBeHidden();
  // The same walls and foods, as the same share of another number of cells.
  const fine = await shares();
  for (const k of [0, 1]) {
    expect(fine[k]).toBeGreaterThan(0);
    expect(Math.abs((coarse[k] ?? 0) / (fine[k] ?? 0) - 1), k ? 'food' : 'walls').toBeLessThan(0.25);
  }
  expect(errors).toEqual([]);
});

test('an old link of a scene of Jones opens as it was made, on a grid shaped like the screen, with the hint', async ({
  page,
}) => {
  const errors = watchErrors(page);
  // A link of Shortest path from before lattices: its settings hold no lattice, and grid 256 (ADR 0026).
  const p = beforeMove('shortest-path');
  const old: Partial<Settings> = { ...p.settings(), resolution: 256, speed: 240 };
  delete old.lattice;
  // Revision 0 of its shapes, the foods of before ADR 0027.
  const drawing = { scene: p.id, revision: 0, origins: [0], shapes: [true, true], strokes: [] };
  const { hash } = await encodeLink(old as Settings, drawing);
  await page.goto(`/#${hash}`);
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 0, undefined, { timeout: 120_000 });
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([256, 144]);
  await expect(card(page).getByRole('heading', { name: 'Shortest path' })).toBeVisible();
  await expect(card(page).getByText('changed', { exact: true })).toBeVisible();
  // The receiver changed nothing: the link did. It is older than the move of the scene to another model (ADR 0147).
  await expect(card(page)).toContainText(
    'This link runs an earlier version of the scene, made for the Jones model, with changes.',
  );
  expect(await page.evaluate(() => globalThis.physarum?.settings.model)).toBe('jones');
  await expect(hint(page)).toContainText('This grid has 256 cells on the long side.');
  await expect(hint(page)).toContainText('For this figure, Jones used 200 × 200 cells.');
  // It paints the foods it was made with, 57.6 cells left and right of the middle (revision 0, ADR 0027).
  const foods = () => page.evaluate(() => globalThis.physarum?.envList().map((e) => e.from[0]));
  expect(await foods()).toEqual([-0.288, 0.288]);
  await hint(page).getByRole('button', { name: 'Use 200 × 200 cells' }).click();
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([200, 200]);
  await expect(grid(page).locator('option:checked')).toHaveText('200 × 200 cells, as in the paper');
  // In the earlier version its foods of that time are no change. The scene of today has the foods of Fig. 18.
  await expect(card(page).getByText('changed', { exact: true })).toBeHidden();
  await expect(card(page)).toContainText('This is an earlier version of the scene, made for the Jones model.');
  expect(await foods()).toEqual([-0.288, 0.288]);
  await card(page).getByRole('button', { name: 'Load the scene of today' }).click();
  await expect.poll(foods, { timeout: 120_000 }).toEqual([-0.255, 0.255]);
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([416, 416]);
  await expect(card(page).getByText('changed', { exact: true })).toBeHidden();
  await expect(card(page)).not.toContainText('earlier version');
  expect(errors).toEqual([]);
});

test('a lattice the device cannot hold runs on a grid shaped like the screen; the notice, the panel and the link say so', async ({
  page,
}) => {
  const errors = watchErrors(page);
  // 0.25 GB of device memory: a budget of 32 MiB. A link asks Wound healing for 4096 × 4096 cells (about 1.5 GB).
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.25 });
  });
  const p = presetById('wound');
  if (!p) throw new Error('no Wound healing');
  const s: Settings = { ...p.settings(), lattice: [4096, 4096], resolution: 512 };
  const { hash } = await encodeLink(s, {
    scene: p.id,
    revision: shapeRevision(p),
    origins: [0],
    shapes: [],
    strokes: [],
  });
  await page.goto(`/#${hash}`);
  await expect(page.getByRole('status')).toContainText(
    'This device cannot hold a lattice of 4096 × 4096 cells. The scene runs on a grid of 512 cells on the long side.',
    { timeout: 60_000 },
  );
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([512, 288]);
  // The panel and the link follow what runs, so the next setting does not ask for the lattice again
  // (Engine.supported() tells only about a lattice it was asked for).
  await expect(grid(page)).toHaveValue('512');
  await expect.poll(() => linkedLattice(page), { timeout: 30_000 }).toBeNull();
  // The scene's own lattice is the way back.
  await expect(hint(page)).toContainText('For this figure, Jones used 300 × 300 cells.');
  await hint(page).getByRole('button', { name: 'Use 300 × 300 cells' }).click();
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([300, 300]);
  expect(errors).toEqual([]);
});

test('a device that cannot hold the scene’s own lattice runs a grid shaped like the screen, as no change of the scene', async ({
  page,
}) => {
  const errors = watchErrors(page);
  // 1 MB of device memory: a budget of 128 KiB, below the 10.3 MB that Wound healing's 300 × 300 cells need. The app's
  // smallest grid still runs (the memory fit never goes below it).
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 0.001 });
  });
  const p = presetById('wound');
  if (!p) throw new Error('no Wound healing');
  const { hash } = await encodeLink(p.settings(), {
    scene: p.id,
    revision: shapeRevision(p),
    origins: [0],
    shapes: [],
    strokes: [],
  });
  await page.goto(`/#${hash}`);
  await expect(page.getByRole('status')).toContainText('This device cannot hold a lattice of 300 × 300 cells.', {
    timeout: 60_000,
  });
  await expect.poll(() => simGrid(page), { timeout: 120_000 }).toEqual([256, 144]);
  // No change of the scene, and no way back that would fail the same way.
  await expect(card(page).getByText('changed', { exact: true })).toBeHidden();
  await expect(hint(page)).toContainText(
    'Jones’ grid of 300 × 300 cells for this figure does not fit into the memory that the app may use. The scene runs on a grid of 256 cells on the long side',
  );
  await expect(hint(page).getByRole('button')).toHaveCount(0);
  await expect(grid(page)).toHaveAttribute('aria-describedby', 'lattice-help');
  expect(errors).toEqual([]);
});
