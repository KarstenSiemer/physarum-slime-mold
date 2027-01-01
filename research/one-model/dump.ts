// Reads the dumps and the scenes of the runs of run.gpu.test.ts, for the measures.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fromShape, strokeOn } from '../../src/engine/environment.ts';
import type { Boundary } from '../../src/model/params.ts';
import { TOKYO_CITIES, TOKYO_SCALE } from '../../src/model/tokyo.ts';
import { buildWorld, type World } from '../flow/prototype/world.ts';
import { joined, today } from './joined.ts';
import type { Food } from './net.ts';

export interface Head {
  name: string;
  scene: string;
  model: 'today' | 'joined';
  seed: number;
  step: number;
  w: number;
  h: number;
  boundary: Boundary;
  /** Without the flow the engine has no tube body: `tube` then is the trail from the low level of the strain on. */
  flow: boolean;
  strains: number;
  low: number[];
}
export interface Strain {
  /** The trail, to about 5 % of its value. */
  trail: Float32Array;
  /** 1 for a cell with a tube. */
  tube: Uint8Array;
  /** The flow memory, 0 to 1. */
  memory: Float32Array;
  /** Living agents in the cell. */
  agents: Uint8Array;
}

export function readDump(file: string): { head: Head; strains: Strain[] } {
  const bytes = gunzipSync(readFileSync(file));
  const size = bytes.readUInt32LE(0);
  const head = JSON.parse(bytes.subarray(4, 4 + size).toString()) as Head;
  const n = head.w * head.h;
  const plane = (i: number) => bytes.subarray(4 + size + i * n, 4 + size + (i + 1) * n);
  const strains = Array.from({ length: head.strains }, (_, k): Strain => {
    const trail = Float32Array.from(plane(k * 4), (v) => (v / 20) ** 2);
    const tube = head.flow
      ? Uint8Array.from(plane(k * 4 + 1), (v) => Number(v >= 13))
      : Uint8Array.from(trail, (v) => Number(v >= head.low[k]!));
    return {
      trail,
      tube,
      memory: Float32Array.from(plane(k * 4 + 2), (v) => v / 255),
      agents: Uint8Array.from(plane(k * 4 + 3)),
    };
  });
  return { head, strains };
}

/** The ground of a run (walls, foods, light) as the engine paints it, and its foods. Foods whose discs touch are one. */
export function groundOf({ scene, model, w, h, boundary }: Head): { world: World; foods: Food[] } {
  const { env, base } = (model === 'joined' ? joined : today)(scene);
  const world = buildWorld(w, h, boundary, env);
  const foods: Food[] = [];
  const side = Math.min(w, h);
  for (const e of env) {
    const s = e.kind === 'food' ? strokeOn(fromShape(e, boundary), w, h) : undefined;
    if (!s) continue;
    // A stroke is a row of discs.
    const [[x, y], [u, v]] = [s.from, s.to];
    const parts = Math.max(1, Math.ceil(Math.hypot(u - x, v - y) / Math.max(1, s.radius)));
    const discs = Array.from({ length: e.to ? parts + 1 : 1 }, (_, i) => ({
      x: x + ((u - x) * i) / parts,
      y: y + ((v - y) * i) / parts,
      r: s.radius,
    }));
    // Tokyo names its cities: two of them touch and are two, and the seven discs of Tokyo are one.
    if (base.startsWith('tokyo')) {
      const far = TOKYO_CITIES.map(([, cx, cy]) =>
        Math.hypot(w / 2 + cx * TOKYO_SCALE * side - x, h / 2 + cy * TOKYO_SCALE * side - y),
      );
      const [name, cx, cy] = TOKYO_CITIES[far.indexOf(Math.min(...far))]!;
      const has = foods.find((f) => f.name === name);
      if (has) has.discs.push(...discs);
      else foods.push({ name, x: w / 2 + cx * TOKYO_SCALE * side, y: h / 2 + cy * TOKYO_SCALE * side, discs });
      continue;
    }
    const meets = foods.find((f) =>
      f.discs.some((d) => discs.some((q) => Math.hypot(d.x - q.x, d.y - q.y) <= (d.r + q.r) * 1.03)),
    );
    if (meets) meets.discs.push(...discs);
    else foods.push({ name: `f${String(foods.length)}`, x, y, discs });
  }
  return { world, foods };
}

/** The rows of a table of measures, one JSON per line; none when the table does not exist yet. */
export function readRows(table: string): string[] {
  try {
    return readFileSync(table, 'utf8').trim().split('\n').filter(Boolean);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}
