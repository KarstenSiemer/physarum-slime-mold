import type { Engine } from '../engine/engine';
import { fromFrame } from '../engine/environment';
import type { Boundary } from '../model/params';
import type { Preset } from '../model/presets';

/**
 * The real rail network of a scene (`src/model/rails/<id>.json`, research/maps/SPEC.md): polylines in the frame of the
 * scene's shapes (EnvShape), each a flat list x0, y0, x1, y1, …
 */
export interface Rails {
  /** The credit that the licence of the data asks for; the UI shows it while it draws the lines. */
  attribution: string;
  /** The day the lines were downloaded, YYYY-MM-DD. */
  fetched: string;
  lines: readonly (readonly number[])[];
}

const OSM = '© OpenStreetMap contributors (ODbL 1.0)';
/** The credit of the rails: every file of rails comes from OpenStreetMap. */
export const RAILS_ATTRIBUTION = `Rails: ${OSM}`;

/** The credit that belongs to the picture of a scene, with its rails over it or without them; undefined without one. */
export function creditOf(scene: Pick<Preset, 'rails' | 'osmMap'> | undefined, rails: boolean): string | undefined {
  const shown = rails && scene?.rails !== undefined;
  if (scene?.osmMap) return `${shown ? 'Map and rails' : 'Map'}: ${OSM}`;
  return shown ? RAILS_ATTRIBUTION : undefined;
}

/** Line width of the rails and of their dark rim, in CSS pixels of their layer. */
export const RAIL_WIDTH = 1.5;
export const RAIL_RIM = 1.5;

/**
 * A file is loaded only when the overlay is on: a lazy import keeps the data out of the main bundle. A load that
 * failed is tried again the next time.
 */
const files = import.meta.glob<Rails>('../model/rails/*.json', { import: 'default' });
const loaded = new Map<string, Promise<Rails>>();

export function loadRails(id: string): Promise<Rails> {
  const known = loaded.get(id);
  if (known) return known;
  const file = files[`../model/rails/${id}.json`];
  const load = file ? file() : Promise.reject(new Error(`No rail network named ${id}.`));
  const p = load.catch((err: unknown) => {
    loaded.delete(id);
    throw err;
  });
  loaded.set(id, p);
  return p;
}

/** What the mapping reads of the engine. */
export type RailView = Pick<Engine, 'toCanvas' | 'gridOnScreen'>;

/**
 * The mapping from the frame of a scene's shapes to the pixels of the simulation canvas: the frame to the cells of
 * the grid on screen (fromFrame(), as the engine paints the shapes), then the view (Engine.toCanvas()). `arena` is
 * the boundary that the scene's shapes are painted in: the preset's own (Engine.load()), which stays when the user
 * picks other edges. Undefined while no grid is on screen.
 */
export function frameToCanvas(
  view: RailView,
  arena: Boundary,
): ((u: number, v: number) => [number, number]) | undefined {
  const grid = view.gridOnScreen;
  if (!grid) return undefined;
  const size: [number, number] = [grid[0], grid[1]];
  return (u, v) => view.toCanvas(...fromFrame([u, v], size, arena));
}

/** Everything a picture of the rails depends on: the overlay draws again only when this changes. */
export function railsKey(engine: Pick<Engine, 'view' | 'gridOnScreen' | 'canvas'>, arena: Boundary): string {
  const { center, scale } = engine.view;
  const grid = engine.gridOnScreen;
  const { width, height } = engine.canvas;
  return `${width}x${height}|${center[0]},${center[1]}|${scale}|${grid ? `${grid[0]}x${grid[1]}` : '-'}|${arena}`;
}

/**
 * Draws the rails on `ctx`, whose canvas has the pixels of the simulation canvas: a warm line over a thin dark rim,
 * so it shows over the dark styles and over the white paper style. `k` is canvas pixels per CSS pixel of the layer.
 */
export function drawRails(
  ctx: CanvasRenderingContext2D,
  rails: Rails,
  toCanvas: (u: number, v: number) => [number, number],
  k: number,
) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const path = new Path2D();
  for (const line of rails.lines) {
    for (let i = 0; i + 1 < line.length; i += 2) {
      const [x, y] = toCanvas(line[i] ?? 0, line[i + 1] ?? 0);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(20, 10, 0, 0.7)';
  ctx.lineWidth = (RAIL_WIDTH + RAIL_RIM) * k;
  ctx.stroke(path);
  ctx.strokeStyle = '#ff7a1a';
  ctx.lineWidth = RAIL_WIDTH * k;
  ctx.stroke(path);
}
