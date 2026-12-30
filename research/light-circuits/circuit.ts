// A circuit of slime tubes as data, and the reading rule of its lamps. Lengths in cells; the y axis points down.
// The walls are strokes of the Wall tool on the outline of the open ground, the switches are strokes of the Light tool.
import { lightByte } from '../../src/engine/brush';

export interface Circuit {
  size: [number, number];
  /** Open rectangles [x0, y0, x1, y1], measured to the middle of their walls. */
  open: number[][];
  /** Radius of a wall stroke. */
  wall: number;
  /** The food where the slime starts: [x, y, r]. */
  battery: number[];
  /** The foods to reach: [x, y, r]. */
  lamps: number[][];
  /** Each switch is a list of strokes of light [x0, y0, x1, y1, r, q]; q is the radius that the eraser may have. */
  switches: number[][][];
}

/** The outline of the union of the open rectangles as straight segments [x0, y0, x1, y1]. */
export function wallsOf(open: number[][]): number[][] {
  const xs = [...new Set(open.flatMap((r) => [r[0]!, r[2]!]))].sort((a, b) => a - b);
  const ys = [...new Set(open.flatMap((r) => [r[1]!, r[3]!]))].sort((a, b) => a - b);
  const inside = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const [x, y] = [(xs[i]! + xs[i + 1]!) / 2, (ys[j]! + ys[j + 1]!) / 2];
    return open.some((r) => x > r[0]! && x < r[2]! && y > r[1]! && y < r[3]!);
  };
  const out: number[][] = [];
  for (let i = 0; i < xs.length; i++) {
    let from = -1;
    for (let j = 0; j <= ys.length - 1; j++) {
      const edge = j < ys.length - 1 && inside(i - 1, j) !== inside(i, j);
      if (edge && from < 0) from = j;
      if (!edge && from >= 0) {
        out.push([xs[i]!, ys[from]!, xs[i]!, ys[j]!]);
        from = -1;
      }
    }
  }
  for (let j = 0; j < ys.length; j++) {
    let from = -1;
    for (let i = 0; i <= xs.length - 1; i++) {
      const edge = i < xs.length - 1 && inside(i, j - 1) !== inside(i, j);
      if (edge && from < 0) from = i;
      if (!edge && from >= 0) {
        out.push([xs[from]!, ys[j]!, xs[i]!, ys[j]!]);
        from = -1;
      }
    }
  }
  return out;
}

/** The distance of a point from a segment. */
export function away(px: number, py: number, [ax, ay, bx, by]: number[]): number {
  const [dx, dy] = [bx! - ax!, by! - ay!];
  const t = Math.min(1, Math.max(0, ((px - ax!) * dx + (py - ay!) * dy) / Math.max(dx * dx + dy * dy, 1e-6)));
  return Math.hypot(px - ax! - t * dx, py - ay! - t * dy);
}

/** The bytes of `env` (wall, food, light, 0) of a circuit whose switches are lit where `bits` holds a 1. */
export function envOf(c: Circuit, bits: string): Uint8Array {
  const [w, h] = c.size;
  const out = new Uint8Array(w * h * 4);
  /** Calls `f` for the cells whose middle is at most `r` away from a segment. */
  const near = (l: number[], r: number, f: (k: number, d: number) => void) => {
    const [x0, x1] = [Math.min(l[0]!, l[2]!) - r - 1, Math.max(l[0]!, l[2]!) + r];
    const [y0, y1] = [Math.min(l[1]!, l[3]!) - r - 1, Math.max(l[1]!, l[3]!) + r];
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(h - 1, y1); y++)
      for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(w - 1, x1); x++) {
        const d = away(x + 0.5, y + 0.5, l);
        if (d <= r) f((y * w + x) * 4, d);
      }
  };
  for (const [x, y, r] of [c.battery, ...c.lamps]) near([x!, y!, x!, y!], r!, (k) => (out[k + 1] = 255));
  for (const l of c.switches.flatMap((s, i) => (bits[i] === '1' ? s : [])))
    near(l, l[4]!, (k, d) => (out[k + 2] = Math.max(out[k + 2]!, lightByte(d, l[4]!))));
  for (const l of wallsOf(c.open))
    near(l, c.wall, (k) => {
      out.set([255, 0, 0, 0], k);
    });
  return out;
}

type Places = Pick<Circuit, 'size' | 'battery' | 'lamps'>;

/** The cells in a disc [x, y, r]. */
function disc([w, h]: [number, number], [fx, fy, r]: number[]): number[] {
  const cells: number[] = [];
  for (let y = Math.max(0, Math.floor(fy! - r!)); y <= Math.min(h - 1, fy! + r!); y++)
    for (let x = Math.max(0, Math.floor(fx! - r!)); x <= Math.min(w - 1, fx! + r!); x++)
      if (Math.hypot(x + 0.5 - fx!, y + 0.5 - fy!) <= r!) cells.push(y * w + x);
  return cells;
}

/** 1 for each cell that an unbroken path over cells with `good(cell)` joins to the disc of the battery. */
export function joined(c: Places, good: (cell: number) => boolean): Uint8Array {
  const [w, h] = c.size;
  const seen = new Uint8Array(w * h);
  const todo: number[] = [];
  const visit = (cell: number) => {
    if (seen[cell] || !good(cell)) return;
    seen[cell] = 1;
    todo.push(cell);
  };
  disc(c.size, c.battery).forEach(visit);
  while (todo.length) {
    const cell = todo.pop()!;
    const x = cell % w;
    if (x > 0) visit(cell - 1);
    if (x < w - 1) visit(cell + 1);
    if (cell >= w) visit(cell - w);
    if (cell < w * (h - 1)) visit(cell + w);
  }
  return seen;
}

/**
 * The reading rule. For each lamp: is there an unbroken path over cells with `good(cell)` from the disc of the battery
 * to the disc of the lamp? Steps go over the sides of the cells only, so a tube that touches at a corner is broken.
 */
export function lampsOn(c: Places, good: (cell: number) => boolean): boolean[] {
  const seen = joined(c, good);
  return c.lamps.map((l) => disc(c.size, l).some((cell) => seen[cell]));
}

/** Per circuit: the ground without light, and for each cell the switches whose light lies on it. */
const grounds = new WeakMap<Circuit, { open: boolean[]; under: (number[] | undefined)[] }>();
function groundOf(c: Circuit) {
  let ground = grounds.get(c);
  if (ground) return ground;
  const [w, h] = c.size;
  const env = envOf(c, '0'.repeat(c.switches.length));
  ground = { open: Array.from({ length: w * h }, (_, k) => env[k * 4] === 0), under: [] };
  for (const [i, strokes] of c.switches.entries())
    for (const l of strokes) {
      const [x0, y0, x1, y1, r] = l as [number, number, number, number, number];
      for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - r)); y <= Math.min(h - 1, Math.max(y0, y1) + r); y++)
        for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - r)); x <= Math.min(w - 1, Math.max(x0, x1) + r); x++)
          if (away(x + 0.5, y + 0.5, l) <= r) (ground.under[y * w + x] ??= []).push(i);
    }
  grounds.set(c, ground);
  return ground;
}

/** What the lamps should show: a path over open ground that no lit switch closes. No slime is asked. */
export function wanted(c: Circuit, bits: string): boolean[] {
  const { open, under } = groundOf(c);
  return lampsOn(c, (k) => open[k]! && !under[k]?.some((i) => bits[i] === '1'));
}

/**
 * A stroke of light over a whole channel that is `w` wide between the middles of its walls: it reaches into the walls,
 * so that the ground beside a wall is lit too, and not beyond them. The patch ends about at its two points.
 */
export function across(x0: number, y0: number, x1: number, y1: number, w: number, wall: number): number[] {
  const [r, long] = [w / 2 + wall, Math.hypot(x1 - x0, y1 - y0)];
  // The byte of the light is 128 at 0.65 of its radius.
  const cut = Math.min(0.65 * r, long / 2) / long;
  const [dx, dy] = [(x1 - x0) * cut, (y1 - y0) * cut];
  return [x0 + dx, y0 + dy, x1 - dx, y1 - dy, r, w / 2 - wall - 0.1];
}

/** The stroke of the eraser that takes a light back and leaves the walls: longer and thinner than the light. */
export function eraser([x0, y0, x1, y1, r, q]: number[]): number[] {
  const long = Math.hypot(x1! - x0!, y1! - y0!);
  // A light of one dab has no direction: it lies in a level channel.
  const [ex, ey] = long > 1e-9 ? [(x1! - x0!) / long, (y1! - y0!) / long] : [1, 0];
  return [x0! - ex * r!, y0! - ey * r!, x1! + ex * r!, y1! + ey * r!, q!];
}

/** A net of level and upright channels between nodes. Its places are in cells, with any origin. */
export interface Net {
  nodes: Record<string, [number, number]>;
  /** A wire from node to node: with a label it has a switch in its middle, or at the share `at` of its length. */
  wires: { from: string; to: string; label?: string; at?: number }[];
  battery: string;
  lamps: string[];
  w?: number; // the width of a channel, between the middles of its walls
  patch?: number; // the length of a patch of light
  wall?: number;
  r?: number; // the radius of a food
  /** The channel goes on behind a node by this much, over half its width. */
  end?: number;
}

/** The circuit of a net, and the label of each of its switches, in the order of the bits. */
export function build(n: Net): { circuit: Circuit; labels: string[] } {
  const { w = 22, patch = 44, wall = 2.75, r = 5, end = 0, wires } = n;
  const half = w / 2 + end;
  const all = Object.values(n.nodes);
  const [x, y] = [0, 1].map((k) => Math.min(...all.map((p) => p[k]!)) - half - 4) as [number, number];
  const at = (name: string) => [n.nodes[name]![0] - x, n.nodes[name]![1] - y] as [number, number];
  const [right, low] = [0, 1].map((k) => Math.max(...all.map((p) => p[k]!)) + half + 4) as [number, number];
  const labels = [...new Set(wires.flatMap((q) => q.label ?? []))];
  const open = wires.map(({ from, to }) => {
    const [[ax, ay], [bx, by]] = [at(from), at(to)];
    if (ax !== bx && ay !== by) throw new Error(`the wire ${from} ${to} is neither level nor upright`);
    const [dx, dy] = ay === by ? [half, w / 2] : [w / 2, half];
    return [Math.min(ax, bx) - dx, Math.min(ay, by) - dy, Math.max(ax, bx) + dx, Math.max(ay, by) + dy];
  });
  const switches = labels.map((label) =>
    wires
      .filter((q) => q.label === label)
      .map((q) => {
        const [[ax, ay], [bx, by]] = [at(q.from), at(q.to)];
        const long = Math.hypot(bx - ax, by - ay);
        const [ex, ey] = [(bx - ax) / long, (by - ay) / long];
        const [mx, my] = [ax + (bx - ax) * (q.at ?? 0.5), ay + (by - ay) * (q.at ?? 0.5)];
        const p = patch / 2;
        return across(mx - ex * p, my - ey * p, mx + ex * p, my + ey * p, w, wall);
      }),
  );
  return {
    circuit: {
      size: [Math.ceil(right - x), Math.ceil(low - y)],
      open,
      wall,
      battery: [...at(n.battery), r],
      lamps: n.lamps.map((l) => [...at(l), r]),
      switches,
    },
    labels,
  };
}

/** The light of each switch for the inputs: `a` lets through while a is 1, so it is lit while a is 0; `!a` the other way. */
export function lightsFor(labels: string[], inputs: Record<string, boolean>): string {
  return labels.map((l) => Number(l.startsWith('!') ? inputs[l.slice(1)]! : !inputs[l]!)).join('');
}

/** One straight channel: battery left, lamp right, one switch in the middle, `s`. */
export const wire = ({ w = 22, long = 120, patch = 44, end = 1 } = {}): Circuit =>
  build({
    nodes: { B: [0, 0], L: [long, 0] },
    wires: [{ from: 'B', to: 'L', label: 's' }],
    battery: 'B',
    lamps: ['L'],
    w,
    patch,
    end,
  }).circuit;
