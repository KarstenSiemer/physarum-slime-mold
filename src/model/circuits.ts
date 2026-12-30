// The slime circuits with light as the switch (ADR 0122): their plans as nodes and wires, the shapes of the scenes that
// come from them, and the switches, whose state is the light on the ground. Pure data and functions. wire.ts reads the
// lamps, ui/circuit.svelte.ts follows a run. research/light-circuits holds the study with the counts.
import type { Disc } from '../engine/agents-on';
import { segmentDistance } from '../engine/brush';
import { fromFrame, strokeOn, toFrame, type EnvEdit } from '../engine/environment';
import type { Boundary } from './params';
import type { EnvShape } from './presets';

type Point = readonly [number, number];

/**
 * A wire is a level or an upright channel between two nodes. Each entry of `lights` is a patch of light over it, at that
 * share of its length. The name says when the way is open: `A` while the switch A is on, so its light is on while A is
 * off; `!A` the other way round.
 */
type Wire = readonly [from: string, to: string, lights?: Readonly<Record<string, number>>];

/** The switches as digits in the order of `inputs`: '10' is the first one on and the second one off. */
export type Row = string;

export interface Lamp {
  /** What the lamp is worth in a sum; undefined for a single lamp, which is drawn as a bulb. */
  worth?: number;
  node: string;
}

export interface Circuit {
  /** The switches. The last ones change first in the table. */
  inputs: readonly { id: string; label: string }[];
  /** The switches as the scene loads. */
  start: Row;
  /** Places in cells from any origin; the y axis points down. */
  nodes: Readonly<Record<string, Point>>;
  wires: readonly Wire[];
  /** The node of the food where the slime starts. */
  battery: string;
  lamps: readonly Lamp[];
  /** What each lamp must show, written as arithmetic, apart from the wiring. */
  table(row: Row): boolean[];
  /** The result in words. Undefined lamps: the answer is not there yet. */
  says(row: Row, lamps: readonly boolean[] | undefined): string;
}

const ones = (row: Row) => Array.from(row).filter((d) => d === '1').length;
/** The sum that the lamps show, or "?" before the answer. */
const sumOf = (lamps: readonly boolean[] | undefined, worth: readonly number[]) =>
  lamps ? String(worth.reduce((sum, w, i) => sum + (lamps[i] ? w : 0), 0)) : '?';
/** The two numbers of a row: its first half and its second half as binary digits. */
export const numbersOf = (row: Row): [number, number] => {
  const half = row.length / 2;
  return [parseInt(row.slice(0, half), 2), parseInt(row.slice(half), 2)];
};
const added = (row: Row) => numbersOf(row).reduce((a, b) => a + b, 0);

const AB = [
  { id: 'A', label: 'A' },
  { id: 'B', label: 'B' },
];

export const CIRCUITS = {
  'stair-light': {
    inputs: [
      { id: 'A', label: 'A, downstairs' },
      { id: 'B', label: 'B, upstairs' },
    ],
    start: '10',
    nodes: { S: [0, 0], s: [30, 0], T: [240, 0], t: [210, 0], a: [30, -35], b: [30, 35], c: [210, -35], d: [210, 35] },
    wires: [
      ['S', 's'],
      ['a', 'b'],
      ['a', 'c', { A: 0.28, '!B': 0.72 }],
      ['b', 'd', { '!A': 0.28, B: 0.72 }],
      ['c', 'd'],
      ['t', 'T'],
    ],
    battery: 'S',
    lamps: [{ node: 'T' }],
    table: (row) => [ones(row) === 1],
    says: (_, lamps) => (lamps ? `Lamp ${lamps[0] ? 'on' : 'off'}` : 'Lamp …'),
  },
  // A and (B or C), or B and C.
  'two-of-three': {
    inputs: [...AB, { id: 'C', label: 'C' }],
    start: '101',
    nodes: {
      ...{ S: [0, 0], s: [30, 0], u: [120, 0], t: [210, 0], T: [240, 0] },
      ...{ u2: [120, -55], t2: [210, -55], s3: [30, 55], t3: [210, 55] },
    },
    wires: [
      ['S', 's'],
      ['s', 'u', { A: 0.5 }],
      ['u', 't', { B: 0.5 }],
      ['u', 'u2'],
      ['u2', 't2', { C: 0.5 }],
      ['t2', 't3'],
      ['s', 's3'],
      ['s3', 't3', { B: 0.28, C: 0.72 }],
      ['t', 'T'],
    ],
    battery: 'S',
    lamps: [{ node: 'T' }],
    table: (row) => [ones(row) >= 2],
    says: (row, lamps) => `${ones(row)} of 3: ${lamps ? (lamps[0] ? 'go' : 'stop') : '…'}`,
  },
  // The stair light, and a tube from behind its light A over a light B to the lamp of the 2.
  'one-plus-one': {
    inputs: AB,
    start: '11',
    nodes: {
      ...{ S: [0, 0], s: [30, 0], a: [30, -35], b: [30, 35], p: [120, -35], c: [210, -35], d: [210, 35] },
      ...{ t: [210, 0], T: [240, 0], q: [120, -90], C: [240, -90] },
    },
    wires: [
      ['S', 's'],
      ['a', 'b'],
      ['a', 'p', { A: 0.5 }],
      ['p', 'c', { '!B': 0.5 }],
      ['b', 'd', { '!A': 0.28, B: 0.72 }],
      ['c', 'd'],
      ['t', 'T'],
      ['p', 'q'],
      ['q', 'C', { B: 0.5 }],
    ],
    battery: 'S',
    lamps: [
      { node: 'C', worth: 2 },
      { node: 'T', worth: 1 },
    ],
    table: (row) => [2, 1].map((bit) => (added(row) & bit) > 0),
    says: (row, lamps) => `${numbersOf(row).join(' + ')} = ${sumOf(lamps, [2, 1])}`,
  },
  // Left of the battery the lamps of the 4 and the 1, right of it the lamp of the 2 in a ring.
  'adds-0-to-3': {
    inputs: [
      { id: 'A2', label: 'A2, worth 2' },
      { id: 'A1', label: 'A1, worth 1' },
      { id: 'B2', label: 'B2, worth 2' },
      { id: 'B1', label: 'B1, worth 1' },
    ],
    start: '0110',
    nodes: {
      ...{ S: [0, 0], n: [0, -100], n2: [0, -50], s2: [0, 50], s: [0, 100] },
      // Right: no carry (the upper ways) and carry (the lowest way) of the ones, then the ring.
      ...{ k: [90, -100], k2: [90, -50], i: [222, -100], j: [222, -50], u: [222, 100], v: [222, 50] },
      ...{ x1: [135, -50], x2: [135, 50], x: [135, 0], y1: [309, -50], y2: [309, 50], y: [309, 0], M: [222, 0] },
      // Left: the lamp of the 4 above, the lamp of the 1 below.
      ...{ c: [-222, -100], g: [-138, -50], g2: [-138, 0], c2: [-222, -50], c3: [-222, 0], H: [-252, -50] },
      ...{ d: [-222, 50], d2: [-222, 100], d3: [-222, 75], L: [-252, 75] },
    },
    wires: [
      ['n', 's'],
      ['n', 'k', { '!A1': 0.5 }],
      ['n2', 'k2', { '!B1': 0.5 }],
      ['k', 'k2'],
      ['k', 'i'],
      ['i', 'j'],
      ['s', 'u', { A1: 0.2, B1: 0.5 }],
      ['u', 'v'],
      ['x1', 'x2'],
      ['y1', 'y2'],
      ['x1', 'j', { '!A2': 0.5 }],
      ['j', 'y1', { A2: 0.5 }],
      ['x2', 'v', { A2: 0.5 }],
      ['v', 'y2', { '!A2': 0.5 }],
      ['x', 'M', { B2: 0.5 }],
      ['M', 'y', { '!B2': 0.5 }],
      ['n', 'c', { A2: 0.28, B2: 0.72 }],
      ['n2', 'g', { A1: 0.26, B1: 0.74 }],
      ['g', 'g2'],
      ['g', 'c2', { A2: 0.5 }],
      ['g2', 'c3', { B2: 0.5 }],
      ['c', 'c3'],
      ['c2', 'H'],
      ['s2', 'd', { A1: 0.28, '!B1': 0.72 }],
      ['s', 'd2', { '!A1': 0.28, B1: 0.72 }],
      ['d', 'd2'],
      ['d3', 'L'],
    ],
    battery: 'S',
    lamps: [
      { node: 'H', worth: 4 },
      { node: 'M', worth: 2 },
      { node: 'L', worth: 1 },
    ],
    table: (row) => [4, 2, 1].map((bit) => (added(row) & bit) > 0),
    says: (row, lamps) => `${numbersOf(row).join(' + ')} = ${sumOf(lamps, [4, 2, 1])}`,
  },
} as const satisfies Record<string, Circuit>;

export type CircuitId = keyof typeof CIRCUITS;
export const circuitOf = (id: CircuitId): Circuit => CIRCUITS[id];

/** All rows of the table, the first switch as the highest digit: 00, 01, 10, 11. */
export const rowsOf = (c: Circuit): Row[] =>
  Array.from({ length: 2 ** c.inputs.length }, (_, k) => k.toString(2).padStart(c.inputs.length, '0'));

/**
 * The sizes of the study in cells: a channel is 22 wide between the middles of its walls, a patch of light 44 long. The
 * light reaches into the walls (radius 13.75), so that the ground beside a wall is lit too.
 */
export const SIZE = { width: 22, patch: 44, wall: 2.75, food: 5, light: 13.75, margin: 4 } as const;

/** The share of its radius at which the byte of a stroke of light is 128: the lit ground ends there. */
const LIT = 0.65;

/** A patch of light: its middle and its stroke in cells, and the switch that it belongs to. */
export interface Patch {
  input: number;
  /** The position of the switch in which the way is open and the light is off. */
  opensAt: '0' | '1';
  at: [number, number];
  stroke: [number, number, number, number];
}

export interface Plan {
  lattice: [number, number];
  battery: [number, number];
  lamps: [number, number][];
  patches: Patch[];
  walls: [number, number, number, number][];
}

/** The outline of the union of open rectangles [x0, y0, x1, y1] as straight walls: the upright ones, then the level ones. */
function outline(open: readonly (readonly number[])[]): Plan['walls'] {
  const cuts = (a: number, b: number) =>
    [...new Set(open.flatMap((r) => [r[a] ?? 0, r[b] ?? 0]))].sort((p, q) => p - q);
  const [xs, ys] = [cuts(0, 2), cuts(1, 3)];
  const inside = (i: number, j: number) => {
    const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
    if (x0 === undefined || x1 === undefined || y0 === undefined || y1 === undefined) return false;
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return open.some(([a = 0, b = 0, c = 0, d = 0]) => x > a && x < c && y > b && y < d);
  };
  const out: Plan['walls'] = [];
  /** The runs of edges along one line, as pairs of places. */
  const runs = (places: number[], edge: (k: number) => boolean, add: (from: number, to: number) => void) => {
    let from: number | undefined;
    places.forEach((place, k) => {
      const here = k < places.length - 1 && edge(k);
      if (here) from ??= place;
      else if (from !== undefined) {
        add(from, place);
        from = undefined;
      }
    });
  };
  xs.forEach((x, i) => {
    runs(
      ys,
      (j) => inside(i - 1, j) !== inside(i, j),
      (from, to) => out.push([x, from, x, to]),
    );
  });
  ys.forEach((y, j) => {
    runs(
      xs,
      (i) => inside(i, j - 1) !== inside(i, j),
      (from, to) => out.push([from, y, to, y]),
    );
  });
  return out;
}

const plans = new WeakMap<Circuit, Plan>();

/** The plan of a circuit in the cells of its lattice, which is as large as the channels and a margin need. */
export function planOf(c: Circuit): Plan {
  const known = plans.get(c);
  if (known) return known;
  const half = SIZE.width / 2;
  const all = Object.values(c.nodes);
  const low = [0, 1].map((k) => Math.min(...all.map((p) => p[k] ?? 0)) - half - SIZE.margin);
  const high = [0, 1].map((k) => Math.max(...all.map((p) => p[k] ?? 0)) + half + SIZE.margin);
  const at = (name: string): [number, number] => {
    const p = c.nodes[name];
    if (!p) throw new Error(`no node ${name}`);
    return [p[0] - (low[0] ?? 0), p[1] - (low[1] ?? 0)];
  };
  const patches: Patch[] = [];
  const open = c.wires.map(([from, to, lights = {}]) => {
    const [[ax, ay], [bx, by]] = [at(from), at(to)];
    if (ax !== bx && ay !== by) throw new Error(`the wire ${from} ${to} is neither level nor upright`);
    const long = Math.hypot(bx - ax, by - ay);
    const [ex, ey] = [(bx - ax) / long, (by - ay) / long];
    for (const [name, share] of Object.entries(lights)) {
      const [x, y] = [ax + (bx - ax) * share, ay + (by - ay) * share];
      // The lit ground ends at the end of the patch.
      const reach = SIZE.patch / 2 - LIT * SIZE.light;
      patches.push({
        input: c.inputs.findIndex((i) => i.id === name.replace('!', '')),
        opensAt: name.startsWith('!') ? '0' : '1',
        at: [x, y],
        stroke: [x - ex * reach, y - ey * reach, x + ex * reach, y + ey * reach],
      });
    }
    return [Math.min(ax, bx) - half, Math.min(ay, by) - half, Math.max(ax, bx) + half, Math.max(ay, by) + half];
  });
  const plan: Plan = {
    lattice: [0, 1].map((k) => Math.ceil((high[k] ?? 0) - (low[k] ?? 0))) as [number, number],
    battery: at(c.battery),
    lamps: c.lamps.map((l) => at(l.node)),
    patches,
    walls: outline(open),
  };
  plans.set(c, plan);
  return plan;
}

/** With the 6 decimals of the study. */
const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
/** Cells of a plan to the frame of its box (EnvShape). */
export const toShape = ({ lattice }: Plan, [x, y]: Point): [number, number] => {
  const [u, v] = toFrame([x, y], lattice, 'box');
  return [round(u), round(v)];
};

/** The lists of a circuit: without and with the foods on the lamps. */
const shapes = new WeakMap<Circuit, EnvShape[][]>();

/**
 * Every shape of a scene, in the order of its list: the light of all patches, the food of the battery, where the slime
 * starts, and the walls. The lamps are no food (ADR 0132): a covered food gives supply, so a lamp would feed the slime
 * that the light cut off. `fed`: the list before ADR 0132, with a food on every lamp after the battery; it is revision 0
 * of the scene's shapes, for the links of then. The list of a run keeps only the light of the patches that are lit (keptFor()), so a
 * link holds the switches in the bits of the shapes. The walls come last: they take the light off their own cells.
 */
export function circuitShapes(c: Circuit, fed = false): EnvShape[] {
  const known = shapes.get(c)?.[+fed];
  if (known) return known;
  const plan = planOf(c);
  const size = (cells: number) => round(cells / plan.lattice[1]);
  const line = (kind: 'light' | 'wall', [a, b, x, y]: readonly [number, number, number, number], r: number) =>
    ({ kind, at: toShape(plan, [a, b]), to: toShape(plan, [x, y]), r: size(r) }) satisfies EnvShape;
  const all = [
    ...plan.patches.map((p) => line('light', p.stroke, SIZE.light)),
    ...[plan.battery, ...(fed ? plan.lamps : [])].map((p): EnvShape => ({
      kind: 'food',
      at: toShape(plan, p),
      r: size(SIZE.food),
    })),
    ...plan.walls.map((w) => line('wall', w, SIZE.wall)),
  ];
  const held = shapes.get(c) ?? [];
  held[+fed] = all;
  shapes.set(c, held);
  return all;
}

/** Whether the light of a patch is on in a row. */
export const isLit = (p: Patch, row: Row): boolean => row[p.input] !== p.opensAt;

/** Which shapes the list keeps in a row, when it keeps the shapes `kept` now. */
export const keptFor = (c: Circuit, kept: readonly boolean[], row: Row): boolean[] => {
  const { patches } = planOf(c);
  return [...patches.map((p) => isLit(p, row)), ...kept.slice(patches.length)];
};

/** Which shapes the scene loads with, and the shapes. */
export const keptAtStart = (c: Circuit): boolean[] =>
  keptFor(
    c,
    circuitShapes(c).map(() => true),
    c.start,
  );
export const startShapes = (c: Circuit): EnvShape[] => {
  const kept = keptAtStart(c);
  return circuitShapes(c).filter((_, i) => kept[i]);
};

/**
 * The switches as the light on the ground gives them. A switch is on when more than half of its patches show it: a user
 * can erase a patch by hand, and then its patches no longer agree. `whole` is false then.
 */
export function rowOf(c: Circuit, kept: readonly boolean[]): { row: Row; whole: boolean } {
  const { patches } = planOf(c);
  let whole = true;
  const row = c.inputs.map((_, input) => {
    const mine = patches.flatMap((p, i) => (p.input === input ? [(kept[i] ?? false) !== (p.opensAt === '1')] : []));
    const on = mine.filter(Boolean).length;
    if (on > 0 && on < mine.length) whole = false;
    return 2 * on > mine.length ? '1' : '0';
  });
  return { row: row.join(''), whole };
}

/** Whether the list keeps every shape but the light of its switches: another row is no change of the scene. */
export const onlySwitches = (c: Circuit, kept: readonly boolean[]): boolean =>
  rowOf(c, kept).whole && kept.slice(planOf(c).patches.length).every(Boolean);

/**
 * The strokes that stay when some switches turn: a switch sets its patches anew, so an erase or a light that the user
 * drew over them goes. Without that the light of the switch would come under the old erase, and no turn would bring it
 * back. Walls and food stay.
 */
export function strokesFor(c: Circuit, strokes: readonly EnvEdit[], from: Row, to: Row): EnvEdit[] {
  const { patches, lattice } = planOf(c);
  const turned = patches.filter((p) => from[p.input] !== to[p.input]);
  return strokes.filter((e) => {
    if (e.kind !== 'erase' && e.kind !== 'light') return true;
    const s = strokeOn(e, ...lattice);
    if (!s) return true;
    return !turned.some(({ stroke: [ax, ay, bx, by] }) =>
      Array.from({ length: 9 }, (_, k) => k / 8).some(
        (t) => segmentDistance(ax + (bx - ax) * t, ay + (by - ay) * t, s.from, s.to) < s.radius + LIT * SIZE.light,
      ),
    );
  });
}

/** Cells along and across the middle of a patch where litOn() looks: there its light is full. */
const LOOK = { along: [-15, -10, -5, 0, 5, 10, 15], across: [-5, 0, 5] } as const;

/** For each patch, the share of its middle that is lit, from the light of a grid (Ground). `arena`: the box of the scene. */
export function litOn(
  c: Circuit,
  { width, height, light }: { width: number; height: number; light: Uint8Array },
  arena: Boundary,
): number[] {
  const plan = planOf(c);
  return plan.patches.map(({ at: [x, y], stroke }) => {
    const level = stroke[1] === stroke[3];
    const bytes = LOOK.along.flatMap((a) =>
      LOOK.across.map((b) => {
        const place = toShape(plan, level ? [x + a, y + b] : [x + b, y + a]);
        const [u, v] = fromFrame(place, [width, height], arena).map(Math.floor) as [number, number];
        return u < 0 || v < 0 || u >= width || v >= height ? 0 : (light[v * width + u] ?? 0);
      }),
    );
    return bytes.filter((byte) => byte >= 128).length / bytes.length;
  });
}

/** The row with one switch turned over. */
export const flipped = (row: Row, input: number): Row =>
  Array.from(row)
    .map((d, i) => (i === input ? (d === '1' ? '0' : '1') : d))
    .join('');

/** The discs of the battery and of the lamps on a grid of `grid` cells. `arena`: the box of the scene. */
export function discsOf(c: Circuit, grid: Point, arena: Boundary): { battery: Disc; lamps: Disc[] } {
  const plan = planOf(c);
  const cells: [number, number] = [grid[0], grid[1]];
  const disc = (p: Point): Disc => {
    const [x, y] = fromFrame(toShape(plan, p), cells, arena);
    return { x, y, r: (SIZE.food / plan.lattice[1]) * Math.min(...cells) };
  };
  return { battery: disc(plan.battery), lamps: plan.lamps.map(disc) };
}

/**
 * The patch at a place of the plan, or −1. A finger is wide: `slack` cells beside a patch count too, and the nearest
 * patch wins.
 */
export function patchAt(c: Circuit, [x, y]: Point, slack: number): number {
  const half = SIZE.width / 2;
  let [best, least] = [-1, Infinity];
  planOf(c).patches.forEach((p, i) => {
    const level = p.stroke[1] === p.stroke[3];
    const [a, b] = level ? [SIZE.patch / 2, half] : [half, SIZE.patch / 2];
    const d = Math.hypot(Math.max(0, Math.abs(x - p.at[0]) - a), Math.max(0, Math.abs(y - p.at[1]) - b));
    if (d <= slack && d < least) [best, least] = [i, d];
  });
  return best;
}

/** What a patch says of itself: why the way is open, or what it waits for. */
export function patchText(c: Circuit, p: Patch, row: Row): string {
  const name = c.inputs[p.input]?.id ?? '';
  const state = p.opensAt === '1' ? 'on' : 'off';
  return isLit(p, row) ? `needs ${name} ${state}` : `${name} is ${state}`;
}
