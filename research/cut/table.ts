// The numbers of the runs of one case as a table. node --import ./research/flow/register.mjs research/cut/table.ts rim
import { existsSync } from 'node:fs';
import { aliveOf, linesOf } from './log';
const name = process.argv[2] ?? 'rim';
for (const r of ['none', 'old', 'area', 'agent', 'edge', 'near', 'die']) {
  if (!existsSync(`research/worlds/out/cut/runs/${name}-${r}.jsonl`)) continue;
  for (const o of linesOf(`${name}-${r}`)) {
    console.log(
      r.padEnd(6),
      o.label.padEnd(6),
      `alive ${String(aliveOf(o))} trail ${(o.mass / 1e6).toFixed(2)}M colonies ${String(o.colonies)} apart ${String(o.apart)} outside ${(100 * o.outside).toFixed(1)}% inWound ${(100 * o.inWound).toFixed(1)}% filled ${(100 * o.filled).toFixed(0)}% living ${o.living.join()}`,
    );
  }
}
