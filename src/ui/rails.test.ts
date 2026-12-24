import { describe, expect, it } from 'vitest';
import { CpuBackend } from '../engine/cpu-backend';
import { Engine } from '../engine/engine';
import { DISH_FILL } from '../engine/brush';
import { defaultSettings, type Settings } from '../model/params';
import { frameToCanvas, railsKey } from './rails';

const near = (a: readonly number[], b: readonly number[], digits = 6) => {
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => {
    expect(x).toBeCloseTo(b[i] ?? NaN, digits);
  });
};

async function engineOn(width: number, height: number, s: Partial<Settings>) {
  const canvas = { width, height } as HTMLCanvasElement;
  const settings = { ...defaultSettings(), density: 0.05, ...s };
  return Engine.create(canvas, settings, undefined, new CpuBackend());
}

// The overlay of the real rail network (ui/Rails.svelte) draws its lines where the engine paints the scene's food.
describe('the mapping from the frame of a scene to the canvas', () => {
  it('puts the centre of the dish at the centre of the canvas and its edge at the edge of the dish', async () => {
    const e = await engineOn(800, 600, { lattice: [256, 256], boundary: 'dish' });
    const map = frameToCanvas(e, 'dish');
    expect(map).toBeDefined();
    near(map?.(0, 0) ?? [], [400, 300]);
    // fitView() fits the 256 cells into the 600 pixels of the short side: the dish spans DISH_FILL of them.
    const r = DISH_FILL / 2;
    near(map?.(r, 0) ?? [], [400 + r * 600, 300]);
    near(map?.(0, -r) ?? [], [400, 300 - r * 600]);
  });

  it('takes the part of the canvas that the page leaves free, until the user moves the view (ADR 0121)', async () => {
    const e = await engineOn(800, 600, { lattice: [256, 128], boundary: 'box' });
    const ends = () => [e.toCanvas(0, 64), e.toCanvas(256, 64)];
    const [whole, free] = [
      [0, 300, 800, 300],
      [0, 300, 500, 300],
    ];
    near(ends().flat(), whole);
    let covered = 300;
    e.covered = () => ({ left: 0, right: covered, top: 0, bottom: 0 });
    e.refit();
    near(ends().flat(), free);
    near(e.toGrid(...e.toCanvas(17, 93)), [17, 93]);
    covered = 0;
    e.refit();
    near(ends().flat(), whole);
    // A view that the user moved stays, until Fit.
    e.panBy(10, 0);
    covered = 300;
    e.refit();
    near(ends().flat(), [10, 300, 810, 300]);
    e.fitView();
    e.zoomAt(100, 100, 2);
    const zoomed = ends().flat();
    e.refit();
    near(ends().flat(), zoomed);
    e.fitView();
    near(ends().flat(), free);
  });

  it('leaves room at the top and the bottom for what the page draws there (ADR 0122)', async () => {
    const e = await engineOn(800, 600, { lattice: [256, 256], boundary: 'box' });
    e.covered = () => ({ left: 0, right: 100, top: 150, bottom: 50 });
    e.refit();
    // 400 of the 600 pixels are free, below 150: the grid fills them, in the middle of the 700 pixels beside the panel.
    near([...e.toCanvas(0, 0), ...e.toCanvas(256, 256)], [150, 150, 550, 550]);
  });

  it('stays on the same cell of the grid when the view zooms and pans', async () => {
    const e = await engineOn(800, 600, { lattice: [256, 256], boundary: 'dish' });
    e.zoomAt(123, 456, 3.7);
    e.panBy(-41, 17);
    const map = frameToCanvas(e, 'dish');
    const p = map?.(-0.0622, 0.0297) ?? [0, 0];
    // The cell under the pixel is the cell that the engine paints the point of the frame on.
    near(e.toGrid(...p), [128 - 0.0622 * 256, 128 + 0.0297 * 256], 4);
  });

  it('turns the frame with a portrait grid and stretches it in a box, as the shapes of a scene', async () => {
    const tall = await engineOn(600, 800, { lattice: [192, 256], boundary: 'dish' });
    // On a portrait grid the frame's x runs down the grid (environment.ts toFrame()).
    const down = frameToCanvas(tall, 'dish');
    const [x0, y0] = down?.(0, 0) ?? [0, 0];
    const [x1, y1] = down?.(0.1, 0) ?? [0, 0];
    expect(x1 - x0).toBeCloseTo(0, 6);
    expect(y1 - y0).toBeGreaterThan(0);
    const box = await engineOn(800, 500, { lattice: [320, 200], boundary: 'box' });
    const wide = frameToCanvas(box, 'box');
    // The box frame spans 1.6 units along the long side and 1 along the short side: its corner is the grid's corner.
    near(wide?.(0.8, 0.5) ?? [], box.toCanvas(320, 200));
  });

  it('maps nothing while no grid is on screen', () => {
    expect(frameToCanvas({ gridOnScreen: undefined, toCanvas: () => [0, 0] }, 'dish')).toBeUndefined();
  });

  it('keys the picture on the view, the canvas, the grid and the arena', async () => {
    const e = await engineOn(800, 600, { lattice: [256, 256], boundary: 'dish' });
    const before = railsKey(e, 'dish');
    expect(railsKey(e, 'dish')).toBe(before);
    expect(railsKey(e, 'box')).not.toBe(before);
    e.panBy(1, 0);
    const panned = railsKey(e, 'dish');
    expect(panned).not.toBe(before);
    e.zoomAt(10, 10, 1.1);
    expect(railsKey(e, 'dish')).not.toBe(panned);
  });
});
