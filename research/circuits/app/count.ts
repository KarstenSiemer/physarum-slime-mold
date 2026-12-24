// count.ts <results.jsonl> [agents needed on a food, 10]: right runs of each row, by the agents on the foods, then also by the tube.
import { readFileSync } from 'node:fs';
const need = +(process.argv[3] ?? 10);
interface Row {
  n: number;
  /** Right by the agents on the foods; right also by the tubes. */
  a: number;
  b: number;
  got: Record<string, number>;
  alive: number;
}
interface Line {
  name: string;
  kind?: string;
  step: number;
  want: Record<string, string>;
  res?: Record<string, { on: number[][]; tube: number[]; alive: number[] }[]>;
  full?: number[];
  ms?: number;
}
const sum = new Map<string, { rows: Record<string, Row>; full?: number[]; ms?: number }>();
for (const line of readFileSync(process.argv[2]!, 'utf8').split('\n').filter(Boolean)) {
  const r = JSON.parse(line) as Line;
  if (!r.res) {
    console.log(line.slice(0, 300));
    continue;
  }
  const key = `${r.name} ${r.kind ?? ''} ${r.step}`;
  const e: { rows: Record<string, Row>; full?: number[]; ms?: number } = sum.get(key) ?? { rows: {} };
  if (!sum.has(key)) Object.assign(e, { full: r.full, ms: r.ms });
  sum.set(key, e);
  for (const [bits, list] of Object.entries(r.res)) {
    const t = (e.rows[bits] ??= { n: 0, a: 0, b: 0, got: {}, alive: 0 });
    for (const g of list) {
      const got = g.on.map((c) => (c.reduce((x, y) => x + y) >= need ? 1 : 0)).join('');
      const tube = g.on.map((c, k) => (c.reduce((x, y) => x + y) >= need && g.tube[k] ? 1 : 0)).join('');
      t.n++;
      t.a += +(got === r.want[bits]);
      t.b += +(got === r.want[bits] && tube === got);
      t.got[got] = (t.got[got] ?? 0) + 1;
      t.alive += g.alive.reduce((x, y) => x + y);
    }
  }
}
for (const [k, e] of sum)
  console.log(
    k.padEnd(28),
    Object.entries(e.rows)
      .map(
        ([b, t]) =>
          `${b}: ${t.a}/${t.b} of ${t.n} ${JSON.stringify(t.got).replaceAll('"', '')} n=${Math.round(t.alive / t.n)}`,
      )
      .join(' | '),
    e.full ? `full ${e.full.join()}` : '',
    e.ms ? `${e.ms} ms` : '',
  );
