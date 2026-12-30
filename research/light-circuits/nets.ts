// The shapes that a circuit is made of, each as a net (circuit.ts).
import { build, type Net } from './circuit';

type More = Partial<Net>;
export const corner = (m: More = {}) =>
  build({
    nodes: { B: [0, 0], C: [100, 0], L: [100, 80] },
    wires: [
      { from: 'B', to: 'C', label: 's' },
      { from: 'C', to: 'L' },
    ],
    battery: 'B',
    lamps: ['L'],
    ...m,
  });
/** A trunk with a switch, then two arms, one of them with a switch, a lamp on each. */
export const branch = (m: More = {}) =>
  build({
    nodes: { B: [0, 0], J: [80, 0], L: [160, 0], M: [80, 80] },
    wires: [
      { from: 'B', to: 'J', label: 's' },
      { from: 'J', to: 'L' },
      { from: 'J', to: 'M', label: 't' },
    ],
    battery: 'B',
    lamps: ['L', 'M'],
    ...m,
  });
/** Two switches side by side: OR. */
export const ring = (m: More = {}) =>
  build({
    nodes: { B: [0, 0], A: [30, 0], C: [130, 0], L: [160, 0], a: [30, -30], b: [30, 30], c: [130, -30], d: [130, 30] },
    wires: [
      { from: 'B', to: 'A' },
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c', label: 'p' },
      { from: 'b', to: 'd', label: 'q' },
      { from: 'c', to: 'd' },
      { from: 'C', to: 'L' },
    ],
    battery: 'B',
    lamps: ['L'],
    ...m,
  });
/** Two switches in a row: AND. */
export const row = (m: More = {}) =>
  build({
    nodes: { B: [0, 0], L: [170, 0] },
    wires: [
      { from: 'B', to: 'L', label: 'p', at: 0.28 },
      { from: 'B', to: 'L', label: 'q', at: 0.72 },
    ],
    battery: 'B',
    lamps: ['L'],
    ...m,
  });
/** The stair light: two ways side by side with both senses of two inputs. */
export const xor = (m: More = {}) =>
  build({
    nodes: { B: [0, 0], A: [30, 0], C: [200, 0], L: [230, 0], a: [30, -30], b: [30, 30], c: [200, -30], d: [200, 30] },
    wires: [
      { from: 'B', to: 'A' },
      { from: 'a', to: 'b' },
      { from: 'a', to: 'c', label: 'x', at: 0.28 },
      { from: 'a', to: 'c', label: '!y', at: 0.72 },
      { from: 'b', to: 'd', label: '!x', at: 0.28 },
      { from: 'b', to: 'd', label: 'y', at: 0.72 },
      { from: 'c', to: 'd' },
      { from: 'C', to: 'L' },
    ],
    battery: 'B',
    lamps: ['L'],
    ...m,
  });
