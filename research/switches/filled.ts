// How full the open way is once every lamp is right: for the share FILLED of model/wire.ts.
//   node --import ./research/flow/register.mjs research/switches/filled.ts <run> ...
import { readFileSync } from 'node:fs';

interface Line {
  step: number;
  row?: string;
  turn?: string;
  raw: string;
  want: string;
  filled: number;
}
for (const run of process.argv.slice(2)) {
  const all = readFileSync(`research/worlds/out/switches/runs/${run}.jsonl`, 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => JSON.parse(l) as Line);
  const ends: number[] = [];
  all.forEach((l, i) => {
    if ((all[i + 1]?.turn !== undefined || i === all.length - 2) && l.row !== undefined) ends.push(l.filled);
  });
  console.log(run, 'at the end of each row: least', Math.min(...ends), 'most', Math.max(...ends));
}
