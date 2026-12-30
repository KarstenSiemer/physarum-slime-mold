// tally.ts <folder> <name>...: the second count. Reads <folder>/<name>/rows.jsonl.
import { readFileSync } from 'node:fs';

interface Row {
  job: string;
  error?: string;
  plate: string;
  copy: string;
  phase: number;
  bits: string;
  from: string;
  since: number;
  want: string;
  side: number[];
  corner: number[];
  middle: number[];
  band5: number[];
  hop?: number[];
  filled: number;
  same: number;
  odd?: number;
  walls?: number;
}
const q = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))];
const [folder, ...names] = process.argv.slice(2) as [string, ...string[]];
for (const name of names) {
  const rows = readFileSync(`${folder}/${name}/rows.jsonl`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Row);
  for (const r of rows) if (r.error) console.log('ERROR', name, r.error);
  const all = rows.filter((r) => !r.error);
  const dark = all.filter((r) => r.phase === 0);
  const on = (r: Row, key: 'side' | 'corner' | 'middle', level: number) =>
    r[key].map((v) => Number(v >= level)).join('');
  const right = (list: Row[], key: 'side' | 'corner' | 'middle', level: number) =>
    list.filter((r) => on(r, key, level) === r.want).length;
  console.log(
    `== ${all[0]!.job}: ${dark.length} copies; grown in the dark, all lamps on ${right(dark, 'side', 0.08)}/${dark.length}, open cells over 0.08: ${q(
      dark.map((r) => r.filled),
      0.5,
    )}`,
  );
  for (const since of [50, 100, 150, 200]) {
    const at = all.filter((r) => r.phase > 0 && r.since === since);
    const each = [0.02, 0.04, 0.06, 0.08, 0.1, 0.12].map((l) => `${l}:${right(at, 'side', l)}`).join(' ');
    console.log(
      `  +${since}: ${right(at, 'side', 0.08)}/${at.length}; by level ${each}; over corners ${right(at, 'corner', 0.08)}; to the middles ${right(at, 'middle', 0.08)}`,
    );
  }
  const at = all.filter((r) => r.phase > 0 && r.since === 100);
  const table = new Map<string, [number, number]>();
  for (const r of at) {
    const c = table.get(r.bits) ?? [0, 0];
    table.set(r.bits, [c[0] + Number(on(r, 'side', 0.08) === r.want), c[1] + 1]);
  }
  const bad = [...table].filter(([, c]) => c[0] < c[1]);
  console.log(
    `  rows of at least ${Math.min(...[...table.values()].map((c) => c[1]))}; not all right:`,
    bad.join('; ') || 'none',
  );
  const lamps = at.flatMap((r) =>
    r.side.map((side, i) => ({
      want: r.want[i] === '1',
      side,
      corner: r.corner[i]!,
      band: r.band5[i]!,
      hop: r.hop?.[i] ?? 9,
      was: r.from,
    })),
  );
  const [lit, off] = [lamps.filter((l) => l.want), lamps.filter((l) => !l.want)];
  const spread = (v: number[]) => [0, 0.05, 0.5, 0.95, 0.9999].map((p) => q(v, p)).join(' ');
  console.log(
    `  lamps on: best path ${spread(lit.map((l) => l.side))}; band of 5 ${lit.filter((l) => l.band >= 0.08).length}/${lit.length}; hop <= 2.3 ${lit.filter((l) => l.hop <= 2.3).length}, <= 3.2 ${lit.filter((l) => l.hop <= 3.2).length}`,
  );
  console.log(
    `  lamps off: best path ${spread(off.map((l) => l.side))}; none over corners at 0.04 ${off.filter((l) => l.corner < 0.04).length}/${off.length}; hop > 2.3 ${off.filter((l) => l.hop > 2.3).length}, > 3.2 ${off.filter((l) => l.hop > 3.2).length}, > 5.1 ${off.filter((l) => l.hop > 5.1).length}`,
  );
  console.log(
    `  slime against poured water at +100: same cells ${q(
      at.map((r) => r.same),
      0.5,
    )}; odd ${Math.max(...at.map((r) => r.odd ?? 0))}, wall cells lost ${Math.max(...at.map((r) => r.walls ?? 0))}`,
  );
}
