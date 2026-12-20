// How the tubes of each strain fall into parts, from the samples of lattice.gpu.test.ts (ADR 0106).
//
//   node --import ./research/flow/register.mjs research/start-scene/networks.ts research/start-scene/out/<name>-s*.jsonl
//
// One line per seed, then the median and the spread over the seeds, and the shares over all seeds:
// - fed from: the first sample from which the largest part of the tubes of every strain touches every food site in
//   every later sample to step 16,000. A sample without tubes does not count: the first run, seed 1 on 1,024 cells,
//   wrote a whole `fed` at step 3, before a tube existed.
// - window: the samples from step 10,000 to step 16,000. `≤ 2 parts`: the samples of a strain in which its tubes lie
//   in at most 2 parts of 30 cells or more, of all samples of the three strains. `all three`: the samples in which
//   every strain is in at most 2 parts at once. `most parts`: the most parts of a strain in the window.
// - end: the parts of each strain at step 16,000.
// - A run that goes on past step 16,000 gets a second line for the samples after step 16,000.
import { readFileSync } from 'node:fs';

interface Row {
  step: number;
  sites: number;
  tubes: number[];
  nets: number[];
  fed: number[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? NaN) : ((s[m - 1] ?? NaN) + (s[m] ?? NaN)) / 2;
};
const text = (n: number | undefined) => (n === undefined ? '-' : n.toLocaleString('en-US'));
const share = (part: number, whole: number) =>
  `${String(part)} of ${String(whole)} (${((100 * part) / whole).toFixed(0)} %)`;

/** The counts of a stretch of samples. */
function count(rows: Row[]) {
  const strains = rows.flatMap((r) => r.nets);
  return {
    samples: rows.length,
    strainSamples: strains.length,
    atMostTwo: strains.filter((n) => n <= 2).length,
    allThree: rows.filter((r) => r.nets.every((n) => n <= 2)).length,
    most: Math.max(...strains),
    fed: rows.filter((r) => r.fed.every((f) => f === r.sites)).length,
  };
}

const fedFrom: number[] = [];
const total = { samples: 0, strainSamples: 0, atMostTwo: 0, allThree: 0 };
const most: number[] = [];
console.log('file | fed from | window: ≤ 2 parts, all three, most parts | end');
for (const file of process.argv.slice(2)) {
  const all = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Row)
    .filter((r) => r.tubes.some((t) => t > 0));
  const rows = all.filter((r) => r.step <= 16000);
  let from: number | undefined;
  for (const r of rows) {
    const fed = r.fed.every((f) => f === r.sites);
    if (!fed) from = undefined;
    else from ??= r.step;
  }
  if (from !== undefined) fedFrom.push(from);
  const w = count(rows.filter((r) => r.step >= 10000));
  total.samples += w.samples;
  total.strainSamples += w.strainSamples;
  total.atMostTwo += w.atMostTwo;
  total.allThree += w.allThree;
  most.push(w.most);
  const end = rows.at(-1);
  console.log(
    [
      file.split('/').pop(),
      text(from),
      `${share(w.atMostTwo, w.strainSamples)}, ${share(w.allThree, w.samples)}, ${String(w.most)}`,
      `step ${text(end?.step)}: [${end?.nets.join(', ') ?? ''}]`,
    ].join(' | '),
  );
  const after = all.filter((r) => r.step > 16000);
  if (after.length > 0) {
    const a = count(after);
    const last = after.at(-1);
    console.log(
      `  after step 16,000: ${share(a.atMostTwo, a.strainSamples)} of the strains in ≤ 2 parts, ` +
        `${share(a.allThree, a.samples)} with all three, most parts ${String(a.most)}, ` +
        `${share(a.fed, a.samples)} with every strain on every food; step ${text(last?.step)}: [${last?.nets.join(', ') ?? ''}]`,
    );
  }
}
console.log(
  `fed from: median ${text(median(fedFrom))}, ${text(Math.min(...fedFrom))} to ${text(Math.max(...fedFrom))} ` +
    `(${String(fedFrom.length)} seeds)`,
);
console.log(`window, a strain in ≤ 2 parts: ${share(total.atMostTwo, total.strainSamples)}`);
console.log(`window, all three strains in ≤ 2 parts at once: ${share(total.allThree, total.samples)}`);
console.log(`window, most parts of a strain: ${String(Math.min(...most))} to ${String(Math.max(...most))} by seed`);
