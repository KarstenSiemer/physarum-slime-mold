// Reads the results of the runner: what is broken, a score, and where a picture stands among all others (NOTES.md).
// It uses only the numbers in results.jsonl, so new limits need no new run.
//   node --import ./research/flow/register.mjs research/strains/judge.ts <results.jsonl>     a table, best first
import { existsSync, readFileSync } from 'node:fs';
import type { Job } from './job';
import type { PairNumbers, State } from './measure';

export interface Row {
  name: string;
  job: Job;
  error?: string;
  w: number;
  h: number;
  agents: number;
  states: ({ step: number } & State)[];
  after1: number[];
  after2: number[];
  after32: number[];
  since: number[];
  pairs: PairNumbers[];
  ms: number;
}

export function readRows(...files: string[]): Row[] {
  return files.flatMap((f) =>
    existsSync(f)
      ? readFileSync(f, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Row)
      : [],
  );
}

const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
const least = (v: readonly number[]) => Math.min(...v);
/** 0 below a, 1 above b, straight between them. */
const ramp = (x: number, a: number, b: number) => Math.min(1, Math.max(0, (x - a) / (b - a)));

export interface Verdict {
  /** Why the job is dropped; empty when it is kept. */
  fails: string[];
  /** 0 to 1: how much structure, detail and life the picture has. 0 for a dropped job. It is no measure of beauty. */
  score: number;
}

export function judge(r: Row): Verdict {
  if (r.error !== undefined) return { fails: ['error'], score: 0 };
  const { all, strains, rules } = r.states.at(-1)!;
  const fails: string[] = [];
  const n = strains.length;
  const letter = (i: number) => 'abcd'[i] ?? '?';
  // A strain without agents or without a trail. A trail of 0.05 is a hundredth of one deposit.
  strains.forEach((s, i) => {
    if (s.alive === 0 || s.level < 0.05) fails.push(`${letter(i)} is gone`);
    else if (n > 1 && rules[i]! < 0.03) fails.push(`${letter(i)} is drowned`);
  });
  if (n > 1 && r.pairs.some((p) => p.blend > 0.6)) fails.push('strains cover each other');
  // How many forms the picture has: squares of one distance, and closed holes and pieces.
  const cells = all.reach * r.w * r.h;
  const forms = cells / Math.max(1, all.distance) ** 2;
  if (all.reach < 0.04 || forms < 22 || (all.ground > 0.85 && all.distance > 60 && all.loops < 0.05))
    fails.push('collapsed');
  if (all.contrast < 0.12) fails.push('even');
  if (strains.every((s) => s.clump < 0.15) || (all.lines < 0.35 && all.contrast < 0.3)) fails.push('noise');
  const [a1, a2] = [mean(r.after1), mean(r.after2)];
  if (a2 - a1 > 0.05 || a1 < 0.6) fails.push('flicker');
  if (least(r.after32) > 0.9995 && least(r.since) > 0.98) fails.push('frozen');
  if (fails.length > 0) return { fails, score: 0 };

  // Parts of the score, each 0 to 1. Each rewards what the good scenes share and takes little away beyond that.
  const structure = ramp(all.contrast, 0.08, 0.3) * ramp(mean(strains.map((s) => s.clump)), 0.1, 0.5);
  const ground = ramp(all.ground, 0.1, 0.35) * (1 - ramp(all.ground, 0.8, 0.97));
  // Even dots and stripes have little spread and can look good, so it counts for a part only.
  const detail =
    (0.4 + 0.6 * ramp(all.spread + 0.5 * all.holeSpread, 0.8, 3)) * (1 - 0.6 * ramp(all.distance, 40, 100));
  const life = ramp(1 - least(r.after32), 0.002, 0.06) * (1 - ramp(1 - a1, 0.15, 0.4));
  const whole =
    ramp(Math.log2(1 + ((all.loops + all.pieces) * cells) / 1e4), 1, 6) * (0.5 + 0.5 * ramp(all.reach, 0.1, 0.5));
  const fair = n > 1 ? ramp(least(rules) * n, 0.1, 0.5) : 1;
  // Strains that lie on each other give mixed, dull colours: two strains of Closed rim end like that.
  const clear = 1 - ramp(Math.max(0, ...r.pairs.map((p) => p.blend)), 0.1, 0.5);
  const parts = [structure, ground, detail, life, whole, whole, fair, clear].map((p) => 0.1 + 0.9 * p);
  return { fails, score: parts.reduce((a, b) => a * b, 1) ** (1 / parts.length) };
}

/**
 * The character of a picture: numbers of about 0 to 1, on scales that do not depend on the other jobs. Two pictures
 * whose characters lie far apart look different.
 */
export function character(r: Row): number[] {
  const { all, strains, rules } = r.states.at(-1)!;
  const one = [
    ramp(Math.log2(Math.max(1, all.distance)), 2.3, 6),
    ramp(Math.log2(Math.max(1, all.thick)), 0.5, 4.5),
    ramp(all.ground, 0.2, 0.95),
    ramp(all.spread, 0, 4.5),
    ramp(all.lines, 0.35, 0.95),
    ramp(Math.log2(all.loops + 0.1), -3.3, 4.5),
    ramp(1 - mean(r.after32), 0, 0.5),
    ramp(all.reach, 0.2, 1) * 0.5,
  ];
  if (strains.length < 2) return one;
  // Pairs: how they lie to each other, who hunts, and how much the strains differ in thickness and in land.
  const p = r.pairs;
  const thick = strains.map((s) => Math.log2(Math.max(1, s.thick)));
  return [
    ...one,
    mean(p.map((q) => q.mix)),
    mean(p.map((q) => q.touch)),
    mean(p.map((q) => q.blend)),
    ramp(Math.max(...p.map((q) => Math.max(q.aToB, q.bToA))), 0, 2),
    ramp(Math.max(...thick) - least(thick), 0, 3),
    1 - least(rules) * rules.length,
  ];
}

/**
 * The region of a character: distance, ground and lines in three parts, thickness in two, and for more strains also
 * the mix in three and the touch in two. One winner per region keeps the variety.
 */
export function region(r: Row): string {
  const c = character(r);
  const cut = (v: number, ...at: number[]) => at.filter((x) => v >= x).length;
  const one = [cut(c[0]!, 0.33, 0.62), cut(c[2]!, 0.3, 0.65), cut(c[4]!, 0.45, 0.78), cut(c[1]!, 0.45)];
  const more = c.length > 8 ? [cut(c[8]!, 0.2, 0.7), cut(c[9]!, 0.25)] : [];
  return [r.states.at(-1)!.strains.length, ...one, ...more].join('');
}

export const far = (a: readonly number[], b: readonly number[]) =>
  Math.sqrt(a.reduce((s, v, i) => s + (v - (b[i] ?? 0)) ** 2, 0));

if (process.argv[1]?.endsWith('judge.ts')) {
  const files = process.argv.slice(2).filter((a) => a !== '--gate');
  const rows = readRows(...files).map((r) => ({ r, v: judge(r) }));
  rows.sort((a, b) => b.v.score - a.v.score);
  const f = (x: number, d = 2) => x.toFixed(d).padStart(5);
  console.log('score ground dist thick sprd loops lines after32 region name');
  for (const { r, v } of rows) {
    const all = r.error === undefined ? r.states.at(-1)!.all : undefined;
    const numbers = all
      ? [f(all.ground), f(all.distance, 0), f(all.thick, 1), f(all.spread, 1), f(all.loops, 1), f(all.lines)]
      : [];
    const tail = all ? [f(mean(r.after32)), region(r).padEnd(8)] : [r.error?.slice(0, 80) ?? ''];
    console.log([f(v.score), ...numbers, ...tail, r.name, v.fails.join(', ')].join(' '));
  }
  console.log(`${String(rows.filter(({ v }) => v.fails.length === 0).length)} of ${String(rows.length)} kept`);
  if (process.argv.includes('--gate')) {
    // The controls of scenes.json: a good one must be kept and a bad one dropped, or the limits are wrong.
    const wrong = rows.filter(
      ({ r, v }) =>
        (r.name.startsWith('good-') && v.fails.length > 0) || (r.name.startsWith('bad-') && v.fails.length === 0),
    );
    const controls = rows.filter(({ r }) => /^(good|bad)-/.test(r.name)).length;
    console.log(
      `gate: ${String(controls)} controls, wrong: ${wrong.map(({ r }) => r.name).join(', ') || 'none'}${controls < 10 ? ' (10 expected)' : ''}`,
    );
    if (wrong.length > 0 || controls < 10) process.exitCode = 1;
  }
}
