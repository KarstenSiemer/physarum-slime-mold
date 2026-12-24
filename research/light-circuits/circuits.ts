// The circuits of CIRCUITS.md: nets of channels, their inputs and what each lamp must show. `circuits.test.ts` checks every
// row of every table without slime. A label `A` lets through while A is 1 (light on it while A is 0), `!A` the other way.
import { build, lightsFor, type Circuit, type Net } from './circuit';

export type Inputs = Record<string, boolean>;
export interface Machine {
  name: string;
  inputs: string[];
  net: Net;
  /** The names of the lamps, in the order of the net. */
  lamps: string[];
  /** What the lamps must show, written as arithmetic, apart from the wiring. */
  table(v: Inputs): boolean[];
  /** Steps of growth in the dark before the switches count. */
  grow: number;
}
const count = (v: Inputs) => Object.values(v).filter(Boolean).length;

export const stairs: Machine = {
  name: 'stair light',
  inputs: ['A', 'B'],
  net: {
    nodes: { S: [0, 0], s: [30, 0], T: [240, 0], t: [210, 0], a: [30, -35], b: [30, 35], c: [210, -35], d: [210, 35] },
    wires: [
      { from: 'S', to: 's' },
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c', label: 'A', at: 0.28 },
      { from: 'a', to: 'c', label: '!B', at: 0.72 },
      { from: 'b', to: 'd', label: '!A', at: 0.28 },
      { from: 'b', to: 'd', label: 'B', at: 0.72 },
      { from: 'c', to: 'd' },
      { from: 't', to: 'T' },
    ],
    battery: 'S',
    lamps: ['T'],
  },
  lamps: ['light'],
  table: (v) => [count(v) === 1],
  grow: 1000,
};

/** A and (B or C), or B and C. */
export const vote: Machine = {
  name: 'two votes of three',
  inputs: ['A', 'B', 'C'],
  net: {
    nodes: {
      ...{ S: [0, 0], s: [30, 0], u: [120, 0], t: [210, 0], T: [240, 0] },
      ...{ u2: [120, -55], t2: [210, -55], s3: [30, 55], t3: [210, 55] },
    },
    wires: [
      { from: 'S', to: 's' },
      { from: 's', to: 'u', label: 'A' },
      { from: 'u', to: 't', label: 'B' },
      { from: 'u', to: 'u2' },
      { from: 'u2', to: 't2', label: 'C' },
      { from: 't2', to: 't3' },
      { from: 's', to: 's3' },
      { from: 's3', to: 't3', label: 'B', at: 0.28 },
      { from: 's3', to: 't3', label: 'C', at: 0.72 },
      { from: 't', to: 'T' },
    ],
    battery: 'S',
    lamps: ['T'],
  },
  lamps: ['go'],
  table: (v) => [count(v) >= 2],
  grow: 1000,
};

/** The stair light, and a tube from behind its switch A over a switch B to the second lamp. */
export const half: Machine = {
  name: 'half adder',
  inputs: ['A', 'B'],
  net: {
    nodes: {
      ...{ S: [0, 0], s: [30, 0], a: [30, -35], b: [30, 35], p: [120, -35], c: [210, -35], d: [210, 35] },
      ...{ t: [210, 0], T: [240, 0], q: [120, -90], C: [240, -90] },
    },
    wires: [
      { from: 'S', to: 's' },
      { from: 'a', to: 'b' },
      { from: 'a', to: 'p', label: 'A' },
      { from: 'p', to: 'c', label: '!B' },
      { from: 'b', to: 'd', label: '!A', at: 0.28 },
      { from: 'b', to: 'd', label: 'B', at: 0.72 },
      { from: 'c', to: 'd' },
      { from: 't', to: 'T' },
      { from: 'p', to: 'q' },
      { from: 'q', to: 'C', label: 'B' },
    ],
    battery: 'S',
    lamps: ['C', 'T'],
  },
  lamps: ['2', '1'],
  table: (v) => [count(v) === 2, count(v) === 1],
  grow: 1000,
};

/** The battery stands inside a ring; the lamp of the 2 stands inside too, the lamp of the 1 above the ring. */
export const full: Machine = {
  name: 'full adder',
  inputs: ['A', 'B', 'C'],
  net: {
    nodes: {
      ...{
        S: [84, 0],
        p: [84, -76],
        q: [84, 76],
        e1: [0, -76],
        e2: [0, 76],
        o1: [313, -76],
        o2: [313, 76],
        o: [313, 0],
      },
      ...{ m: [157, 0], K: [234, 0], e3: [0, -130], o3: [313, -130], T: [156, -130] },
    },
    wires: [
      { from: 'S', to: 'p', label: 'A', at: 0.56 },
      { from: 'S', to: 'q', label: '!A', at: 0.56 },
      { from: 'e1', to: 'p', label: 'B' },
      { from: 'e2', to: 'q', label: '!B' },
      { from: 'p', to: 'o1', label: '!B' },
      { from: 'q', to: 'o2', label: 'B' },
      { from: 'e3', to: 'e2' },
      { from: 'o3', to: 'o2' },
      { from: 'e3', to: 'T', label: 'C' },
      { from: 'T', to: 'o3', label: '!C' },
      { from: 'S', to: 'm', label: 'A', at: 0.55 },
      { from: 'm', to: 'K', label: 'B', at: 0.43 },
      { from: 'K', to: 'o', label: 'C' },
    ],
    battery: 'S',
    lamps: ['K', 'T'],
  },
  lamps: ['2', '1'],
  table: (v) => [count(v) >= 2, count(v) % 2 === 1],
  grow: 1500,
};

const number = (v: Inputs) => 2 * Number(v.A2) + Number(v.A1) + 2 * Number(v.B2) + Number(v.B1);
/** Two numbers from 0 to 3. Left of the battery the lamps of the 4 and the 1, right of it the lamp of the 2 in a ring. */
export const adder: Machine = {
  name: 'two bits plus two bits',
  inputs: ['A2', 'A1', 'B2', 'B1'],
  net: {
    nodes: {
      ...{ S: [0, 0], n: [0, -100], n2: [0, -50], s2: [0, 50], s: [0, 100] },
      // Right: no carry (upper ways) and carry (lowest way) of the first digits, then the ring.
      ...{ k: [90, -100], k2: [90, -50], i: [222, -100], j: [222, -50], u: [222, 100], v: [222, 50] },
      ...{ x1: [135, -50], x2: [135, 50], x: [135, 0], y1: [309, -50], y2: [309, 50], y: [309, 0], M: [222, 0] },
      // Left: the lamp of the 4 above, the lamp of the 1 below.
      ...{ c: [-222, -100], g: [-138, -50], g2: [-138, 0], c2: [-222, -50], c3: [-222, 0], H: [-252, -50] },
      ...{ d: [-222, 50], d2: [-222, 100], d3: [-222, 75], L: [-252, 75] },
    },
    wires: [
      { from: 'n', to: 's' },
      { from: 'n', to: 'k', label: '!A1' },
      { from: 'n2', to: 'k2', label: '!B1' },
      { from: 'k', to: 'k2' },
      { from: 'k', to: 'i' },
      { from: 'i', to: 'j' },
      { from: 's', to: 'u', label: 'A1', at: 0.2 },
      { from: 's', to: 'u', label: 'B1', at: 0.5 },
      { from: 'u', to: 'v' },
      { from: 'x1', to: 'x2' },
      { from: 'y1', to: 'y2' },
      { from: 'x1', to: 'j', label: '!A2' },
      { from: 'j', to: 'y1', label: 'A2' },
      { from: 'x2', to: 'v', label: 'A2' },
      { from: 'v', to: 'y2', label: '!A2' },
      { from: 'x', to: 'M', label: 'B2' },
      { from: 'M', to: 'y', label: '!B2' },
      { from: 'n', to: 'c', label: 'A2', at: 0.28 },
      { from: 'n', to: 'c', label: 'B2', at: 0.72 },
      { from: 'n2', to: 'g', label: 'A1', at: 0.26 },
      { from: 'n2', to: 'g', label: 'B1', at: 0.74 },
      { from: 'g', to: 'g2' },
      { from: 'g', to: 'c2', label: 'A2' },
      { from: 'g2', to: 'c3', label: 'B2' },
      { from: 'c', to: 'c3' },
      { from: 'c2', to: 'H' },
      { from: 's2', to: 'd', label: 'A1', at: 0.28 },
      { from: 's2', to: 'd', label: '!B1', at: 0.72 },
      { from: 's', to: 'd2', label: '!A1', at: 0.28 },
      { from: 's', to: 'd2', label: 'B1', at: 0.72 },
      { from: 'd', to: 'd2' },
      { from: 'd3', to: 'L' },
    ],
    battery: 'S',
    lamps: ['H', 'M', 'L'],
  },
  lamps: ['4', '2', '1'],
  table: (v) => [4, 2, 1].map((bit) => (number(v) & bit) > 0),
  grow: 1500,
};

export const MACHINES: Machine[] = [stairs, vote, half, full, adder];

/** All rows of the table, the first input as the highest digit: 00, 01, 10, 11. */
export const rowsOf = (m: Machine): Inputs[] =>
  Array.from({ length: 2 ** m.inputs.length }, (_, k) =>
    Object.fromEntries(m.inputs.map((x, i) => [x, ((k >> (m.inputs.length - 1 - i)) & 1) === 1])),
  );
export const bitsOf = (v: Inputs) => Object.values(v).map(Number).join('');

/** The circuit, and the light of its switches for each row. */
export function made(m: Machine): { circuit: Circuit; labels: string[]; lights: string[] } {
  const { circuit, labels } = build(m.net);
  return { circuit, labels, lights: rowsOf(m).map((v) => lightsFor(labels, v)) };
}
