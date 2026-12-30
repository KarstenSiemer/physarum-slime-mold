// Does gate.c give the same runs as gate.ts? One run per case and row: output, agents and first steps on the foods.
// node research/circuits/check.ts <compiled gate.c>
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const program = process.argv[2]!;
const P = 'win=7 passes=1 cov=9',
  A = 'win=3 passes=4 cov=3';
const cases = [
  `gate=G1 rows=01,10,11 steps=5000 dep=2 gmin=3 n0=5 ss=1 seed0=101 ${P}`,
  `gate=G1 rows=01,10,11 steps=5000 dep=1.5 gmin=1 n0=20 ss=0.5 seed0=102 ${P}`,
  `gate=G1 rows=01,10,11 steps=5000 dep=3 gmin=2 n0=50 ss=1 seed0=103 ${A}`,
  `gate=G1 rows=01,10,11 steps=5000 dep=1 gmin=3 n0=5 ss=0.5 seed0=104 ${A}`,
  `gate=G2 rows=001,011,101,111 steps=6000 dep=2.5 gmin=2 n0=20 ss=1 seed0=105 ${P}`,
  `gate=G2 rows=001,011,101,111 steps=6000 dep=2.5 gmin=2 n0=20 ss=0.5 seed0=106 ${A}`,
];
let bad = 0,
  all = 0;
for (const c of cases) {
  const k = [...c.split(' '), 'seeds=1'];
  const js = execFileSync('node', [fileURLToPath(new URL('gate.ts', import.meta.url)), ...k, 'order=sense'], {
    encoding: 'utf8',
  });
  const a = js
    .split(' | ')
    .slice(1, -1)
    .map((s) => {
      const m = /^(\d+)->.*\{"(\d+)":1\} agents (\d+) first (\S+)/.exec(s);
      return m!.slice(1).join(' ');
    });
  const b = execFileSync(program, k, { encoding: 'utf8' })
    .trim()
    .split('\n')
    .map((l) =>
      l
        .split(' ')
        .filter((_, i) => i !== 1)
        .join(' '),
    );
  a.forEach((x, i) => {
    all++;
    if (x === b[i]) return;
    bad++;
    console.log('DIFFERENT', c, '|', x, '|', b[i]);
  });
}
console.log(`${all - bad} of ${all} runs are the same`);
process.exitCode = bad ? 1 : 0;
