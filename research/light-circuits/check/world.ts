// The circuits as published in circuits.json, painted by a painter of its own, and what each lamp must show by plain sums.
import { lightByte } from '../../../src/engine/brush';
import type { EnvShape } from '../../../src/model/presets';
import type { Settings, Strain } from '../../../src/model/params';

export interface Plate {
  name: string;
  inputs: string[];
  lamps: string[];
  lattice: [number, number];
  growInTheDark: number;
  battery: number[];
  lampPlaces: number[][];
  switches: { label: string; light: number[][]; eraser: number[][] }[];
  rows: { inputs: string; light: string; lamps: string }[];
  env: EnvShape[];
}
export interface Book {
  settings: Settings & { strain: Strain };
  circuits: Plate[];
}

/** What the lamps must show, from the names of the inputs only: A or A1 is worth 1, A2 worth 2, A3 worth 4. */
export function truth(p: Plate, bits: string): string {
  const total = Array.from(bits).reduce((s, b, i) => s + Number(b) * 2 ** (Number(p.inputs[i]!.slice(1) || 1) - 1), 0);
  if (p.name === 'stair light') return `${total % 2}`;
  if (p.name === 'two votes of three') return `${Number(total > 1)}`;
  return p.lamps.map((l) => Number((total & Number(l)) !== 0)).join('');
}
/** The light of a row, from the labels only. */
export const lightOf = (p: Plate, bits: string) =>
  p.switches
    .map(({ label }) => {
      const v = bits[p.inputs.indexOf(label.replace('!', ''))] === '1';
      return Number(label.startsWith('!') ? v : !v);
    })
    .join('');

function near(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-6)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
/** The bytes of env: wall, food, light, 0. */
export function paint(p: Plate, light: string): Uint8Array {
  const [w, h] = p.lattice;
  const out = new Uint8Array(w * h * 4);
  const each = (s: number[], f: (k: number, d: number) => void) => {
    const [ax, ay, bx, by, r] = s as [number, number, number, number, number];
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)); y < Math.min(h, Math.max(ay, by) + r + 1); y++)
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)); x < Math.min(w, Math.max(ax, bx) + r + 1); x++) {
        const d = near(x + 0.5, y + 0.5, ax, ay, bx, by);
        if (d <= r) f((y * w + x) * 4, d);
      }
  };
  const cell = (at: readonly number[]) => [(at[0]! * w) / 1.6 + w / 2, at[1]! * h + h / 2];
  const shapes = p.env as unknown as { kind: string; at: number[]; to?: number[]; r: number }[];
  const line = (s: (typeof shapes)[number]) => [...cell(s.at), ...cell(s.to ?? s.at), s.r * h];
  for (const s of shapes) if (s.kind === 'food') each(line(s), (k) => (out[k + 1] = 255));
  p.switches.forEach((s, i) => {
    if (light[i] === '1')
      for (const l of s.light) each(l, (k, d) => (out[k + 2] = Math.max(out[k + 2]!, lightByte(d, l[4]!))));
  });
  for (const s of shapes)
    if (s.kind === 'wall')
      each(line(s), (k) => {
        out.set([255, 0, 0, 0], k);
      });
  return out;
}
/** The trivial answer: water poured into the battery that no lit cell and no wall lets through. */
export function poured(p: Plate, env: Uint8Array, from: number[]): Uint8Array {
  const [w] = p.lattice;
  const seen = new Uint8Array(env.length / 4);
  const todo = [...from];
  for (const k of todo) seen[k] = 1;
  while (todo.length) {
    const k = todo.pop()!;
    for (const n of [k - 1, k + 1, k - w, k + w])
      if (n >= 0 && n < seen.length && !seen[n] && !env[n * 4] && !env[n * 4 + 2]) {
        seen[n] = 1;
        todo.push(n);
      }
  }
  return seen;
}
