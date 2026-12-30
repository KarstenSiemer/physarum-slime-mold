// What "Add strain" with a preset does in the app, as a list of jobs for run.sh (RESULT.md). No GPU:
//   node --import ./research/flow/register.mjs research/strains/add.ts <out.json> <scene> <options>
//   --presets coral,whirls  the new strains, one job each (ids of src/model/strain-presets.ts)
//   --relations rivals,host the weights between the new strain and the others; without it those that the app takes
//   --layout mixed          another start than that of the scene
//   --side 1024             another grid than that of the scene
//   --steps 600,1500,3000   the pictures;  --seed 1;  --prefix x
//   --most 1.77             the most agents per cell of all strains together (0.35 with one agent per cell)
//   --pick                  the preset takes the place of strain A (the pick on the card), and no strain is added
//   --append                add to the file in place of a new one
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { Settings } from '../../src/model/params';
import { presetById } from '../../src/model/presets';
import {
  agentsOf,
  MOST_ONE,
  population,
  relationFor,
  strainPreset,
  takePreset,
  withPreset,
  type RelationId,
} from '../../src/model/strain-presets';
import type { Job } from './job';

/** 2^22 agents on the 1536 x 1536 cells of Closed rim. */
const MOST_SHARED = 1.77;

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    presets: { type: 'string', default: '' },
    relations: { type: 'string' },
    layout: { type: 'string' },
    side: { type: 'string' },
    steps: { type: 'string', default: '600,1500,3000' },
    seed: { type: 'string', default: '1' },
    prefix: { type: 'string', default: '' },
    most: { type: 'string' },
    pick: { type: 'boolean', default: false },
    append: { type: 'boolean', default: false },
  },
});
const [out, sceneId] = positionals;
const scene = presetById(sceneId ?? '');
if (!out || !scene) throw new Error('usage: add.ts <out.json> <scene> <options>');

function job(id: string, asked?: RelationId): Job {
  const p = strainPreset(id);
  if (!p) throw new Error(`no preset ${id}`);
  // Presets need the extended model: a scene of the Jones model runs on it.
  const s: Settings = { ...scene!.settings(), model: 'extended' };
  const relation = asked ?? relationFor(p, scene!.id);
  const strains = v.pick ? takePreset(s, 0, p) : withPreset(s, p, relation, '#f25f5c');
  const agents = v.pick ? [p.agents, ...agentsOf(s).slice(1)] : [...agentsOf(s), p.agents];
  const { density, shares } = population(agents, Number(v.most ?? (p.world === 'one' ? MOST_ONE : MOST_SHARED)));
  const seed = Number(v.seed);
  return {
    name:
      [v.prefix, scene!.id, id, v.pick ? 'pick' : relation, v.layout ?? 'scene'].filter(Boolean).join('-') +
      (seed === 1 ? '' : `.${String(seed)}`),
    mode: p.world,
    scene: scene!.id,
    ...(v.side ? { lattice: [Number(v.side), Number(v.side)] as [number, number] } : {}),
    density: s.growth ? s.density : density,
    global: {
      slimeLife: s.slimeLife,
      style: 'gel',
      balance: 1,
      ...(v.layout ? { layout: v.layout as Settings['layout'] } : {}),
    },
    strains: strains.map(({ attraction: _, ...st }, i) => ({ ...st, share: s.growth ? 1 : (shares[i] ?? 1) })),
    weights: strains.map((st) => st.attraction.slice(0, strains.length)),
    seed,
    steps: v.steps.split(',').map(Number),
  };
}

const relations = v.relations?.split(',') as RelationId[] | undefined;
const jobs = v.presets
  .split(',')
  .flatMap((id) => (relations && !v.pick ? relations.map((r) => job(id, r)) : [job(id)]));
const before = v.append && existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as Job[]) : [];
writeFileSync(out, `${JSON.stringify([...before, ...jobs], null, 1)}\n`);
console.log(`${out}: ${String(before.length + jobs.length)} jobs`);
