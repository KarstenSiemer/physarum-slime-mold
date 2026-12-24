// count.ts <rows.jsonl> [agents on a food]: right runs with 95 % ranges (Wilson).
import { readFileSync } from 'node:fs';
const need = +(process.argv[3] ?? 10);
const want: Record<string, string> = { '00': '00', '01': '10', 10: '10', 11: '11' };
const wilson = (k: number, n: number) => {
  const [z, p] = [1.96, k / n];
  const d = 1 + (z * z) / n;
  const m = (p + (z * z) / (2 * n)) / d;
  const r = (z / d) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return `${(100 * Math.max(0, m - r)).toFixed(0)}-${(100 * Math.min(1, m + r)).toFixed(0)}%`;
};
interface Run {
  name: string;
  kind: string;
  row: string;
  step: number;
  on: Record<'OR' | 'AND', [number, number]>;
  joined: Record<'OR' | 'AND', boolean>;
  arm: [number, number];
  alive: [number, number];
}
const groups = new Map<string, Run[]>();
for (const line of readFileSync(process.argv[2]!, 'utf8').split('\n').filter(Boolean)) {
  const r = JSON.parse(line) as Run;
  if (!('on' in r)) {
    console.log(line);
    continue;
  }
  const key = [r.name, r.kind, r.row, r.step].join(' ');
  groups.set(key, [...(groups.get(key) ?? []), r]);
}
const sum = (a: [number, number]) => a[0] + a[1];
for (const [key, list] of groups) {
  const row = key.split(' ')[2]!;
  const got = list.map((r) => `${+(sum(r.on.OR) >= need)}${+(sum(r.on.AND) >= need)}`);
  const ok = got.filter((g) => g === want[row]).length;
  const tubes = list.filter(
    (r, i) =>
      got[i] === want[row] && (got[i]!.startsWith('0') || r.joined.OR) && (got[i]!.endsWith('0') || r.joined.AND),
  ).length;
  const tally: Record<string, number> = {};
  for (const g of got) tally[g] = (tally[g] ?? 0) + 1;
  const mean = (f: (r: Run) => number) => Math.round(list.reduce((a, r) => a + f(r), 0) / list.length);
  const span = (f: (r: Run) => number) => `${Math.min(...list.map(f))}..${Math.max(...list.map(f))}`;
  console.log(
    `${key}: ${ok}/${list.length} (${wilson(ok, list.length)}) joined ${tubes} ${JSON.stringify(tally).replaceAll('"', '')} OR x/y ${mean((r) => r.on.OR[0])}/${mean((r) => r.on.OR[1])} AND x/y ${mean((r) => r.on.AND[0])}/${mean((r) => r.on.AND[1])} [${span((r) => sum(r.on.AND))}] ANDlane ${mean((r) => sum(r.arm))} max ${Math.max(...list.map((r) => sum(r.arm)))} alive ${mean((r) => r.alive[0])}/${mean((r) => r.alive[1])}`,
  );
}
