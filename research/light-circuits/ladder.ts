// Lays out any formula of "in a row" (all) and "side by side" (any) as channels that never cross, so every truth table has a
// plan. The battery stands on an upright channel; each lamp has its own net to the left or the right of it.
import type { Net } from './circuit';
import type { Inputs, Machine } from './circuits';

type Formula = string | { all: Formula[] } | { any: Formula[] };
const all = (...f: Formula[]): Formula => ({ all: f });
const any = (...f: Formula[]): Formula => ({ any: f });
const no = (x: string) => (x.startsWith('!') ? x.slice(1) : `!${x}`);
/** One and only one of two; `same`: both or none. */
const one = (x: string, y: string) => any(all(x, no(y)), all(no(x), y));
const same = (x: string, y: string) => any(all(x, y), all(no(x), no(y)));

const [LONG, ROW, STUB] = [68, 50, 30];
const wide = (f: Formula): number =>
  typeof f === 'string'
    ? LONG
    : 'all' in f
      ? f.all.reduce((s, g) => s + wide(g), 0)
      : Math.max(...f.any.map((g) => wide(g)));
const high = (f: Formula): number =>
  typeof f === 'string'
    ? 1
    : 'all' in f
      ? Math.max(...f.all.map((g) => high(g)))
      : f.any.reduce((s, g) => s + high(g), 0);

/** `lamps`: the name, the formula and the side of the battery of each lamp. */
export function ladder(lamps: { name: string; f: Formula; left?: boolean }[]): Net {
  const net: Net = { nodes: {}, wires: [], battery: 'S', lamps: [] };
  const node = (x: number, y: number) => {
    const name = `${x} ${y}`;
    net.nodes[name] = [x, y];
    return name;
  };
  const wire = (x0: number, y0: number, x1: number, y1: number, label?: string) => {
    if (x0 !== x1 || y0 !== y1)
      net.wires.push({ from: node(x0, y0), to: node(x1, y1), ...(label === undefined ? {} : { label }) });
  };
  /** Draws f from (x, y) in the direction d and returns the x of its end. */
  const draw = (f: Formula, x: number, y: number, d: number): number => {
    if (typeof f === 'string') {
      wire(x, y, x + d * LONG, y, f);
      return x + d * LONG;
    }
    if ('all' in f) return f.all.reduce((at, g) => draw(g, at, y, d), x);
    const end = x + d * wide(f);
    let row = y;
    let last = y;
    for (const g of f.any) {
      wire(draw(g, x, row, d), row, end, row);
      last = row;
      row += ROW * high(g);
    }
    wire(x, y, x, last);
    wire(end, y, end, last);
    return end;
  };
  const rows = [0, 0];
  const far = [true, false].map((left) => Math.max(0, ...lamps.filter((l) => !!l.left === left).map((l) => wide(l.f))));
  const starts: number[] = [];
  for (const { f, left } of lamps) {
    const side = left ? 0 : 1;
    const d = left ? -1 : 1;
    const y = rows[side]! * ROW;
    starts.push(y);
    const end = draw(f, 0, y, d);
    const x = d * (far[side]! + STUB);
    wire(end, y, x, y);
    net.lamps.push(node(x, y));
    rows[side]! += high(f);
  }
  const low = Math.max(...starts);
  const mid = ROW * (Math.round(low / ROW / 2) + 0.5);
  wire(0, 0, 0, Math.max(low, mid));
  net.nodes.S = [0, mid];
  return net;
}

const carry2 = any(all('A2', 'B2'), all(any('A2', 'B2'), 'A1', 'B1'));
const none2 = any(all('!A2', '!B2'), all(any('!A2', '!B2'), any('!A1', '!B1')));
const value = (v: Inputs, x: string) => 4 * Number(v[`${x}3`]) + 2 * Number(v[`${x}2`]) + Number(v[`${x}1`]);
/** Two numbers from 0 to 7. */
export const three: Machine = {
  name: 'three bits plus three bits',
  inputs: ['A3', 'A2', 'A1', 'B3', 'B2', 'B1'],
  net: ladder([
    { name: '8', f: any(all('A3', 'B3'), all(any('A3', 'B3'), carry2)), left: true },
    { name: '4', f: any(all(same('A3', 'B3'), carry2), all(one('A3', 'B3'), none2)) },
    { name: '2', f: any(all(same('A2', 'B2'), 'A1', 'B1'), all(one('A2', 'B2'), any('!A1', '!B1'))), left: true },
    { name: '1', f: one('A1', 'B1') },
  ]),
  lamps: ['8', '4', '2', '1'],
  table: (v) => [8, 4, 2, 1].map((bit) => ((value(v, 'A') + value(v, 'B')) & bit) > 0),
  grow: 2000,
};
