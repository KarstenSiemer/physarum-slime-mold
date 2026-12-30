// The slime gate OR and AND (ADR 0121): its layout, its inputs as start spots, how its outputs are read, and the verdict
// of a run. Pure data and functions: ui/gate.svelte.ts reads the simulation, ui/GateCard.svelte shows the result.
// research/circuits holds the search for the layout and the counts; gate.json there holds the same numbers.
import type { Disc } from '../engine/agents-on';
import { fromFrame } from '../engine/environment';
import type { Boundary } from './params';
import type { EnvShape } from './presets';

type Point = readonly [number, number];
/** The inputs x and y, or the outputs OR and AND, as two digits: '10' is x on and y off. */
export type Bits = '00' | '01' | '10' | '11';

/** The rows of the truth table in the order of the card. */
export const ROWS: readonly Bits[] = ['00', '01', '10', '11'];

/**
 * The layout in cells; the y axis points down. A cross: a lane of 40 cells from the start of x on the left to the start
 * of y on the right, and a shaft across it with the food OR 60 cells below the lane's middle and the food AND 108 cells
 * above it. The walls are strokes around the open ground: [x0, y0, x1, y1].
 */
export const GATE = {
  lattice: [576, 224],
  starts: { x: [28, 136], y: [548, 136] },
  foods: { OR: [378, 196], AND: [378, 28] },
  foodRadius: 9,
  wallRadius: 2.75,
  walls: [
    [6, 116, 6, 156],
    [358, 6, 358, 116],
    [358, 156, 358, 218],
    [398, 6, 398, 116],
    [398, 156, 398, 218],
    [570, 116, 570, 156],
    [358, 6, 398, 6],
    [6, 116, 358, 116],
    [398, 116, 570, 116],
    [6, 156, 358, 156],
    [398, 156, 570, 156],
    [358, 218, 398, 218],
  ],
} as const;

/** What the outputs OR and AND should be for each row of the inputs. */
export const WANTED: Readonly<Record<Bits, Bits>> = { '00': '00', '01': '10', '10': '10', '11': '11' };

/** From this step on a run is judged. Up to about step 5,000 row 11 often shows OR alone, which is wrong. */
export const READY = 8000;
/** An output is on with at least so many living agents, of both strains together, on its food. */
export const ON_FOOD = 10;

/**
 * The counts of the study at step READY (research/circuits/README.md): runs that were right, of the runs with each of
 * the rows 01, 10 and 11. `slow`: how many of 60 runs of row 11 were right at an earlier step. `late`: how many of the
 * runs with one input were wrong at step 16,000.
 */
export const MEASURED = {
  webgpu: 160,
  webgl2: 35,
  slow: { 2000: 0, 4000: 46, 6000: 58, 8000: 60 },
  of: 60,
  late: { webgpu: { wrong: 1, of: 200 }, webgl2: { wrong: 1, of: 40 } },
} as const;

/** A length in the frame of a box (EnvShape), with the 6 decimals of the study. */
const round = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
/** Cells of the gate to the frame of its box: 1.6 units along the long side, 1 along the short one. */
const at = ([x, y]: Point): [number, number] => {
  const [w, h] = GATE.lattice;
  return [round(((x - w / 2) / w) * 1.6), round((y - h / 2) / h)];
};
const size = (cells: number) => round(cells / GATE.lattice[1]);

/** The start spot of an input that is off, outside every lattice: its strain then starts without agents. */
const OFF: Point = [9, 9];
const start = (spot: Point): EnvShape => ({ kind: 'start', at: [spot[0], spot[1]], r: 0 });

/**
 * The start spots of the scene. Strain A (x) starts at the first spot of the edit list, strain B (y) at the second, and a
 * strain C or D that the user adds at the third or fourth (Engine.seedAtFood()). So the spots that the list keeps say
 * which inputs are on, and a link holds one bit for each shape of its scene: the inputs need no format of their own. The
 * list of the scene as it loads keeps every spot: x on, y on. The order gives no added strain the spot of x or y in any
 * row.
 */
const SPOTS: readonly EnvShape[] = [
  start(at(GATE.starts.x)),
  start(at(GATE.starts.y)),
  start(OFF),
  start(OFF),
  start(at(GATE.starts.y)),
];
/** The spots that the list keeps for each row: the first two of them are the spots of x and y. */
const KEPT: Readonly<Record<Bits, readonly boolean[]>> = {
  '11': [true, true, true, true, true],
  '10': [true, false, true, true, false],
  '01': [false, false, true, false, true],
  '00': [false, false, true, true, false],
};

/** The shapes of the scene: the start spots, the foods OR and AND, and the walls. */
export const gateShapes = (): EnvShape[] => [
  ...SPOTS.map((e): EnvShape => ({ ...e, at: [...e.at] })),
  ...Object.values(GATE.foods).map((spot): EnvShape => ({ kind: 'food', at: at(spot), r: size(GATE.foodRadius) })),
  ...GATE.walls.map(([a, b, c, d]): EnvShape => ({
    kind: 'wall',
    at: at([a, b]),
    to: at([c, d]),
    r: size(GATE.wallRadius),
  })),
];

/** Which shapes the list keeps for these inputs, when it keeps the shapes `kept` now (Drawing.shapes in link.ts). */
export const withInputs = (kept: readonly boolean[], inputs: Bits): boolean[] => [
  ...KEPT[inputs],
  ...kept.slice(SPOTS.length),
];

/** The inputs that the kept shapes give, as the engine reads them. An input without a spot is off (after a Clear). */
export function inputsOf(kept: readonly boolean[]): Bits {
  const [x, y] = SPOTS.filter((_, i) => kept[i]);
  const on = (e: EnvShape | undefined) => (e && e.at[0] !== OFF[0] ? '1' : '0');
  return `${on(x)}${on(y)}`;
}

/** Whether the scene keeps every shape but the spots of the inputs: another row is no change of the scene. */
export const onlyInputs = (kept: readonly boolean[]): boolean =>
  ROWS.some((row) => [...KEPT[row], ...kept.slice(SPOTS.length).map(() => true)].every((k, i) => k === kept[i]));

/** Whether the foods OR and AND are both in the list. An eraser that takes only a part of a food leaves it there. */
export const foodsLeft = (kept: readonly boolean[]): boolean =>
  kept[SPOTS.length] === true && kept[SPOTS.length + 1] === true;

/** The discs of the foods OR and AND on a grid of `grid` cells (Sim.agentsOn()). `arena`: the box of the scene. */
export function foodDiscs(grid: Point, arena: Boundary): Disc[] {
  const cells: [number, number] = [grid[0], grid[1]];
  return Object.values(GATE.foods).map((spot) => {
    const [x, y] = fromFrame(at(spot), cells, arena);
    return { x, y, r: size(GATE.foodRadius) * Math.min(...cells) };
  });
}

/** The outputs OR and AND from the living agents on their foods. */
export function outputsOf([or = 0, and = 0]: readonly number[]): Bits {
  return `${or >= ON_FOOD ? '1' : '0'}${and >= ON_FOOD ? '1' : '0'}`;
}

/** What a reading at `step` says of a run: nothing before step READY, then whether the outputs are those of the row. */
export function verdictOf(inputs: Bits, step: number, onFood: readonly number[]): 'growing' | 'right' | 'wrong' {
  if (step < READY) return 'growing';
  return outputsOf(onFood) === WANTED[inputs] ? 'right' : 'wrong';
}

/**
 * The texts in the picture, each on closed ground close to the wall beside its place: the names with their values, and
 * the state of the run below the lane of x. `at`: in the frame of the box. `shift`: the part of its own width and height
 * by which a text moves from there, so that it grows away from the wall at every zoom.
 */
export const LABELS: readonly { name: 'x' | 'y' | 'OR' | 'AND' | 'state'; at: Point; shift: Point }[] = [
  { name: 'x', at: at([6, 110]), shift: [0, -1] },
  { name: 'y', at: at([570, 110]), shift: [-1, -1] },
  { name: 'OR', at: at([404, 196]), shift: [0, -0.5] },
  { name: 'AND', at: at([404, 28]), shift: [0, -0.5] },
  { name: 'state', at: at([6, 162]), shift: [0, 0] },
];

/** The lamps on the foods of the outputs (ADR 0122), each in the middle of its food. */
export const LAMPS: readonly { name: 'OR' | 'AND'; at: Point; shift: Point }[] = [
  { name: 'OR', at: at(GATE.foods.OR), shift: [-0.5, -0.5] },
  { name: 'AND', at: at(GATE.foods.AND), shift: [-0.5, -0.5] },
];
