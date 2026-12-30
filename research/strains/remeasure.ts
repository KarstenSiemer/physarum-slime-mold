// Takes the numbers of the pictures again from the trails that a run with STRAINS_KEEP=1 kept, after a change of
// measure.ts. No GPU. Only `alive` and `clump`, the numbers of the agents, stay those of the run.
//   node --import ./research/flow/register.mjs research/strains/remeasure.ts <output folder>
// It writes remeasured.jsonl beside results.jsonl.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRows } from './judge';
import { alike, pairsOf, short, stateOf, tonesOf, unpackTrail, type Field } from './measure';

const out = process.argv[2];
if (!out) throw new Error('usage: remeasure.ts <output folder>');
const rows = readRows(join(out, 'results.jsonl')).filter((r) => r.error === undefined);
let done = 0;
for (const r of rows) {
  const n = r.states[0]!.strains.length;
  const fields: Field[] = [];
  for (let k = 1; k <= r.states.length + 3; k++) {
    const files = Array.from({ length: n }, (_, i) =>
      join(out, 'fields', `${r.name}-${String(k)}-${'abcd'[i] ?? ''}.log`),
    );
    if (!files.every((f) => existsSync(f))) break;
    const trail = new Float32Array(r.w * r.h * 4);
    files.forEach((f, i) => {
      unpackTrail(readFileSync(f), trail, i);
    });
    fields.push({ w: r.w, h: r.h, n, trail, agents: files.map(() => new Uint16Array(r.w * r.h)) });
  }
  if (fields.length !== r.states.length + 3) continue;
  const tones = fields.map((f) => tonesOf(f));
  r.states = r.states.map((old, k) => {
    const now = stateOf(fields[k]!, tones[k]);
    const strains = now.strains.map((s, i) => ({ ...s, alive: old.strains[i]!.alive, clump: old.strains[i]!.clump }));
    return { step: old.step, ...now, strains };
  });
  const [late, a1, a2, a32] = tones.slice(-4);
  r.after1 = alike(late!, a1!);
  r.after2 = alike(late!, a2!);
  r.after32 = alike(late!, a32!);
  r.since = alike(tones.at(-5) ?? late!, late!);
  r.pairs = pairsOf(late!, a32!, r.w, r.h);
  done++;
}
writeFileSync(join(out, 'remeasured.jsonl'), rows.map((r) => `${JSON.stringify(short(r))}\n`).join(''));
console.log(`${String(done)} of ${String(rows.length)} rows measured again`);
