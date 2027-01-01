// The settings of a scene for a model that it has no settings for (ADR 0144). The scene gives the experiment: the arena, the
// start, the strains with their colours, shares and weights on each other. The model gives the body: the agents, their number,
// the growth, the flow and the scale of the grid.
import { forager, jones2010 } from './bodies';
import {
  constrain,
  defaultSettings,
  JOINED_LOOK,
  longSide,
  reachOn,
  RESOLUTIONS,
  ruleSet,
  sharesCells,
  toJoined,
  toJones,
  type Lattice,
  type Layout,
  type RuleSet,
  type Settings,
} from './params';

/** The grids of Slime mold: the shortest long side, as in the scenes that the runs measured, and the longest by strains. */
const JOINED_SIDES = { min: 768, max: [1024, 880, 768, 704] } as const;
/** How much finer the grid of Slime mold is than one with one agent per cell: twice along each side (ADR 0133). */
const FINER = 2;
/** The longest side for Jones' own agent: more cells show more meshes of the same size, not a better picture. */
const JONES_SIDE = 512;

/**
 * The grid with `to` cells on the long side, in the same shape. A grid shaped like the screen takes the next size of the panel:
 * the app and its links know no other.
 */
function withSide(s: Settings, to: number): Pick<Settings, 'lattice' | 'resolution'> {
  if (!s.lattice) return { lattice: null, resolution: RESOLUTIONS.find((r) => r >= to) ?? to };
  const side = longSide(s);
  const cells = (n: number) => Math.max(8, Math.round((n * to) / side / 8) * 8);
  const lattice: Lattice = [cells(s.lattice[0]), cells(s.lattice[1])];
  return { lattice, resolution: s.resolution };
}

/** What a scene gives, whatever model runs it. */
const experiment = ({ boundary, layout, lightShuts, seed }: Settings) => ({ boundary, layout, lightShuts, seed });

/** The strains of `s` with the behaviour of the body: their colours, shares and weights stay. */
const inBody = (s: Settings, body: Settings): Settings['strains'] =>
  s.strains.flatMap((st) => {
    const agent = body.strains[0];
    return agent ? [{ ...agent, color: st.color, share: st.share, attraction: [...st.attraction] }] : [];
  });

/** Slime mold: its rules, agents and look, on a finer grid. */
function onJoined(s: Settings): Settings {
  const { min, max } = JOINED_SIDES;
  const most = max[Math.min(s.strains.length, max.length) - 1] ?? min;
  // A grid shaped like the screen has the sizes of the panel, and 768 is the one that fits every number of strains.
  return onGrid(s, withSide(s, s.lattice ? Math.min(most, Math.max(min, FINER * longSide(s))) : min));
}

/** Nothing else of the scene: the runs that measured the model took all its values from Living dish (research/one-model). */
const onGrid = (s: Settings, grid: Pick<Settings, 'lattice' | 'resolution'>) =>
  toJoined({ ...defaultSettings(), ...JOINED_LOOK, ...grid, ...experiment(s), strains: s.strains });

/** How much longer the Supply reach is than the longest way: with less the far end of the colony starved (ADR 0147). */
const SPARE = 1.35;

/**
 * The settings of a scene that moved to Slime mold (ADR 0147), from those of before and the grid of its experiment. It
 * keeps its speed. `way`: the longest way of its plan, in long sides of the grid.
 */
export function slimeMold(s: Settings, lattice: Lattice, way = 0): Settings {
  const out = onGrid(s, { lattice: [...lattice], resolution: JOINED_SIDES.min });
  const needed = reachOn(SPARE * way * longSide(out), 1, 1);
  return { ...out, speed: s.speed, supplyReach: Math.max(out.supplyReach, needed) };
}

/** Extended for settings of Slime mold: the colony with one agent per cell, growth and flow (ADR 0032). */
function asForager(s: Settings, hasFood: boolean): Settings {
  const grid = withSide(s, Math.max(256, longSide(s) / FINER));
  const body = forager({ ...grid, ...experiment(s), ...(hasFood && { layout: 'food' }) });
  return { ...body, strains: inBody(s, body) };
}

/** The starts on small places. They hold only a few agents when each needs a cell of its own. */
const SMALL_STARTS: readonly Layout[] = ['center', 'colonies', 'ring'];

/**
 * Jones for agents that share cells: a colony where there is food, else the agent of his networks. His networks do not grow, so
 * on a small start most of the agents would die at step 0. They start all over the arena, as his do.
 */
function onJones(s: Settings, hasFood: boolean): Settings {
  if (!sharesCells(s)) return toJones(s);
  if (hasFood) return toJones(asForager(s, true));
  const start = SMALL_STARTS.includes(s.layout) && { layout: 'mixed' as const };
  const body = jones2010({}, { ...withSide(s, Math.min(JONES_SIDE, longSide(s))), ...experiment(s), ...start });
  return toJones({ ...body, strains: inBody(s, body) });
}

/**
 * Settings that run well on the model `to`, made from those of another model. `hasFood`: the scene or the drawing has food,
 * so a colony can start on it. Settings that are on the model already come back as they are.
 */
export function derive(s: Settings, to: RuleSet, hasFood: boolean): Settings {
  const from = ruleSet(s);
  if (from === to) return s;
  if (to === 'joined') return onJoined(s);
  if (to === 'jones') return constrain(onJones(s, hasFood));
  // Extended runs the values of Jones as Jones does. constrain() sets a larger mean window back to 3 (ADR 0046).
  return constrain(from === 'joined' ? asForager(s, hasFood) : { ...s, model: 'extended' });
}
