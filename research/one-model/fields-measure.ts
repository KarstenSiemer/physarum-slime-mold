// The measures for light, strains and fields: one line per dump and reading, the same as rows in <OUT>/fields.jsonl.
//   OUT=<folder> node --import ./research/flow/register.mjs research/one-model/fields-measure.ts <start of a run's name> [...]
// Two readings, as in measure.ts: `body` = tube body of 0.05 and more (it decides), `seen` = of these the cells with at least the mean
// trail of the ground (near to the picture). The comment of each function below says what its scene gives.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cellsOfDots, edgeField, score } from '../voronoi/measure.ts';
import { groundOf, readDump, type Head, type Strain } from './dump.ts';
import { NECK, PRICE } from './fields.ts';
import { CELLS_PER_MM, joined, today } from './joined.ts';
import { depth, measureNet, pieces, thin, type Food } from './net.ts';
import type { World } from '../flow/prototype/world.ts';

type Row = Record<string, number | string | boolean | number[]>;
const OUT = process.env.OUT ?? 'research/one-model/out/base';
const r3 = (v: number) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : -1);
/** A sum over a plane of bytes or numbers. */
const sum = (v: Uint8Array | number[]) => {
  let s = 0;
  for (const n of v) s += n;
  return s;
};

const masks = (s: Strain, open: Uint8Array): Record<string, Uint8Array> => {
  let [t, n] = [0, 0];
  for (let c = 0; c < open.length; c++) if (open[c]) [t, n] = [t + s.trail[c]!, n + 1];
  return { body: s.tube, seen: s.tube.map((v, c) => Number(v && s.trail[c]! >= t / n)) };
};
const inDiscs = (f: Food, x: number, y: number, more = 1) =>
  f.discs.some((d) => Math.hypot(x + 0.5 - d.x, y + 0.5 - d.y) <= d.r + more);
/** The numbers of the pieces that touch a food. */
const at = (f: Food, piece: Int32Array, w: number) => {
  const out = new Set<number>();
  for (let c = 0; c < piece.length; c++) if (piece[c]! > 0 && inDiscs(f, c % w, Math.floor(c / w))) out.add(piece[c]!);
  return out;
};
/** The share of the living agents, and of the tubes, on lit cells. */
const lit = (world: World, s: Strain, mask: Uint8Array): Row => {
  const on = (v: Uint8Array, level: number) => {
    let n = 0;
    for (let c = 0; c < v.length; c++) if (world.light[c]! >= level) n += v[c]!;
    return n / Math.max(1, sum(v));
  };
  return { litAgents: r3(on(s.agents, 1)), litAgentsHalf: r3(on(s.agents, 128)), litTube: r3(on(mask, 128)) };
};

/** The way of least resistance through the mask between two foods: a cell with trail t costs 1/t per cell of way. */
function easiest(mask: Uint8Array, trail: Float32Array, w: number, h: number, a: Food, b: Food): number[] {
  const n = w * h;
  const [dist, from, done] = [new Float64Array(n).fill(Infinity), new Int32Array(n).fill(-1), new Uint8Array(n)];
  const heap: [number, number][] = [];
  const push = (e: [number, number]) => {
    let i = heap.push(e) - 1;
    for (let p = (i - 1) >> 1; i > 0 && heap[p]![0] > e[0]; i = p, p = (i - 1) >> 1) [heap[i], heap[p]] = [heap[p]!, e];
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let i = 0; ;) {
        let k = 2 * i + 1;
        if (k + 1 < heap.length && heap[k + 1]![0] < heap[k]![0]) k++;
        if (k >= heap.length || heap[k]![0] >= last[0]) break;
        [heap[i], heap[k]] = [heap[k]!, last];
        i = k;
      }
    }
    return top;
  };
  for (let c = 0; c < n; c++)
    if (mask[c] && inDiscs(a, c % w, Math.floor(c / w))) {
      dist[c] = 0;
      push([0, c]);
    }
  while (heap.length > 0) {
    const [d, c] = pop();
    if (done[c]) continue;
    done[c] = 1;
    const [x, y] = [c % w, Math.floor(c / w)];
    if (inDiscs(b, x, y)) {
      const way = [c];
      for (let p = from[c]!; p >= 0; p = from[p]!) way.push(p);
      return way.reverse();
    }
    for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++)
      for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
        const o = v * w + u;
        if (!mask[o] || done[o]) continue;
        const next = d + (u !== x && v !== y ? Math.SQRT2 : 1) / Math.max(0.01, trail[o]!);
        if (next < dist[o]!) {
          dist[o] = next;
          from[o] = c;
          push([next, o]);
        }
      }
  }
  return [];
}

/**
 * Where the tube crosses the edge of the light, as a share of the length of the field from the lit end on: `cross` on the way of least
 * resistance, `middle` for the trail on the whole edge. `tubes`: pieces of the mask on the edge; `main`: share of the trail there in the thickest.
 */
function price({ w, h }: Head, foods: Food[], world: World, s: Strain, mask: Uint8Array): Row {
  const y = Math.round((PRICE.edge / PRICE.h) * h);
  const [a, b] = [foods[0]!, foods[1]!];
  const way = easiest(mask, s.trail, w, h, a, b);
  const over = way.filter((c) => Math.floor(c / w) === y).map((c) => (c % w) / w);
  let [m, t, part, best, count] = [0, 0, 0, 0, 0];
  for (let x = 0; x < w; x++) {
    const v = s.trail[y * w + x]!;
    m += v * (x + 0.5);
    t += v;
    if (!mask[y * w + x]) part = 0;
    else {
      if (part === 0) count++;
      part += v;
      best = Math.max(best, part);
    }
  }
  let length = 0;
  for (let i = 1; i < way.length; i++)
    length += Math.abs(way[i]! - way[i - 1]!) === 1 || Math.abs(way[i]! - way[i - 1]!) === w ? 1 : Math.SQRT2;
  return {
    joined: way.length > 0,
    cross: over.length > 0 ? r3(over.reduce((p, q) => p + q, 0) / over.length) : -1,
    middle: r3(m / t / w),
    tubes: count,
    main: r3(best / t),
    way: r3(length / Math.hypot(a.x - b.x, a.y - b.y)),
    cover: r3(sum(mask) / sum(world.open)),
    alive: sum(s.agents),
    ...lit(world, s, mask),
  };
}

/** Foods in one net, and what lies in the light. */
function light({ w, h }: Head, foods: Food[], world: World, s: Strain, mask: Uint8Array): Row {
  const net = measureNet({ w, h, mask, open: world.open, foods, trail: s.trail });
  return {
    joined: net.joined,
    of: net.foods,
    shape: net.shape,
    loops: net.loops,
    tl: r3(net.tl),
    cover: r3(net.cover),
    alive: sum(s.agents),
    ...lit(world, s, mask),
  };
}

/**
 * Two bodies. `shared`: the share of the tube cells of each strain that hold a tube of the other. `gap`: the smallest distance between tubes of the
 * two, in cells. `foods`: foods under a tube of each strain, `main`: the most of them in one piece.
 */
function strainsOf({ w, h }: Head, foods: Food[], open: Uint8Array, all: Strain[], reading: 'body' | 'seen'): Row {
  const m = all.map((s) => masks(s, open)[reading]!);
  const size = m.map(sum);
  const shared = m.map((a, i) => {
    let n = 0;
    for (let c = 0; c < a.length; c++) if (a[c] && m.some((b, k) => k !== i && b[c])) n++;
    return n;
  });
  let [any, two] = [0, 0];
  for (let c = 0; c < w * h; c++) {
    const n = m.reduce((v, b) => v + b[c]!, 0);
    any += Number(n > 0);
    two += Number(n > 1);
  }
  const gap =
    m.length > 1 && size[0]! > 0 && size[1]! > 0
      ? depth(
          m[0]!.map((v) => 1 - v),
          w,
          h,
        ).reduce((p, d, c) => (m[1]![c] ? Math.min(p, d) : p), Infinity)
      : Infinity;
  const hold = m.map((a) => {
    const { id: piece } = pieces(a, w, h);
    const on = new Map<number, number>();
    let held = 0;
    for (const f of foods) {
      const p = at(f, piece, w);
      held += Number(p.size > 0);
      for (const q of p) on.set(q, (on.get(q) ?? 0) + 1);
    }
    return [held, Math.max(0, ...on.values())];
  });
  return {
    alive: all.map((s) => sum(s.agents)),
    tube: size,
    shared: shared.map((n, i) => r3(n / Math.max(1, size[i]!))),
    both: r3(two / Math.max(1, any)),
    gap: r3(gap),
    foods: hold.map((v) => v[0]!),
    main: hold.map((v) => v[1]!),
    cover: r3(any / sum(open)),
  };
}

/** Electrotaxis. The area on each side of the start, `more` = (toward the cathodes - toward the anodes) / all. The cathodes lie left. */
function sides({ w, h, scene }: Head, s: Strain, mask: Uint8Array, open: Uint8Array): Row {
  const start = (scene.startsWith('electro-') ? joined(scene).env[0]!.at[0] : 0) / 1.6;
  const x0 = w / 2 + start * w;
  let [left, right, l, r, from, to] = [0, 0, 0, 0, w, 0];
  for (let c = 0; c < w * h; c++) {
    const x = c % w;
    if (x + 0.5 < x0) [left, l] = [left + mask[c]!, l + s.agents[c]!];
    else [right, r] = [right + mask[c]!, r + s.agents[c]!];
    if (mask[c]) [from, to] = [Math.min(from, x), Math.max(to, x)];
  }
  return {
    more: r3((left - right) / Math.max(1, left + right)),
    moreAgents: r3((l - r) / Math.max(1, l + r)),
    toCathode: r3((x0 - from) / CELLS_PER_MM),
    toAnode: r3((to - x0) / CELLS_PER_MM),
    cover: r3((left + right) / sum(open)),
    alive: l + r,
  };
}

/** Voronoi. Dots alone in a closed cell, the mean distance of the lines from an edge (in cells of the grid of today), the cover. */
function voronoi({ w, h }: Head, mask: Uint8Array, open: Uint8Array): Row {
  const k = w / 239;
  const side = Math.min(w, h);
  const dots = today('voronoi')
    .env.filter((e) => e.kind === 'light')
    .map((e) => [w / 2 + e.at[0] * side, h / 2 + e.at[1] * side] as const);
  const dish = { w, h, centre: [w / 2, h / 2] as const, dots };
  const lines = mask.slice();
  thin(lines, w, h);
  const radius = 94.5 * k;
  const s = score(lines, dish, radius, Math.round(3 * k), edgeField(dish, radius));
  const cells = cellsOfDots(mask, open, dish);
  let [all, on] = [0, 0];
  for (let c = 0; c < w * h; c++)
    if (Math.hypot((c % w) + 0.5 - w / 2, Math.floor(c / w) + 0.5 - h / 2) <= radius)
      [all, on] = [all + 1, on + mask[c]!];
  return {
    alone: cells.alone,
    dotsUnderTube: cells.covered,
    distance: r3(s.distance / k),
    onEdge: s.onEdge,
    covered: s.covered,
    drawn: s.drawn,
    cover: r3(on / all),
  };
}

/** Crown. Agents per cell of ground in rings of 0.4 mm behind the rim, and the tubes that cross two arcs. */
function crown({ w, h, model }: Head, s: Strain, mask: Uint8Array, open: Uint8Array): Row {
  // The scene of today has cells of 0.537 mm, and rings of one cell.
  const k = model === 'today' ? 1 / 7 : w / NECK.w;
  const width = model === 'today' ? 0.537 : 0.4;
  const mouth = Math.round(NECK.long * k);
  const mm = CELLS_PER_MM * k;
  // The colony with its holes: all cells that the free ground around it does not reach. A stray agent is no colony, so the tube body counts.
  const { id: piece, sizes } = pieces(s.tube, w, h);
  const big = sizes.indexOf(Math.max(...sizes.slice(1)));
  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push((h - 1) * w + x);
  while (stack.length > 0) {
    const c = stack.pop()!;
    if (outside[c] || !open[c] || piece[c] === big) continue;
    outside[c] = 1;
    const [x, y] = [c % w, Math.floor(c / w)];
    if (x > 0) stack.push(c - 1);
    if (x < w - 1) stack.push(c + 1);
    if (y > 0) stack.push(c - w);
    if (y < h - 1) stack.push(c + w);
  }
  const behind = depth(
    outside.map((v) => 1 - v),
    w,
    h,
  );
  const from = (c: number) =>
    Math.hypot(Math.max(0, Math.abs((c % w) + 0.5 - w / 2) - (NECK.wide * k) / 2), Math.floor(c / w) + 0.5 - mouth);
  const [ring, cells] = [new Float64Array(400), new Float64Array(400)];
  let [front, touches] = [0, 0];
  const [outer, inner] = [new Uint8Array(w * h), new Uint8Array(w * h)];
  for (let c = 0; c < w * h; c++) {
    const y = Math.floor(c / w);
    if (y < mouth || !open[c] || outside[c]) continue;
    const i = Math.floor(behind[c]! / (width * mm));
    ring[i]! += s.agents[c]!;
    cells[i]!++;
    front = Math.max(front, y - mouth);
    const x = c % w;
    if (x === 0 || x === w - 1 || y === h - 1) touches = 1;
    if (mask[c] && Math.abs(behind[c]! - 10 * mm) < 1) outer[c] = 1;
    if (mask[c] && Math.abs(from(c) - 5 * mm) < 1) inner[c] = 1;
  }
  const rings = [...ring].map((v, i) => (cells[i]! > 0 ? v / cells[i]! : NaN)).slice(0, 80);
  const peak = Math.max(...rings.filter(Number.isFinite));
  const top = rings.indexOf(peak);
  const back = rings.filter((_, i) => i * width >= top * width + 11 && i * width < top * width + 13);
  const count = (m: Uint8Array) =>
    pieces(m, w, h)
      .sizes.slice(1)
      .filter((n) => n >= 3).length;
  return {
    front: r3(front / mm),
    touches: touches === 1,
    peakAt: r3(top * width),
    peak: r3(peak),
    behind: r3(back.reduce((a, b) => a + b, 0) / back.length / peak),
    nearFront: count(outer),
    nearMouth: count(inner),
    alive: sum(s.agents),
    rings: rings
      .filter((_, i) => i % 5 === 0)
      .filter(Number.isFinite)
      .map(r3),
  };
}

const names = process.argv.slice(2);
const files = readdirSync(`${OUT}/dumps`).filter((f) => names.some((n) => f.startsWith(n)));
if (files.length === 0) throw new Error('no such dump');
const table = `${OUT}/fields.jsonl`;
const rows = new Map<string, string>();
for (const line of existsSync(table) ? readFileSync(table, 'utf8').trim().split('\n').filter(Boolean) : []) {
  const { name, step, reading } = JSON.parse(line) as { name: string; step: number; reading: string };
  rows.set(`${name} ${String(step)} ${reading}`, line);
}
for (const file of files.sort()) {
  const { head, strains } = readDump(`${OUT}/dumps/${file}`);
  const { world, foods } = groundOf(head);
  const s = strains[0]!;
  const base = (head.model === 'joined' ? joined : today)(head.scene).base;
  for (const reading of ['body', 'seen'] as const) {
    const mask = masks(s, world.open)[reading]!;
    const row: Row = head.scene.startsWith('price')
      ? price(head, foods, world, s, mask)
      : base === 'light'
        ? light(head, foods, world, s, mask)
        : head.scene === 'meet-one' || head.strains > 1
          ? strainsOf(head, foods, world.open, strains, reading)
          : base === 'electrotaxis'
            ? sides(head, s, mask, world.open)
            : base === 'voronoi'
              ? voronoi(head, mask, world.open)
              : base === 'crown'
                ? crown(head, s, mask, world.open)
                : {};
    rows.set(
      `${head.name} ${String(head.step)} ${reading}`,
      JSON.stringify({ name: head.name, step: head.step, reading, ...row }),
    );
    console.log(
      `${head.name} ${String(head.step).padStart(6)} ${reading} | ${Object.entries(row)
        .map(([k, v]) => `${k} ${Array.isArray(v) ? v.join('/') : String(v)}`)
        .join(' ')}`,
    );
  }
}
writeFileSync(table, `${[...rows.values()].join('\n')}\n`);
