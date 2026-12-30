import { describe, expect, it } from 'vitest';
import {
  CIRCUITS,
  circuitShapes,
  isLit,
  planOf,
  rowsOf as appRows,
  SIZE,
  type Circuit,
} from '../../src/model/circuits';
import { away, envOf, eraser, wallsOf, wanted } from './circuit';
import { adder, bitsOf, half, made, MACHINES, rowsOf, stairs, vote, type Machine } from './circuits';
import { shapesOf } from './job';
import { three } from './ladder';

/** Whether a stroke covers a point. The box around the stroke comes first: most strokes lie far away. */
const covers = (s: number[], x: number, y: number) => {
  const [x0, y0, x1, y1, r] = s as [number, number, number, number, number];
  if (x < Math.min(x0, x1) - r || x > Math.max(x0, x1) + r) return false;
  if (y < Math.min(y0, y1) - r || y > Math.max(y0, y1) + r) return false;
  return away(x, y, s) <= r;
};

describe.each([...MACHINES, three])('$name', (m) => {
  const { circuit, lights } = made(m);
  it('shows every row of its table over open ground', () => {
    expect(lights.map((bits) => wanted(circuit, bits))).toEqual(rowsOf(m).map((v) => m.table(v)));
  });
  it('takes a light back with an eraser that reaches no wall, no food and no other light', () => {
    const [w] = circuit.size;
    const each = circuit.switches.flatMap((s, i) => s.map((l) => ({ l, i, e: eraser(l) })));
    const lit = envOf(circuit, '1'.repeat(circuit.switches.length));
    /** Cells where an eraser reaches a wall or a food, and where it leaves a light or takes another one. */
    const [hurt, wrong]: [number[], number[]] = [[], []];
    for (let k = 0; k < lit.length / 4; k++) {
      const [wall, food, light] = [lit[k * 4], lit[k * 4 + 1], lit[k * 4 + 2]];
      if (!wall && !food && !light) continue;
      const [x, y] = [(k % w) + 0.5, Math.floor(k / w) + 0.5];
      const gone = each.filter(({ e }) => covers(e, x, y));
      if ((wall || food) && gone.length) hurt.push(k);
      if (!light) continue;
      const by = each.filter(({ l }) => covers(l, x, y));
      if ((!wall && by.some((p) => !gone.includes(p))) || gone.some((p) => !by.includes(p))) wrong.push(k);
    }
    expect({ hurt, wrong }).toEqual({ hurt: [], wrong: [] });
  });
  it('fits the grid of the app, wider than high', () => {
    const [w, h] = circuit.size;
    expect(w).toBeGreaterThanOrEqual(h);
    expect(w).toBeLessThanOrEqual(1000);
    expect(wallsOf(circuit.open).every(([x0, y0, x1, y1]) => Math.min(x0!, y0!, x1!, y1!) >= 0)).toBe(true);
  });
});

describe('the circuits of the app (src/model/circuits.ts)', () => {
  const PAIRS = [
    [CIRCUITS['stair-light'], stairs],
    [CIRCUITS['two-of-three'], vote],
    [CIRCUITS['one-plus-one'], half],
    [CIRCUITS['adds-0-to-3'], adder],
  ] as const satisfies [Circuit, Machine][];

  it.each(PAIRS)('have the plan, the light and the table that were counted', (app: Circuit, m) => {
    const { circuit, labels, lights } = made(m);
    const plan = planOf(app);
    expect(plan.lattice).toEqual(circuit.size);
    // The foods and the walls, in the frame of the app and with the same digits. An old link holds the food of each
    // lamp. Since ADR 0132 a lamp is no food.
    const counted0122 = shapesOf(circuit);
    expect(circuitShapes(app, true).slice(plan.patches.length)).toEqual(counted0122);
    const [battery, ...rest] = counted0122;
    expect(circuitShapes(app).slice(plan.patches.length)).toEqual([battery, ...rest.filter((e) => e.kind !== 'food')]);
    const six = (v: number[]) => v.map((x) => x.toFixed(6)).join(' ');
    const counted = labels.flatMap((l, i) => circuit.switches[i]!.map((s) => `${l} ${six(s.slice(0, 5))}`));
    const mine = plan.patches.map((p) => {
      const name = `${p.opensAt === '1' ? '' : '!'}${app.inputs[p.input]!.id}`;
      return `${name} ${six([...p.stroke, SIZE.light])}`;
    });
    expect(mine.sort()).toEqual(counted.sort());
    rowsOf(m).forEach((v, r) => {
      const row = appRows(app)[r]!;
      expect(row).toBe(bitsOf(v));
      expect(app.table(row)).toEqual(m.table(v));
      for (const p of plan.patches) {
        const label = `${p.opensAt === '1' ? '' : '!'}${app.inputs[p.input]!.id}`;
        expect(isLit(p, row)).toBe(lights[r]![labels.indexOf(label)] === '1');
      }
    });
  });
});
