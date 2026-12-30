// Turns the words of run.sh into one job as JSON.
//   job.ts <scene> <today|joined> <seeds, as 101-105 or 101,103> <steps> [name=value ...]
// Names: end=1 (a dump where a run with touch stops), every, dumps, pics (steps, as 1000,5000 or 2000:20000:2000 = from:to:by), touch, tag, kind, tools (JSON); every other
// name is a setting of the model, for a test of the model itself: capacity=1.2 or lattice=1024,640.
import { GRIDS } from './joined.ts';
import { EXTRA } from './layouts.ts';
import { defaultSettings } from '../../src/model/params.ts';
import { presetById } from '../../src/model/presets.ts';
import type { Job } from './run.gpu.test.ts';

const [scene = '', model = '', seeds = '', until = '', ...more] = process.argv.slice(2);
if (model !== 'today' && model !== 'joined') throw new Error('the second word is today or joined');
if (!presetById(scene) && !EXTRA[scene]) throw new Error(`no scene ${scene}`);
if (model === 'joined' && !GRIDS[scene] && !EXTRA[scene]) throw new Error(`${scene} has no grid in joined.ts`);

const list = (text: string): number[] =>
  text.split(',').flatMap((part) => {
    const [from = NaN, to = from, by = 1] = part.split(part.includes(':') ? ':' : '-').map(Number);
    return Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
  });

const steps = Number(until);
const job: Job = { scene, model, seeds: list(seeds), until: steps, every: 1000, dumps: [steps], pics: [steps] };
const patch: Record<string, unknown> = {};
for (const word of more) {
  const at = word.indexOf('=');
  const [key, value] = [word.slice(0, at), word.slice(at + 1)];
  if (key === 'every' || key === 'touch') job[key] = Number(value);
  else if (key === 'dumps' || key === 'pics') job[key] = value ? list(value) : [];
  else if (key === 'end') job.end = value === '1';
  else if (key === 'drops') job.drops = list(value);
  else if (key === 'tag') job.tag = value;
  else if (key === 'kind') job.kind = value as 'webgl2';
  else if (key === 'tools') job.tools = JSON.parse(value) as NonNullable<Job['tools']>;
  else if (key === 'lattice') patch[key] = value.split(',').map(Number);
  else if (key in defaultSettings()) patch[key] = value === 'true' || (value === 'false' ? false : Number(value));
  else throw new Error(`no setting ${key}`);
}
if (Object.keys(patch).length > 0) {
  job.patch = patch;
  job.tag ??= Object.entries(patch)
    .map(([k, v]) => `${k}${String(v).replace(',', 'x')}`)
    .join('-');
}
if (![...job.seeds, steps, ...job.dumps, ...job.pics].every(Number.isFinite)) throw new Error('a number is wrong');
console.log(JSON.stringify(job));
