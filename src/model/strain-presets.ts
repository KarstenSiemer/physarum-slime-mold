// Presets of single strains (ADR 0118): their numbers, and the rules that fit one into a scene. The panel only calls
// these functions. The runs behind the numbers are in research/strains.
import {
  attractionSpec,
  defaultStrain,
  globalSpec,
  ruleSet,
  SHARED_CELL_KEYS,
  sharesCells,
  snap,
  strainSpec,
  type Settings,
  type StepOrder,
  type Strain,
  type StrainKey,
} from './params';

/** Agents share cells, or one agent per cell. A preset is made for one of the two worlds (ADR 0115). */
export type World = 'shared' | 'one';

/** What a preset sets beside the own weight: the behaviour, without the amount and the weights on food and light. */
type Behaviour = Omit<Record<StrainKey, number>, 'share' | 'food' | 'light'>;

/** How a new strain and the strains that are there weigh each other. The name says what the new strain is. */
export const RELATIONS = {
  lodger: { name: 'Lodger', see: 'it lives in the holes of the others, and they do not notice it', old: 0, own: -1.5 },
  host: { name: 'Host', see: 'the others live in its holes, and it does not notice them', old: -1.5, own: 0 },
  rivals: { name: 'Rivals', see: 'it and the others keep away from each other', old: -1, own: -1 },
  neighbours: { name: 'Neighbours', see: 'it and the others keep a little away from each other', old: -0.3, own: -0.3 },
} as const satisfies Record<string, { name: string; see: string; old: number; own: number }>;
export type RelationId = keyof typeof RELATIONS;

/** The relation for a scene without a test: it gave a clear picture in the most scenes (ADR 0118). */
export const UNTESTED: RelationId = 'lodger';

export interface StrainPreset {
  id: string;
  name: string;
  world: World;
  /** One sentence: what the viewer sees. */
  see: string;
  source: string;
  /** Agents per cell of this strain. */
  agents: number;
  /** −1: it flees its own trail. */
  self?: -1;
  /** It works in the scenes with growth. */
  growth?: true;
  /** It needs another strain beside it. */
  partner?: true;
  /** In shared cells: as the only strain it needs a start on the whole grid, not in one spot (needsMixed()). */
  wholeGrid?: true;
  /** The presets (ids) beside which it gave a dull picture: it is not offered beside a strain that holds one. */
  notBeside?: readonly string[];
  /** The best relation in each scene that was tested. */
  tested: Partial<Record<string, RelationId>>;
  /**
   * The numbers for a trail of the level LEVEL, in the step order STORED of its world. A preset of one agent per cell
   * has no values for the settings of shared cells.
   */
  values: Omit<Behaviour, (typeof SHARED_CELL_KEYS)[number]> & Partial<Behaviour>;
}

/** The level of the trail of every stored preset: about what Jones' agent leaves with Deposit 5 and Decay 0.1. */
export const LEVEL = 50;
const STORED: Record<World, StepOrder> = { shared: 'move-first', one: 'sense-first' };

// prettier-ignore
export const STRAIN_PRESETS: readonly StrainPreset[] = [
  {
    id: 'closed-rim',
    name: 'Closed rim',
    world: 'shared',
    see: 'Thick tubes with round holes grow behind a fringe of fine heads.',
    source: 'The scene Closed rim, with fewer agents',
    agents: 0.87,
    notBeside: ['closed-rim'],
    tested: { dunes: 'rivals', 'two-strains': 'rivals' },
    values: { sensorAngle: 37, rotationAngle: 35, sensorOffset: 1, stepSize: 0.3, decay: 0.3, deposit: 15, randomTurn: 0.06, sensorAdd: 30, stepAdd: 4.7, thickTrail: 90, lookAhead: 5, stepNoise: 0.7, crowdLimit: 64 },
  },
  {
    id: 'coral',
    name: 'Coral',
    world: 'shared',
    see: 'A slow round colony of short twigs that close into small cells.',
    source: 'Made for this app (form A of ADR 0108)',
    agents: 0.6,
    tested: { 'closed-rim': 'lodger', dunes: 'rivals' },
    values: { sensorAngle: 45, rotationAngle: 45, sensorOffset: 1.5, stepSize: 0.45, decay: 0.4, deposit: 22.5, randomTurn: 0.05, sensorAdd: 30, stepAdd: 4.55, thickTrail: 180, lookAhead: 4, stepNoise: 0.5, crowdLimit: 16 },
  },
  {
    id: 'bare-branches',
    name: 'Bare branches',
    world: 'shared',
    see: 'Thick bare arms with short side twigs, like a tree in winter.',
    source: 'Made for this app (a variant of Closed rim, ADR 0110)',
    agents: 0.8,
    tested: { 'closed-rim': 'host', dunes: 'rivals' },
    values: { sensorAngle: 37, rotationAngle: 60, sensorOffset: 1, stepSize: 0.3, decay: 0.3, deposit: 13, randomTurn: 0.02, sensorAdd: 30, stepAdd: 4.7, thickTrail: 78, lookAhead: 4, stepNoise: 0.7, crowdLimit: 64 },
  },
  {
    id: 'thick-star',
    name: 'Thick star',
    world: 'shared',
    see: 'A few very thick arms that push through or around the net of the other strain.',
    source: 'From the red strain of the scene Siege, with a weaker trail',
    agents: 0.3,
    partner: true,
    tested: { 'closed-rim': 'rivals', dunes: 'rivals' },
    values: { sensorAngle: 35.5, rotationAngle: 62, sensorOffset: 53.5, stepSize: 0.45, decay: 0.09, deposit: 3, randomTurn: 0.06, sensorAdd: 10.5, stepAdd: 4.7, thickTrail: 9, lookAhead: 5, stepNoise: 0.7, crowdLimit: 64 },
  },
  {
    id: 'silk',
    name: 'Silk',
    world: 'shared',
    see: 'Thin threads that pull straight; beside another strain they run in bundles.',
    source: 'From the scene Three-strain weave, with a Crowd limit',
    agents: 1,
    tested: { 'closed-rim': 'rivals', dunes: 'rivals' },
    values: { sensorAngle: 35, rotationAngle: 40, sensorOffset: 18, stepSize: 1.4, decay: 0.6, deposit: 15, randomTurn: 0, sensorAdd: 0, stepAdd: 0, thickTrail: 20, lookAhead: 0, stepNoise: 0, crowdLimit: 16 },
  },
  {
    id: 'soft-net',
    name: 'Soft net',
    world: 'shared',
    see: 'A light net of thin lines; beside another strain it fills the holes with stripes.',
    source: 'From the scene Two-strain weave, with a Crowd limit',
    agents: 1,
    tested: { 'closed-rim': 'rivals', dunes: 'rivals', 'two-strains': 'rivals' },
    values: { sensorAngle: 22.5, rotationAngle: 45, sensorOffset: 14, stepSize: 1, decay: 0.3, deposit: 9, randomTurn: 0, sensorAdd: 0, stepAdd: 0, thickTrail: 24, lookAhead: 0, stepNoise: 0, crowdLimit: 16 },
  },
  {
    id: 'cables',
    name: 'Cables',
    world: 'shared',
    see: 'Few thick cables that hang in very large loops.',
    source: 'From strain A of Cyclones by Michael Fogleman (MIT), with a Crowd limit',
    agents: 2,
    tested: { 'closed-rim': 'rivals', dunes: 'rivals', 'two-strains': 'rivals' },
    values: { sensorAngle: 50.5, rotationAngle: 55.5, sensorOffset: 43, stepSize: 2.85, decay: 0.7, deposit: 17.5, randomTurn: 0, sensorAdd: 0, stepAdd: 0, thickTrail: 20, lookAhead: 0, stepNoise: 0, crowdLimit: 16 },
  },
  {
    id: 'whirls',
    name: 'Whirls',
    world: 'shared',
    see: 'Round balls that spin; beside a net they sit in its holes.',
    source: 'From strain B of Cyclones by Michael Fogleman (MIT), with a Crowd limit',
    agents: 2,
    wholeGrid: true,
    tested: { 'closed-rim': 'neighbours', dunes: 'rivals', 'two-strains': 'rivals' },
    values: { sensorAngle: 99.5, rotationAngle: 17.5, sensorOffset: 17.5, stepSize: 2.15, decay: 0.72, deposit: 33.5, randomTurn: 0, sensorAdd: 0, stepAdd: 0, thickTrail: 37, lookAhead: 0, stepNoise: 0, crowdLimit: 16 },
  },
  {
    id: 'honeycomb',
    name: 'Honeycomb',
    world: 'shared',
    see: 'A fine honeycomb of small rings; beside a net it leaves small hooks and rings in the holes.',
    source: 'Made for this app (it flees its own trail, as the spots of Jones 2010, Fig. 16, do)',
    agents: 0.5,
    self: -1,
    tested: { 'closed-rim': 'lodger', dunes: 'lodger' },
    values: { sensorAngle: 45, rotationAngle: 45, sensorOffset: 30, stepSize: 1, decay: 0.2, deposit: 24, randomTurn: 0, sensorAdd: 0, stepAdd: 0, thickTrail: 96, lookAhead: 0, stepNoise: 0, crowdLimit: 16 },
  },
  {
    id: 'wild-scouts',
    name: 'Wild scouts',
    world: 'shared',
    see: 'Fine fast lines that run ahead and cross into a grid.',
    source: 'Made for this app',
    agents: 0.3,
    tested: { 'closed-rim': 'lodger', dunes: 'rivals' },
    values: { sensorAngle: 25, rotationAngle: 25, sensorOffset: 8, stepSize: 0.8, decay: 0.5, deposit: 37, randomTurn: 0.02, sensorAdd: 10, stepAdd: 4, thickTrail: 133, lookAhead: 3, stepNoise: 0.5, crowdLimit: 8 },
  },
  {
    id: 'living-net',
    name: 'Living net',
    world: 'one',
    see: 'A net of even veins that keeps rebuilding itself.',
    source: 'Jones 2010, Fig. 4',
    agents: 0.15,
    growth: true,
    tested: { network: 'lodger', 'rival-networks': 'lodger' },
    values: { sensorAngle: 22.5, rotationAngle: 45, sensorOffset: 9, stepSize: 1, decay: 0.1, deposit: 5, randomTurn: 0 },
  },
  {
    id: 'fine-net',
    name: 'Fine net',
    world: 'one',
    see: 'A dense net of small meshes.',
    source: 'Jones 2010, near Fig. 10 (Sensor distance 5)',
    agents: 0.15,
    growth: true,
    tested: { network: 'host', 'rival-networks': 'lodger' },
    values: { sensorAngle: 22.5, rotationAngle: 45, sensorOffset: 5, stepSize: 1, decay: 0.1, deposit: 5, randomTurn: 0 },
  },
  {
    id: 'wide-net',
    name: 'Wide net',
    world: 'one',
    see: 'A few large meshes with broad arms; the other strain sits in them as stars.',
    source: 'Jones 2010, near Fig. 10 (Sensor distance 20)',
    agents: 0.15,
    tested: { network: 'host' },
    values: { sensorAngle: 22.5, rotationAngle: 45, sensorOffset: 20, stepSize: 1, decay: 0.1, deposit: 4, randomTurn: 0 },
  },
  {
    id: 'film-with-holes',
    name: 'Film with holes',
    world: 'one',
    see: 'A porous film with large round holes.',
    source: 'Made for this app',
    agents: 0.3,
    tested: { network: 'host' },
    values: { sensorAngle: 45, rotationAngle: 45, sensorOffset: 15, stepSize: 1, decay: 0.1, deposit: 4.5, randomTurn: 0 },
  },
  {
    id: 'fast-scouts',
    name: 'Fast scouts',
    world: 'one',
    see: 'A thin rough net with ragged edges that never rests.',
    source: 'Made for this app',
    agents: 0.06,
    tested: { network: 'lodger' },
    values: { sensorAngle: 15, rotationAngle: 22.5, sensorOffset: 12, stepSize: 2, decay: 0.2, deposit: 8.5, randomTurn: 0.01 },
  },
  {
    id: 'labyrinth',
    name: 'Labyrinth',
    world: 'one',
    see: 'Broad walls that wind like a maze; in the meshes of another strain they become round pads.',
    source: 'Made for this app',
    agents: 0.2,
    growth: true,
    tested: { network: 'lodger', 'rival-networks': 'lodger' },
    values: { sensorAngle: 90, rotationAngle: 45, sensorOffset: 9, stepSize: 1, decay: 0.1, deposit: 5, randomTurn: 0 },
  },
  {
    id: 'islands',
    name: 'Islands',
    world: 'one',
    see: 'Separate round pads; beside a net one pad sits in each hole.',
    source: 'Made for this app',
    agents: 0.15,
    growth: true,
    tested: { network: 'lodger', 'rival-networks': 'lodger' },
    values: { sensorAngle: 135, rotationAngle: 67.5, sensorOffset: 9, stepSize: 1, decay: 0.1, deposit: 5.5, randomTurn: 0 },
  },
  {
    id: 'cogwheels',
    name: 'Cogwheels',
    world: 'one',
    see: 'Rings with rough teeth at even distances; beside a net they become broad bands.',
    source: 'Jones 2010, Fig. 16 (it flees its own trail)',
    agents: 0.2,
    self: -1,
    tested: { network: 'neighbours' },
    values: { sensorAngle: 45, rotationAngle: 45, sensorOffset: 40, stepSize: 1, decay: 0.1, deposit: 3.5, randomTurn: 0 },
  },
  {
    id: 'sponge',
    name: 'Sponge',
    world: 'one',
    see: 'A sheet full of small even holes; a net cuts it into round pieces.',
    source: 'Made for this app (Cogwheels made smaller)',
    agents: 0.15,
    self: -1,
    tested: { network: 'lodger' },
    values: { sensorAngle: 45, rotationAngle: 45, sensorOffset: 16, stepSize: 1, decay: 0.1, deposit: 4.5, randomTurn: 0 },
  },
  {
    id: 'stripes',
    name: 'Stripes',
    world: 'one',
    see: 'Parallel stripes; in the meshes of a net they curl into rings.',
    source: 'Jones 2010, Fig. 16 (it flees its own trail)',
    agents: 0.2,
    self: -1,
    tested: { network: 'lodger' },
    values: { sensorAngle: 112.5, rotationAngle: 67.5, sensorOffset: 13, stepSize: 1, decay: 0.1, deposit: 4, randomTurn: 0 },
  },
  {
    id: 'whirls-one',
    name: 'Turning pads',
    world: 'one',
    see: 'Round pads that turn, with ragged edges; beside a net one sits in each hole.',
    source: 'Made for this app (after strain B of Cyclones by Michael Fogleman, MIT)',
    agents: 0.12,
    tested: { network: 'lodger' },
    values: { sensorAngle: 100, rotationAngle: 17.5, sensorOffset: 17, stepSize: 1.4, decay: 0.15, deposit: 6, randomTurn: 0 },
  },
];

export const strainPreset = (id: string) => STRAIN_PRESETS.find((p) => p.id === id);

/** The world that runs, or undefined in the Jones model, which has one strain and no presets (ADR 0022). */
export const worldOf = (s: Pick<Settings, 'model' | 'collisions'>): World | undefined =>
  s.model === 'jones' ? undefined : sharesCells(s) ? 'shared' : 'one';

/** Whether the rule of growth sets the size of a colony: a preset then sets the behaviour only. */
export const grows = (s: Pick<Settings, 'model' | 'collisions' | 'growth'>) => s.growth && worldOf(s) === 'one';

/**
 * The presets for strain `i` of these settings, or for a new one without `i`: those of the world that runs. With growth
 * only those that were good in a scene with growth. A preset that needs a partner, or that is dull beside another one,
 * looks at the other strains. The preset that the strain holds is always there.
 *
 * None in the joined model (ADR 0138): there the growth sets the size of a colony, and no preset was tried with it.
 */
export function presetsFor(s: Settings, i?: number): StrainPreset[] {
  if (ruleSet(s) === 'joined') return [];
  const world = worldOf(s);
  const others = s.strains.flatMap((_, j) => (j === i ? [] : [presetOf(s, j)?.id]));
  const held = i === undefined ? undefined : presetOf(s, i);
  return STRAIN_PRESETS.filter(
    (p) =>
      p === held ||
      (p.world === world &&
        !(p.partner && !others.length) &&
        !p.notBeside?.some((id) => others.includes(id)) &&
        (!grows(s) || p.growth)),
  );
}

/** Start layouts that put the agents of a strain into one spot. */
export const SPOTS: readonly Settings['layout'][] = ['center', 'colonies'];

/** Whether the look of the preset, `alone` or beside others, comes only from a start on the whole grid. */
const fromWholeGrid = (p: StrainPreset, alone: boolean) => p.world === 'one' || (alone && p.wholeGrid === true);

/**
 * Whether the preset needs another start than these settings have: Mixed. With one agent per cell every preset does. A
 * spot holds few of the agents there, and they block each other: a still disc. With growth a colony grows from its spot.
 */
export const needsMixed = (p: StrainPreset, s: Settings, alone: boolean) =>
  !grows(s) && SPOTS.includes(s.layout) && fromWholeGrid(p, alone);

/** Whether a strain of these settings holds a preset whose look comes from a start on the whole grid. */
export const holdsWholeGrid = (s: Settings) =>
  s.strains.some((_, i) => {
    const p = presetOf(s, i);
    return p !== undefined && (p.world === 'one' || p.wholeGrid === true);
  });

/**
 * Whether strain `i` is set for shared cells while each agent has a cell of its own. Its rules for shared cells rest
 * then, and it makes only small grains, also beside a preset: every preset beside such a strain looked like dust.
 */
export const rulesRest = (s: Settings, i: number) => {
  const [st, plain] = [s.strains[i], defaultStrain(0)];
  return st !== undefined && worldOf(s) === 'one' && SHARED_CELL_KEYS.some((k) => st[k] !== plain[k]);
};

/**
 * The trail of a cell that an agent enters at every step, for a Deposit of 1 (engine/flow.ts heldTrail()), with the
 * factor that makes both orders equal at Jones' decay of 0.1.
 */
const held = (decay: number, order: StepOrder) => (order === 'move-first' ? 1 : (1 - decay) / 0.9) / decay;

/** The stored Deposit in the step order that runs: the same trail level needs another Deposit in the other order. */
const storedDeposit = (p: StrainPreset, order: StepOrder) =>
  (p.values.deposit * held(p.values.decay, STORED[p.world])) / held(p.values.decay, order);

/** Thick trail for a Deposit: it follows the trail, so it takes the factor that acts after Deposit has snapped. */
const thickFor = (p: StrainPreset, deposit: number, order: StepOrder) =>
  snap(((p.values.thickTrail ?? 0) * deposit) / storedDeposit(p, order), strainSpec.thickTrail);

/**
 * The preset at a trail level and in a step order. An agent only compares its sensors, so Deposit, Thick trail and the
 * weights on food and light can move together without a change of the look.
 */
export function fitted(p: StrainPreset, level: number, order: StepOrder): Behaviour & Pick<Strain, 'food' | 'light'> {
  const plain = defaultStrain(0);
  const shared = Object.fromEntries(SHARED_CELL_KEYS.map((k) => [k, plain[k]])) as Record<
    (typeof SHARED_CELL_KEYS)[number],
    number
  >;
  const { step, max } = strainSpec.deposit;
  const stored = storedDeposit(p, order);
  // A preset with a high Decay that senses first cannot reach each level: Deposit ends at 50. All stop there together.
  level = Math.min(level, (LEVEL * max) / stored);
  const deposit = Math.max(step, snap((stored * level) / LEVEL, strainSpec.deposit));
  const weight = Math.max(strainSpec.food.step, snap(level / LEVEL, strainSpec.food));
  return {
    ...shared,
    ...p.values,
    deposit,
    ...(p.world === 'shared' ? { thickTrail: thickFor(p, deposit, order) } : {}),
    food: weight,
    light: weight,
  };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/**
 * The preset that strain `i` holds, found by its numbers: so a scene, a link and a strain moved back by hand show it
 * too. The level of the trail, the amount, the color and the weights on food, light and other strains are free.
 */
export function presetOf(s: Settings, i: number): StrainPreset | undefined {
  const st = s.strains[i];
  const world = worldOf(s);
  if (!st || !world) return undefined;
  return STRAIN_PRESETS.find((p) => {
    if (p.world !== world || !near(st.attraction[i] ?? 0, p.self ?? 1)) return false;
    const free: StrainKey[] = ['deposit', 'thickTrail'];
    const same = (Object.keys(p.values) as (keyof Behaviour)[]).every(
      (k) => free.includes(k) || near(st[k], p.values[k] ?? 0),
    );
    // Thick trail acts only on the two extras.
    const thick = st.sensorAdd > 0 || st.stepAdd > 0;
    return same && (world === 'one' || !thick || near(st.thickTrail, thickFor(p, st.deposit, s.stepOrder)));
  });
}

/**
 * The trail level that a new strain takes: that of strain `i`. From its preset if it holds one, as those levels were
 * measured, else by the formula. In shared cells without a Crowd limit a trail grows with every agent, and the formula
 * says nothing: 1 for the scene Dunes, where 75 to 180 was measured. There, and without a strain, it is LEVEL.
 */
export function levelOf(s: Settings, i: number): number {
  const st = s.strains[i];
  if (!st) return LEVEL;
  const p = presetOf(s, i);
  if (p) return (LEVEL * st.deposit) / storedDeposit(p, s.stepOrder);
  if (worldOf(s) === 'shared' && st.crowdLimit < 1) return LEVEL;
  return st.deposit * held(st.decay, s.stepOrder);
}

/** The most agents of all strains together that a preset may lead to: what WebGL2 can hold, on both backends. */
export const MOST_AGENTS = 2 ** 22;
/** The most agents per cell of all strains with one agent per cell: above it they block each other. A guess. */
export const MOST_ONE = 0.35;

/** Agents per cell of each strain. */
export function agentsOf(s: Pick<Settings, 'density' | 'strains'>): number[] {
  const shares = s.strains.reduce((a, st) => a + st.share, 0);
  return s.strains.map((st) => (s.density * st.share) / shares);
}

/**
 * Agents per cell and the Population shares for strains that want so many agents per cell each. Above `most` all
 * shrink by one factor: `kept` is the part that stays.
 */
export function population(wants: readonly number[], most: number) {
  const sum = wants.reduce((a, b) => a + b, 0);
  const largest = Math.max(...wants);
  // Down to 3 digits, the step of the slider, so that the agents stay below the limit.
  const digits = 10 ** (2 - Math.floor(Math.log10(most)));
  const density = snap(sum > most ? Math.floor(most * digits) / digits : sum, globalSpec.density);
  return {
    density,
    shares: wants.map((n) => snap(n / largest, strainSpec.share)),
    kept: sum > most ? density / sum : 1,
  };
}

/**
 * Agents per cell of each strain, and which of them a strain brought itself (from its preset). All other strains share
 * one pool of agents: those of the scene, and the copies.
 */
export interface Amounts {
  agents: number[];
  own: boolean[];
}

/** The pool of the strains without agents of their own, scaled to `pool` agents per cell. */
export function sharePool({ agents, own }: Amounts, pool: number): Amounts {
  const now = agents.reduce((sum, n, i) => (own[i] ? sum : sum + n), 0);
  return { agents: agents.map((n, i) => (own[i] || now <= 0 ? n : (n * pool) / now)), own };
}
const poolOf = ({ agents, own }: Amounts) => agents.reduce((sum, n, i) => (own[i] ? sum : sum + n), 0);

/** After a copy of strain A at the end: it shares the agents of A, so A stands in the pool from then on. */
export function copied({ agents, own }: Amounts): Amounts {
  const pool = { agents, own: own.map((o, i) => o && i > 0) };
  return sharePool({ agents: [...agents, agents[0] ?? 0], own: [...pool.own, false] }, poolOf(pool));
}

/** After the removal of strain `i`: its own agents go with it, and those of the pool go to the rest of the pool. */
export function removed(a: Amounts, i: number): Amounts {
  const rest = { agents: a.agents.toSpliced(i, 1), own: a.own.toSpliced(i, 1) };
  return sharePool(rest, poolOf(a));
}

/** After strain `i` got `agents` of its own. A copy gives those that it had back to the pool. */
export function brought(a: Amounts, i: number, agents: number, copy: boolean): Amounts {
  const own = a.own.with(i, true);
  const rest = { agents: a.agents.with(i, agents), own };
  return copy && !a.own[i] ? sharePool(rest, poolOf(a)) : rest;
}

/** The relation of the best tested pair in the scene, else UNTESTED. `scene`: '' when strain A is not the scene's. */
export const relationFor = (p: StrainPreset, scene: string): RelationId => p.tested[scene] ?? UNTESTED;

/** Whether strain `i` and every strain before it weigh each other as the relation says. */
export function holdsRelation(strains: readonly Strain[], i: number, relation: RelationId): boolean {
  const { old, own } = RELATIONS[relation];
  return strains.slice(0, i).every((st, k) => st.attraction[i] === old && strains[i]?.attraction[k] === own);
}

/** The strains with the relation between strain `i` and every strain before it. All other weights stay. */
export function withRelation(strains: readonly Strain[], i: number, relation: RelationId): Strain[] {
  const { old, own } = RELATIONS[relation];
  return strains.map((st, r) =>
    r > i
      ? st
      : { ...st, attraction: st.attraction.map((v, c) => (r < i && c === i ? old : r === i && c < i ? own : v)) },
  );
}

/**
 * Puts the behaviour of the preset into strain `i`. Color, share and the weights to and from others stay. The trail
 * takes the level of the first other strain: the presets of one scene hold one level, so a weight means the same for
 * all.
 */
export function takePreset(s: Settings, i: number, p: StrainPreset, level = levelOf(s, i === 0 ? 1 : 0)): Strain[] {
  return s.strains.map((st, j) =>
    j === i
      ? {
          ...st,
          ...fitted(p, level, s.stepOrder),
          attraction: st.attraction.map((v, k) => (k === i ? (p.self ?? 1) : v)),
        }
      : st,
  );
}

/** The strains with a new last one that holds the preset, in `color` and with the relation to every other strain. */
export function withPreset(s: Settings, p: StrainPreset, relation: RelationId, color: string): Strain[] {
  const n = s.strains.length;
  const plain = defaultStrain(n);
  const attraction = plain.attraction.with(n, p.self ?? 1);
  const strain = { ...plain, ...fitted(p, levelOf(s, 0), s.stepOrder), color, attraction };
  return withRelation([...s.strains, strain], n, relation);
}

/** The buttons below the attraction matrix. `weight` is never asked for the own trail of a strain: it stays. */
export const MATRIX_RELATIONS: readonly {
  name: string;
  see: string;
  /** How strain `row` weighs the trail of strain `col`, of `n` strains. */
  weight: (row: number, col: number, n: number) => number;
}[] = [
  { name: 'Rivals', see: 'All strains flee each other.', weight: () => RELATIONS.rivals.own },
  {
    name: 'Neighbours',
    see: 'All strains keep a little away from each other.',
    weight: () => RELATIONS.neighbours.own,
  },
  {
    name: 'Lodger',
    see: 'Each strain lives in the holes of the strains before it, and they do not notice it.',
    weight: (row, col) => (row > col ? RELATIONS.lodger.own : RELATIONS.lodger.old),
  },
  { name: 'Ignore', see: 'No strain notices another.', weight: () => 0 },
  { name: 'Merge', see: 'Each strain follows the others like its own kind.', weight: () => 1 },
  {
    name: 'Chase',
    see: 'Each strain follows the next one and flees the others. Of two strains, A hunts B.',
    weight: (row, col, n) => (n === 2 ? (row === 0 ? 1.2 : -1.5) : col === (row + 1) % n ? 1 : -1),
  },
];

/** The rows of the matrix after a button. The own weights stay, and so do those for strains that do not exist. */
export function relate(rows: readonly (readonly number[])[], weight: (r: number, c: number, n: number) => number) {
  const n = rows.length;
  return rows.map((row, r) => row.map((v, c) => (c === r || c >= n ? v : snap(weight(r, c, n), attractionSpec))));
}
