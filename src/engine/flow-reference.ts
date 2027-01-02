// CPU mirror of the flow passes (shaders/flow.wgsl, gl/glsl/flow.frag), for tests only: flow.gpu.test.ts checks both
// backends against it. It reads the uniform block as the shaders do (flow.ts packFlow()): the block names the strain
// whose flow this is (ADR 0031), and the fields are those of that strain. The cells of the sites are those of the
// list that the simulation holds (sites.ts FlowSites). With the rules of stage 4 the update and the pressure take the
// sinks (ADR 0070; `//#if TERRITORY` in the shaders): sinks.gpu.test.ts checks both backends against that. So do the
// sensors, by what the sinks take (ADR 0075): flow-sinks.gpu.test.ts. With the flow over 8 neighbours (ADR 0086;
// `//#if EIGHT` in the shaders), which the block names, the update and the pressure take the diagonal edges too. With the
// joined rules (ADR 0143; `//#if JOINED`) flowCarry() takes the place of flowPressure(), and the update reads its flux.
import type { Boundary } from '../model/params';
import { dishRadius } from './brush';
import {
  FLOW_CONSTANT_SLOTS,
  FLOW_EIGHT,
  FLOW_ITERATIONS,
  FLOW_SITES,
  FLOW_TAKE_SLOT,
  flowRoles,
  settledLanes,
} from './flow';
import { roundFlux } from './flux';
import { bodyOf, JOINED } from './joined';
import { RATE_ONE, SINK_STATE_LANES, SUM_ONE } from './sinks';
import { sumOf } from './sinks-reference';
import { SUPPLY, smellOf, supplyIn, supplyOf } from './supply';

/** The grid as the passes see it: 4 bytes per cell as Sim.readEnv() returns them (wall, food, light, unused). */
export interface FlowGrid {
  width: number;
  height: number;
  boundary: Boundary;
  env: Uint8Array;
}

/** The state of the flow: per cell 4 values each, as Sim.readFlow() and Sim.readPressure() return them. */
export interface FlowFields {
  /** Flow memory, tube body, conductivity, roles. */
  memory: Float32Array;
  pressure: Float32Array;
  /** The pressure one iteration before: the momentum of the iteration. */
  before: Float32Array;
  /**
   * With the joined rules (ADR 0143) the flux of each edge as it is stored, 16 values per cell: its 4 own edges (east,
   * south, south-east, south-west), 4 lanes each, above 0 where the flux leaves the cell (Sim.readFlux()).
   */
  flux?: Float32Array;
  /** With them also the smell of new food and its signal, 2 values per cell (ADR 0143, Sim.readSmell()). */
  smell?: Float32Array;
  /**
   * Per site (FLOW_SITES of them) the port of this step and the port of the step before, as cell indices, −1 for
   * none: `ports` of flow.wgsl for the strain of the block.
   */
  ports: Int32Array;
}

/**
 * What the flow of a strain reads of its sinks in a step while the rules of stage 4 run (ADR 0070): whether its front
 * took flux in the step before (the state before the step, Sim.readSinkState()), and the sink rates and the state of
 * the step (Sim.readSinks() and Sim.readSinkState() after it), SINK_STATE_LANES values of the strain.
 */
export interface FlowSinks {
  took: boolean;
  rates: Float32Array;
  state: ArrayLike<number>;
}

/** The start of a simulation: fresh ground, no pressure, no port. */
export function flowStart(grid: FlowGrid, fresh: number): FlowFields {
  const n = grid.width * grid.height;
  const memory = new Float32Array(n * 4);
  for (let c = 0; c < n; c++) memory[c * 4] = fresh;
  return {
    memory,
    pressure: new Float32Array(n * 4),
    before: new Float32Array(n * 4),
    flux: new Float32Array(n * 16),
    smell: new Float32Array(n * 2),
    ports: new Int32Array(FLOW_SITES * 2).fill(-1),
  };
}

/** The index of the cell at (x, y) if it is open (inside the arena, no wall), wrapped on the periodic grid; else −1. */
export function openCell(grid: FlowGrid, x: number, y: number): number {
  const { width: w, height: h, boundary, env } = grid;
  if (boundary === 'wrap') [x, y] = [((x % w) + w) % w, ((y % h) + h) % h];
  else if (x < 0 || y < 0 || x >= w || y >= h) return -1;
  if (boundary === 'dish' && Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) > dishRadius(w, h)) return -1;
  const c = y * w + x;
  return (env[c * 4] ?? 0) >= 128 ? -1 : c;
}

const edge = (a: number, b: number) => (a <= 0 || b <= 0 ? 0 : (2 * a * b) / (a + b));

/** The four neighbours of a cell: east, west, south, north (−1 for none). */
const neighbours = (grid: FlowGrid, x: number, y: number) => [
  openCell(grid, x + 1, y),
  openCell(grid, x - 1, y),
  openCell(grid, x, y + 1),
  openCell(grid, x, y - 1),
];

/**
 * The four diagonal neighbours of a cell over 8 neighbours (ADR 0086): south-east, north-west, south-west, north-east,
 * from its four neighbours `nbs` (neighbours()). A diagonal neighbour is one only if both cells beside the edge are
 * open, so no edge passes the corner of a wall (diagonalXY() in flow.wgsl); −1 for none.
 */
const diagonals = (grid: FlowGrid, x: number, y: number, nbs: readonly number[]) => {
  const [e = -1, w = -1, s = -1, n = -1] = nbs;
  return [
    e >= 0 && s >= 0 ? openCell(grid, x + 1, y + 1) : -1,
    w >= 0 && n >= 0 ? openCell(grid, x - 1, y - 1) : -1,
    w >= 0 && s >= 0 ? openCell(grid, x - 1, y + 1) : -1,
    e >= 0 && n >= 0 ? openCell(grid, x + 1, y - 1) : -1,
  ];
};

/** Whether the uniform block `u` names the flow over 8 neighbours (ADR 0086): the last lane of its slot g. */
export const eightOf = (u: Float32Array) => (u[27] ?? 0) !== 0;

/** The weights of the edges over 8 neighbours as the passes hold them, float32 (AXIS and DIAG in flow.wgsl). */
const [AXIS, DIAG] = [Math.fround(FLOW_EIGHT.axis), Math.fround(FLOW_EIGHT.diag)];

/**
 * The flux through each open cell per lane, from a pressure and the conductivities of a memory (4 values per cell): half
 * the sum of the sizes of the fluxes over its edges. `eight`: over 8 neighbours (ADR 0086), the 4 axis edges with the
 * weight AXIS and the 4 diagonal edges with DIAG, as `update` of flow.wgsl sums them.
 */
export function flowFlux(grid: FlowGrid, memory: Float32Array, pressure: Float32Array, eight = false): Float32Array {
  const { width: w, height: h } = grid;
  const flux = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = openCell(grid, x, y);
      if (c < 0) continue;
      const nbs = neighbours(grid, x, y);
      if (eight) {
        // The sizes of the fluxes over the edges of each kind, per lane, then the weights.
        const sizes = (cells: readonly number[], k: number) =>
          cells.reduce((sum, nb) => {
            if (nb < 0) return sum;
            const g = edge(memory[c * 4 + 2] ?? 0, memory[nb * 4 + 2] ?? 0);
            return g > 0 ? sum + Math.abs(g * ((pressure[c * 4 + k] ?? 0) - (pressure[nb * 4 + k] ?? 0))) : sum;
          }, 0);
        const across = diagonals(grid, x, y, nbs);
        for (let k = 0; k < 4; k++) flux[c * 4 + k] = 0.5 * (AXIS * sizes(nbs, k) + DIAG * sizes(across, k));
        continue;
      }
      for (const nb of nbs) {
        if (nb < 0) continue;
        const g = edge(memory[c * 4 + 2] ?? 0, memory[nb * 4 + 2] ?? 0);
        for (let k = 0; k < 4; k++)
          flux[c * 4 + k] =
            (flux[c * 4 + k] ?? 0) + 0.5 * Math.abs(g * ((pressure[c * 4 + k] ?? 0) - (pressure[nb * 4 + k] ?? 0)));
      }
    }
  return flux;
}

/** The port of this step of every site of the uniform block `u`, from the ports of a step (FlowFields.ports). */
const portsOf = (u: Float32Array, ports: Int32Array) =>
  Array.from({ length: u[15] ?? 0 }, (_, i) => ports[i * 2] ?? -1);

/**
 * `sites`: the ports of a step, from the memory before it and the ports of the step before. The port of a site is the
 * first cell of its list in `cells` that is open (no wall) and holds food and a tube of the strain (flow.wgsl
 * `sites`); its port of the step before moves to the second place.
 */
export function flowPorts(grid: FlowGrid, u: Float32Array, cells: Uint32Array, fields: FlowFields): Int32Array {
  const bodyLow = u[10] ?? 0;
  const out = new Int32Array(FLOW_SITES * 2);
  for (let i = 0; i < FLOW_SITES; i++) {
    out[i * 2] = firstOf(grid, u, cells, i, (c) => (fields.memory[c * 4 + 1] ?? 0) >= bodyLow);
    out[i * 2 + 1] = fields.ports[i * 2] ?? -1;
  }
  return out;
}

/** The first cell in the list of site i that is open and holds food and for which `asks` is true, or −1. */
function firstOf(grid: FlowGrid, u: Float32Array, cells: Uint32Array, i: number, asks: (c: number) => boolean): number {
  if (i >= (u[15] ?? 0)) return -1;
  const at = FLOW_CONSTANT_SLOTS * 4 + i * 4;
  const from = u[at + 2] ?? 0;
  const list = cells.subarray(from, from + (u[at + 3] ?? 0));
  return list.find((c) => (grid.env[c * 4] ?? 0) < 128 && (grid.env[c * 4 + 1] ?? 0) > 0 && asks(c)) ?? -1;
}

/**
 * `update`: the memory after a step, from the memory and the pressure before it, the trail after it and the ports of
 * the step (flowPorts()). `step` and `seed` are those of the simulation's parameters: the roles of the sites depend
 * on them (flowRoles()). `took`: with the rules of stage 4, whether the front of the strain took flux in the step
 * before (FlowSinks); a tube then adapts also without two sites with a role (ADR 0070). `loss`: with a supply from the
 * foods what a hop over thick trail costs (supply.ts supplyLoss(), ADR 0132); 0 without it. `shut`:
 * a lit cell passes no supply on (Light shuts the way). `joined`: with the joined rules (ADR 0133) a tube takes back the
 * memory of fresh ground while no flux runs between foods, the flux is the one that the solver keeps, and only a food whose
 * tube still conducts after the step has a role (ADR 0143). `smell`: with them the smell of new food after this step (smells()).
 */
export function flowUpdate(
  grid: FlowGrid,
  u: Float32Array,
  fields: FlowFields,
  trail: Float32Array,
  step: number,
  seed: number,
  ports: Int32Array,
  took = false,
  loss = 0,
  shut = false,
  joined = false,
  smell?: Float32Array,
): Float32Array {
  const { width: w, height: h, env } = grid;
  const [gamma, rate, recover] = [u[1] ?? 0, u[2] ?? 0, u[3] ?? 0];
  const [base, foodG] = [u[4] ?? 0, u[5] ?? 0];
  const [bodyRate, bodyLow, fresh] = [u[9] ?? 0, u[10] ?? 0, u[11] ?? 0];
  const [floor, trailLow, trailScale] = [u[12] ?? 0, u[13] ?? 0, u[14] ?? 0];
  /** The square of the flow memory below which a cell is starved (FLOW.half). */
  const half2 = u[17] ?? 0;
  const strain = Math.trunc(u[22] ?? 0);
  const flux = joined
    ? carriedFlux(grid, fields.memory, fields.flux ?? new Float32Array(0))
    : flowFlux(grid, fields.memory, fields.pressure, eightOf(u));
  // A flux runs between foods while at least two food sites gave or took in the step before, at their ports of that
  // step (fed in flow.wgsl).
  let roled = 0;
  for (let i = 0; i < FLOW_SITES; i++) {
    const c = ports[i * 2 + 1] ?? -1;
    if (c >= 0 && (fields.memory[c * 4 + 3] ?? 0) > 0) roled++;
  }
  const fed = roled >= 2 || took;
  // The sites that the plasmodium covers: those with a port; and their roles.
  const sites = portsOf(u, ports);
  const covered = sites.map((c) => c >= 0);
  const roles = flowRoles(covered, step, seed);
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (openCell(grid, x, y) < 0) {
        out[i] = fresh;
        if (loss > 0) out[i + 3] = -1;
        continue;
      }
      let d = fields.memory[i] ?? 0;
      let mean = joined ? shearOf(flux.subarray(i, i + 4), Math.max(d, floor), step) : 0;
      for (let k = 0; k < 4 && !joined; k++) {
        const q = flux[i + k] ?? 0;
        const qg = q <= 0 ? 0 : Math.pow(q, gamma);
        mean += 0.25 * (qg / (1 + qg));
      }
      const bodyOld = fields.memory[i + 1] ?? 0;
      if (bodyOld >= bodyLow) {
        if (fed) d = Math.max(floor, d + rate * (mean - d));
        else if (joined) d = Math.max(d, d + rate * (fresh - d));
      } else d = Math.min(fresh, Math.max(d, floor) * (1 + recover));
      // The trail of the strain of the block alone.
      const own = trail[i + strain] ?? 0;
      const presence = Math.min(1, Math.max(0, (own - trailLow) * trailScale));
      const food = (env[i + 1] ?? 0) > 0;
      let [body, g] = [bodyOld + bodyRate * (presence - bodyOld), 0];
      if (joined) [d, body, g] = wallOf(u, fields.memory.subarray(i, i + 4), d, presence, own, step, food);
      else {
        // A starved tube that vanishes leaves starved ground: its flow memory falls to the floor in this step (ADR 0054).
        if (bodyOld >= bodyLow && body < bodyLow && d * d < half2) d = floor;
        // Only a cell with a tube conducts; a food cell then with the conductivity of food.
        if (body >= bodyLow) g = body * (food ? foodG : base + d);
      }
      // The site whose port this cell is has its role: a food cell with a tube asks for it in the shader (roleCode()).
      // No two sites share a cell (sites.ts), so no two share a port. With the joined rules a port whose tube vanishes in
      // this step has no role.
      const acts = food && bodyOld >= bodyLow && (!joined || g > 0);
      const site = acts ? sites.lastIndexOf(y * w + x) : -1;
      const code = site >= 0 ? (roles[site] ?? 0) : 0;
      const left = () => {
        const s = supply(grid, u, fields.memory, x, y, own, food && bodyOld >= bodyLow, covered, loss, shut, joined);
        if (!smell) return -1 - s;
        // The smell counts only where it is as strong as its signal (`update` in flow.wgsl).
        const [here = 0, signal = 0] = smell.subarray((i / 4) * 2);
        return Math.fround(Math.fround(-1 - s) - 2 * (here >= Math.abs(signal) ? Math.floor(here) : 0));
      };
      out.set([d, body, g, loss > 0 && code === 0 ? left() : code], i);
    }
  return out;
}

/**
 * With the joined rules what the flow memory D of a tube goes to (ADR 0143, `update` in flow.wgsl): the mean of the square of
 * the flux over the two lanes that have settled at `step` (settledLanes(), ADR 0152), over shear² √D, shearMost at most. In
 * float32, as wallOf().
 */
export function shearOf(flux: ArrayLike<number>, d: number, step: number): number {
  const f = Math.fround;
  const settled = settledLanes(step);
  const sum = Array.from(flux).reduce((all, q, k) => (settled[k] ? f(all + f(f(q) * f(q))) : all), 0);
  const most = f(sum * (0.5 / JOINED.shear ** 2));
  return Math.min(JOINED.shearMost, f(most * f(1 / f(Math.sqrt(f(d))))));
}

/**
 * A cell with the joined rules after a step (ADR 0143, `update` in flow.wgsl): D, the body with the age of the wall
 * (joined.ts bodyOf()) and the conductivity. `cell`: the four values before the step. `d`: D after the flux of the step.
 * `presence`: how much of a full tube the trail shows.
 */
export function wallOf(
  u: Float32Array,
  [dOld = 0, y = 0, z = 0, w = 0]: ArrayLike<number> & Iterable<number>,
  d: number,
  presence: number,
  trail: number,
  step: number,
  food: boolean,
): [d: number, y: number, g: number] {
  const f = Math.fround;
  const [base, foodG, bodyRate, bodyLow] = [u[4] ?? 0, u[5] ?? 0, u[9] ?? 0, u[10] ?? 0];
  const [fresh, floor] = [u[11] ?? 0, u[12] ?? 0];
  const [was, old] = [y >= bodyLow, bodyOf(y)];
  const next = f(old + bodyRate * (presence - old));
  // Every tube that goes leaves the mark of a starved one (ADR 0054).
  if (next < bodyLow) return [was ? floor : d, next, 0];
  // An arm that grows to new food takes marked ground as fresh ground, and its wall counts from wallTicks + 1 on.
  const led = smellOf(w) > 0;
  if (!was && led) d = Math.max(d, fresh);
  // The wall gets a tick older every few steps.
  const { wallTicks, wallEvery } = JOINED;
  const age = Math.floor(y / 2);
  const most = age > wallTicks ? 2 * wallTicks + 1 : wallTicks;
  const ticks = led && age <= wallTicks ? wallTicks + 1 : Math.min(most, age + (step % wallEvery === 0 ? 1 : 0));
  const held = f(Math.min(next, 1) + 2 * ticks);
  // The thickness: that of the trail in a new tube. An old one goes to it slowly.
  const share = Math.min(1, f(f(trail) * f(1 / JOINED.thickTrail)));
  const aim = Math.max(f(JOINED.thickLeast), f(share * share));
  let h = aim;
  if (!food && was && z > 0) {
    h = Math.min(1, f(z * f(1 / f(old * f(base + dOld)))));
    h = f(h + f(f(JOINED.thickLag) * f(aim - h)));
  }
  return [d, held, f(bodyOf(held) * (food ? foodG : f(f(base + f(d)) * h)))];
}

/**
 * The supply of the open cell (x, y) after a step (flow.wgsl supply(), ADR 0132): all of it on a covered food (`fed`),
 * and on all plasm while the strain covers no food. Else the most that a cell one hop away had before the step
 * (`memory`), less the loss of the hop. `trail`: the trail of the strain at the cell.
 */
function supply(
  grid: FlowGrid,
  u: Float32Array,
  memory: Float32Array,
  x: number,
  y: number,
  trail: number,
  fed: boolean,
  covered: readonly boolean[],
  loss: number,
  shut: boolean,
  joined: boolean,
): number {
  const f = Math.fround;
  const [low, scale] = [u[13] ?? 0, u[14] ?? 0];
  const pass = (px: number, py: number) => {
    const c = openCell(grid, px, py);
    return c >= 0 && shut && (grid.env[c * 4 + 2] ?? 0) >= 128 ? -1 : c;
  };
  if (fed) return 1;
  if (trail < SUPPLY.noPlasm * low || pass(x, y) < 0) return 0;
  if (!covered.includes(true)) return 1;
  let left = 0;
  for (const dy of [-1, 0, 1])
    for (const dx of [-1, 0, 1]) {
      if (dx === 0 && dy === 0) continue;
      const way = Array.from({ length: SUPPLY.hop }, (_, k) => pass(x + (k + 1) * dx, y + (k + 1) * dy));
      const from = way.at(-1) ?? -1;
      const of = joined ? supplyIn : supplyOf;
      if (way.every((c) => c >= 0)) left = Math.max(left, of(memory[from * 4 + 3] ?? 0));
    }
  const thin = trail < SUPPLY.thin * (low + 1 / scale);
  const cost = thin ? SUPPLY.thinLoss : loss;
  return Math.max(0, joined ? f(left - f(cost)) : left - cost);
}

/**
 * The smell of new food and its signal at every cell after a step, 2 values per cell (ADR 0143, `smells` in flow.wgsl): the smell
 * from 0 to JOINED.smell, and the signal in the tubes, below 0 at a front. In float32. `cells`: the lists of the sites. `loss`: what a
 * hop costs (supplyLoss()).
 */
export function smells(
  grid: FlowGrid,
  u: Float32Array,
  cells: Uint32Array,
  { memory, pressure, smell = new Float32Array(0) }: FlowFields,
  ports: Int32Array,
  loss: number,
): Float32Array {
  const f = Math.fround;
  const { width: w, height: h, env } = grid;
  const [bodyLow, limit, scale] = [u[10] ?? 0, u[25] ?? 0, u[26] ?? 0];
  const out = new Float32Array(w * h * 2);
  // The foods that the strain does not hold: not covered, or at the limit of their pressure against the mean of all.
  const sites = portsOf(u, ports);
  const held = sites.filter((c) => c >= 0);
  const mean = [0, 1, 2, 3].map((k) =>
    f(held.reduce((a, c) => f(a + (pressure[c * 4 + k] ?? 0)), 0) / Math.max(1, held.length)),
  );
  const sources = new Set<number>();
  for (const [i, port] of sites.entries()) {
    const off = Math.max(...mean.map((v, k) => Math.abs(f((pressure[port * 4 + k] ?? 0) - v))));
    if (port >= 0 && (held.length < 2 || off < f(limit - f(1 / scale)))) continue;
    // It smells from its open cell nearest the centre and the 8 cells around it, and where one of them is closed also from the
    // cells at a distance of 2 whose way there is open (sourceOf() and startsAt()).
    const from = firstOf(grid, u, cells, i, () => true);
    if (from < 0) continue;
    const at = (dx: number, dy: number) => openCell(grid, (from % w) + dx, Math.floor(from / w) + dy);
    const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => at(dx, dy)));
    for (const c of around) sources.add(c);
    if (!around.includes(-1)) continue;
    const between = (d: number) => (Math.abs(d) === 2 ? d / 2 : d);
    for (const dy of [-2, -1, 0, 1, 2])
      for (const dx of [-2, -1, 0, 1, 2]) if (at(between(dx), between(dy)) >= 0) sources.add(at(dx, dy));
  }
  sources.delete(-1);
  if (sources.size === 0) return out;
  const tube = (c: number) => c >= 0 && (memory[c * 4 + 1] ?? 0) >= bodyLow;
  const { smell: full, smellLoss, smellGrow, closed } = JOINED;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = openCell(grid, x, y);
      if (c < 0) continue;
      let [ns, ew, near] = [0, 0, 0];
      for (const dy of [-1, 0, 1])
        for (const dx of [-1, 0, 1]) {
          if (dx === 0 && dy === 0) continue;
          const way = [1, 2, SUPPLY.hop].map((k) => openCell(grid, x + k * dx, y + k * dy));
          const [first = -1, , far = -1] = way;
          if (tube(first)) near = Math.max(near, Math.abs(smell[first * 2 + 1] ?? 0));
          if (way.includes(-1)) continue;
          if (dx === 0) ns = Math.max(ns, smell[far * 2] ?? 0);
          if (dy === 0) ew = Math.max(ew, smell[far * 2] ?? 0);
          const through = way.every(tube) || (!tube(c) && tube(far));
          if (through) near = Math.max(near, Math.abs(smell[far * 2 + 1] ?? 0));
        }
      const was = smell[c * 2] ?? 0;
      const gap = f(Math.abs(ns - ew));
      let s = f(Math.max(ns, ew) - smellLoss);
      if (gap < smellLoss) s = f(0.5 * f(f(ns + ew) - f(Math.sqrt(f(2 * smellLoss ** 2 - f(gap * gap))))));
      s = Math.max(s, 0);
      if (sources.has(c)) s = Math.max(s, Math.min(f(was + smellGrow), full));
      let signal = Math.max(0, f(near - f(full * f(loss))));
      const lives = tube(c) && (memory[c * 4] ?? 0) >= f(closed);
      if (lives) signal = Math.max(signal, s);
      const food = (env[c * 4 + 1] ?? 0) > 0;
      const front = lives && !food && held.length >= 2 && was > near && signal > 0;
      out.set([s, front ? -signal : signal], c * 2);
    }
  return out;
}

/** The roles of a site's cell as a sign per lane: +1 gives, −1 takes, 0 none. */
export function roleSigns(code: number): number[] {
  return [0, 1, 2, 3].map((k) => {
    const digit = Math.floor(code / 3 ** k) % 3;
    return digit === 1 ? 1 : digit === 2 ? -1 : 0;
  });
}

/**
 * What the sinks of a strain take and what its sources give at every cell in a step, while the rules of stage 4 run
 * (flow.wgsl sinksAndSources(), ADR 0070), in float32 as the passes compute it: nothing while the front of the strain
 * takes no flux (the fifth lane of the state). Else the sinks take S together (frontTotal()), each tube cell (a conductivity above 0 in `memory`, after the update) the share S · r / R with its rate r as
 * R counted it, in steps of 2^-16 rounded to the nearest (ADR 0067, decision 3). The covered ports of the step give S in
 * equal shares, and without one every tube cell gives S / C. `rates`: those of the step, with a minus sign for a sink;
 * `state`: the state of the step, SINK_STATE_LANES values (R, C, N, the covered ports, whether the front takes flux).
 */
export function sinksAndSources(
  u: Float32Array,
  memory: Float32Array,
  ports: Int32Array,
  rates: Float32Array,
  state: ArrayLike<number>,
): Float32Array {
  const f = Math.fround;
  const n = rates.length;
  const out = new Float32Array(n);
  if (state.length < SINK_STATE_LANES || (state[4] ?? 0) === 0) return out;
  const [R = 0, C = 0, , P = 0] = Array.from(state).slice(0, 4);
  const total = frontTotal(u, state);
  for (let c = 0; c < n; c++) {
    if (!((memory[c * 4 + 2] ?? 0) > 0)) continue;
    let q = -taken(total, rates[c] ?? 0, R);
    if (P === 0) q = f(q + f(total / C));
    out[c] = q;
  }
  if (P > 0) for (const c of portsOf(u, ports)) if (c >= 0) out[c] = f((out[c] ?? 0) + f(total / P));
  return out;
}

/**
 * What the sinks of a strain take together while its front takes flux (flow.wgsl frontTotal()): S = 2 k · I0 (the slot
 * FLOW_TAKE_SLOT of the block) for each covered port of the state, at least one (ADR 0100; ADR 0093, `feed=flux`), in
 * float32.
 */
function frontTotal(u: Float32Array, state: ArrayLike<number>): number {
  const f = Math.fround;
  return f(f((u[FLOW_TAKE_SLOT * 4] ?? 0) * (u[0] ?? 0)) * Math.max(1, state[3] ?? 0));
}

/**
 * What the sink of a tube cell with the rate `rate` takes while the front of its strain takes flux (flow.wgsl
 * taken()), in float32: total · r / R, with r the rate as R counted it, in steps of 2^-24, a whole number, then in steps
 * of 2^-16.
 */
function taken(total: number, rate: number, R: number): number {
  const f = Math.fround;
  const r = sumOf(Math.trunc(Math.abs(rate) * RATE_ONE)) / SUM_ONE;
  return f(f(total * r) / R);
}

/**
 * `takes` of flow.wgsl and PASS 5 of flow.frag (ADR 0075): what the sink of every cell of a strain takes over the
 * conductivity G of the cell, take / G, as the sensors of the next step read it, in float32 as the passes compute it:
 * 0 at a cell without a tube (G of `memory` not above 0) and while the front of the strain takes no flux (the fifth
 * lane of the state). `memory`, `rates` and `state`: those of the step, as sinksAndSources() takes them.
 */
export function takesOf(
  u: Float32Array,
  memory: Float32Array,
  rates: Float32Array,
  state: ArrayLike<number>,
): Float32Array {
  const f = Math.fround;
  const n = rates.length;
  const out = new Float32Array(n);
  if (state.length < SINK_STATE_LANES || (state[4] ?? 0) === 0) return out;
  const total = frontTotal(u, state);
  for (let c = 0; c < n; c++) {
    const g = memory[c * 4 + 2] ?? 0;
    if (g > 0) out[c] = f(taken(total, rates[c] ?? 0, state[0] ?? 0) / g);
  }
  return out;
}

/**
 * `pressure`: one iteration. `recentre`: 1 and 2 in the first two iterations of a step (flow.wgsl RECENTRE). `ports`:
 * those of the step (flowPorts()). `extra`: with the rules of stage 4, what the sinks take and the sources give at
 * each cell (sinksAndSources()), in every lane. Over 8 neighbours (ADR 0086, the block names it) the sums take the 4
 * axis edges with the weight AXIS and the 4 diagonal edges with DIAG, as `pressure` of flow.wgsl sums them.
 */
export function flowPressure(
  grid: FlowGrid,
  u: Float32Array,
  memory: Float32Array,
  pressure: Float32Array,
  before: Float32Array,
  recentre: 0 | 1 | 2,
  ports: Int32Array,
  extra?: Float32Array,
): Float32Array {
  const { width: w, height: h } = grid;
  const [i0, ghost, omega, weight] = [u[0] ?? 0, u[6] ?? 0, u[7] ?? 0, u[8] ?? 0];
  const [limit, limitScale] = [u[25] ?? 0, u[26] ?? 0];
  const acting = portsOf(u, ports).filter((c) => c >= 0 && (memory[c * 4 + 3] ?? 0) > 0);
  // The cell that the first two iterations recentre by: the port of the first site that gives or takes, else the
  // cell of the uniform block (referenceCell in flow.wgsl).
  const ref = (acting[0] ?? Math.trunc(u[21] ?? 0) * w + Math.trunc(u[20] ?? 0)) * 4;
  // The mean pressure, per lane, of the sites that give or take in at least one lane (headroom in flow.wgsl).
  const level = [0, 1, 2, 3].map((k) =>
    acting.length > 0 ? acting.reduce((a, c) => a + (pressure[c * 4 + k] ?? 0), 0) / acting.length : 0,
  );
  const eight = eightOf(u);
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = openCell(grid, x, y);
      if (c < 0) continue;
      const i = c * 4;
      const gc = memory[i + 2] ?? 0;
      const nbs = neighbours(grid, x, y);
      const ghostEdge = (nb: number) => (nb < 0 ? 0 : edge(gc + ghost, (memory[nb * 4 + 2] ?? 0) + ghost));
      const edges = nbs.map(ghostEdge);
      const across = eight ? diagonals(grid, x, y, nbs) : [];
      const diagonal = across.map(ghostEdge);
      const axisSum = edges.reduce((a, b) => a + b, 0);
      const sum = eight ? AXIS * axisSum + DIAG * diagonal.reduce((a, b) => a + b, 0) : axisSum;
      const signs = roleSigns(memory[i + 3] ?? 0);
      for (let k = 0; k < 4; k++) {
        const pc = pressure[i + k] ?? 0;
        let next = pc;
        if (sum > 0) {
          let acc = 0;
          nbs.forEach((nb, e) => {
            if ((edges[e] ?? 0) > 0) acc += (edges[e] ?? 0) * (pressure[nb * 4 + k] ?? 0);
          });
          if (eight) {
            let diagonalAcc = 0;
            across.forEach((nb, e) => {
              if ((diagonal[e] ?? 0) > 0) diagonalAcc += (diagonal[e] ?? 0) * (pressure[nb * 4 + k] ?? 0);
            });
            acc = AXIS * acc + DIAG * diagonalAcc;
          }
          // A site gives or takes its flux only within its pressure limit. With the rules of stage 4 the sinks take
          // and the sources give in every lane (ADR 0070).
          const sign = signs[k] ?? 0;
          const room = Math.min(1, Math.max(0, (limit - sign * (pc - (level[k] ?? 0))) * limitScale));
          const given = sign * i0 * room;
          const balanced = (acc + (extra ? given + (extra[c] ?? 0) : given)) / sum;
          const jacobi = pc + weight * (balanced - pc);
          const past = (before[i + k] ?? 0) - (recentre === 2 ? (before[ref + k] ?? 0) : 0);
          // Only a cell that conducts takes the momentum of the iteration.
          const om = gc > 0 ? omega : 1;
          next = om * jacobi + (1 - om) * past;
        }
        if (recentre === 1) next -= pressure[ref + k] ?? 0;
        out[i + k] = next;
      }
    }
  return out;
}

/** The nearest half float of a value that is 0 or lies in the range of the normal half floats, and the even one of two. */
const half = (v: number) => {
  bits.setFloat32(0, v);
  const word = bits.getUint32(0);
  bits.setUint32(0, (word + 0xfff + ((word >>> 13) & 1)) & 0xffffe000);
  return bits.getFloat32(0);
};
const bits = new DataView(new ArrayBuffer(4));

/** The cells per side of a block of the solver of the joined rules. */
const BLOCK = 8;

/**
 * The blocks of 8 × 8 cells at work in a step of the joined rules, row by row (flow.wgsl `find` and `gather`, ADR 0143): a
 * block works while a cell conducts in it, or in the quarter of a block beside it that lies next to it. So at least 4
 * cells of ground around each tube are in. On the periodic grid a whole block beside it counts, since the last block of a
 * side that is no multiple of 8 is not full.
 */
export function blocksAtWork(grid: FlowGrid, memory: Float32Array): Uint8Array {
  const { width: w, height: h, boundary } = grid;
  const [bw, bh] = [Math.ceil(w / BLOCK), Math.ceil(h / BLOCK)];
  const wrap = boundary === 'wrap';
  const work = new Uint8Array(bw * bh);
  for (let c = 0; c < w * h; c++) {
    if (!((memory[c * 4 + 2] ?? 0) > 0)) continue;
    const [x, y] = [c % w, Math.floor(c / w)];
    const [bx, by] = [Math.floor(x / BLOCK), Math.floor(y / BLOCK)];
    // The sides of the block next to the quarter of the cell.
    const near = (v: number) => (v % BLOCK < BLOCK / 2 ? -1 : 1);
    for (const dy of wrap ? [-1, 0, 1] : [0, near(y)])
      for (const dx of wrap ? [-1, 0, 1] : [0, near(x)]) {
        const [qx, qy] = wrap ? [(bx + dx + bw) % bw, (by + dy + bh) % bh] : [bx + dx, by + dy];
        if (qx >= 0 && qy >= 0 && qx < bw && qy < bh) work[qy * bw + qx] = 1;
      }
  }
  return work;
}

/** The steps from a cell to the ends of its 4 own edges in the solver of the joined rules: east, south, south-east, south-west. */
const OWN = [
  [1, 0],
  [0, 1],
  [1, 1],
  [-1, 1],
] as const;
/** The cells whose own edges end at a cell, by those edges: west, north, north-west, north-east. */
const FROM = OWN.map(([dx, dy]) => [-dx, -dy] as const);

/**
 * The flux through each open cell per lane from the stored flux of the edges (FlowFields.flux; flow.wgsl carried(), ADR
 * 0143), as flowFlux() gives it from the pressure: half the sum of the sizes over the edges between two cells that conduct.
 * The stored flux holds the weights AXIS and DIAG.
 */
export function carriedFlux(grid: FlowGrid, memory: Float32Array, flux: Float32Array): Float32Array {
  const { width: w, height: h } = grid;
  const out = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = openCell(grid, x, y);
      if (c < 0 || !((memory[c * 4 + 2] ?? 0) > 0)) continue;
      const nbs = neighbours(grid, x, y);
      const [e = -1, west = -1, s = -1, n = -1] = nbs;
      const [se = -1, nw = -1, sw = -1, ne = -1] = diagonals(grid, x, y, nbs);
      // Each edge as the cell that owns it, its number there and the cell at its other end.
      const own = [e, s, se, sw].map((q, k) => [c, k, q] as const);
      const others = [west, n, nw, ne].map((q, k) => [q, k, q] as const);
      for (const [from, edge, end] of [...own, ...others]) {
        if (end < 0 || !((memory[end * 4 + 2] ?? 0) > 0)) continue;
        for (let k = 0; k < 4; k++)
          out[c * 4 + k] = (out[c * 4 + k] ?? 0) + 0.5 * Math.abs(flux[from * 16 + edge * 4 + k] ?? 0);
      }
    }
  return out;
}

/**
 * The solver of the joined rules (flow.wgsl `find`, `gather`, `links` and `solve`, ADR 0143): the JOINED.iterations
 * iterations of a step, in float32 and in the order of the pass. The flux q of an edge with the conductance g follows the
 * drop of the pressure slowly (JOINED.carry and JOINED.damp), and then the pressure of every cell moves by what is missing in it. A pass
 * runs two iterations, and both hold the pressure of a food against the mean level of the foods at the start of the pass.
 * The second one reads the flux as it is stored. The pressure moves by the flux before it is stored. A cell without an
 * edge, and a block at rest, hold no pressure and no flux. `pressure` and `flux`: those of the step before. `smell`: that of this
 * step: a front takes a part of the flux of a food (smells()).
 */
export function flowCarry(
  grid: FlowGrid,
  u: Float32Array,
  memory: Float32Array,
  pressure: Float32Array,
  flux: Float32Array,
  ports: Int32Array,
  smell: Float32Array = new Float32Array(0),
): Required<Pick<FlowFields, 'pressure' | 'flux'>> {
  const f = Math.fround;
  const { width: w, height: h } = grid;
  const [i0, ghost] = [u[0] ?? 0, u[6] ?? 0];
  const [limit, limitScale] = [u[25] ?? 0, u[26] ?? 0];
  const [carry, stiff] = [f(JOINED.carry), f(JOINED.relax * JOINED.carry)];
  const damp = f(JOINED.damp);
  /** What a drop adds to the flux of an edge with the root s, and the share of its flux that the edge keeps. */
  const gainOf = (s: number) => f(s + f(damp * f(s * s)));
  const keepOf = (s: number) => f(s / f(s + f(carry * f(1 + f(damp * s)))));
  const weights = [AXIS, AXIS, DIAG, DIAG];
  const work = blocksAtWork(grid, memory);
  const working = (c: number) => work[((c / w / BLOCK) | 0) * Math.ceil(w / BLOCK) + (((c % w) / BLOCK) | 0)] === 1;
  const wrapped = (x: number, y: number) => ((y + h) % h) * w + ((x + w) % w);
  // The roots of the conductances of the own edges, as half floats: 0 for no edge.
  const roots = new Float32Array(w * h * 4);
  const conducts = (c: number) => f((memory[c * 4 + 2] ?? 0) + ghost);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = openCell(grid, x, y);
      if (c < 0 || !working(c)) continue;
      const nbs = neighbours(grid, x, y);
      const [se = -1, , sw = -1] = diagonals(grid, x, y, nbs);
      [nbs[0] ?? -1, nbs[2] ?? -1, se, sw].forEach((q, k) => {
        if (q < 0 || !working(q)) return;
        const [a, b] = [conducts(c), conducts(q)];
        roots[c * 4 + k] = half(f(Math.sqrt(f(f(f(2 * a) * b) / f(a + b)))));
      });
    }
  const acting = portsOf(u, ports).filter((c) => c >= 0 && (memory[c * 4 + 3] ?? 0) > 0);
  const ref = acting[0] ?? Math.trunc(u[21] ?? 0) * w + Math.trunc(u[20] ?? 0);
  // A block at rest holds no pressure, also one that stops in this step.
  const start = [0, 1, 2, 3].map((k) => (working(ref) ? (pressure[ref * 4 + k] ?? 0) : 0));
  // The state of the blocks at work, the pressure less the one of the reference cell.
  let p = pressure.map((v, i) => (working(i >> 2) ? f(v - (start[i & 3] ?? 0)) : 0));
  // The own edges, a line of `edges` each: its cell, its number, the cell at its other end; `parts`: what stays of its flux, and what
  // the drop of the pressure adds. The cells with an edge: a line of `cells` each, the cell and the cells whose own edges end there;
  // `sums`: the sum of the conductances there. All of it is the same in every iteration.
  const [edges, parts, cells, sums]: [number[], number[], number[], number[]] = [[], [], [], []];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      const from = FROM.map(([dx, dy]) => wrapped(x + dx, y + dy));
      let [mine, other] = [0, 0];
      for (let e = 0; e < 4; e++) {
        const [s, weight] = [roots[c * 4 + e] ?? 0, weights[e] ?? 0];
        mine = f(mine + f(gainOf(s) * weight));
        other = f(other + f(gainOf(roots[(from[e] ?? 0) * 4 + e] ?? 0) * weight));
        if (s === 0) continue;
        const [dx, dy] = OWN[e] ?? [0, 0];
        const a = keepOf(s);
        edges.push(c, e, wrapped(x + dx, y + dy));
        parts.push(a, f(f(a * gainOf(s)) * f(carry * weight)));
      }
      const sum = f(mine + other);
      if (sum === 0) continue;
      cells.push(c, ...from);
      sums.push(f(stiff * sum));
    }
  // The flux of every own edge: `raw` moves the pressure, and `kept` is what the store gives back.
  const [raw, kept] = [new Float32Array(w * h * 16), new Float32Array(w * h * 16)];
  for (let n = 0; n < edges.length; n += 3) {
    const at = (edges[n] ?? 0) * 16 + (edges[n + 1] ?? 0) * 4;
    for (let k = at; k < at + 4; k++) kept[k] = flux[k] ?? 0;
  }
  const buffers = [new Float32Array(w * h * 4), new Float32Array(w * h * 4)] as const;
  let level = [0, 0, 0, 0];
  for (let i = 0; i < JOINED.iterations; i++) {
    if (i % 2 === 0)
      level = level.map((_, k) =>
        f(acting.reduce((a, c) => f(a + (p[c * 4 + k] ?? 0)), 0) / Math.max(1, acting.length)),
      );
    for (let n = 0; n < edges.length / 3; n++) {
      const c = (edges[n * 3] ?? 0) * 4;
      const to = (edges[n * 3 + 2] ?? 0) * 4;
      const at = c * 4 + (edges[n * 3 + 1] ?? 0) * 4;
      const a = parts[n * 2] ?? 0;
      const g = parts[n * 2 + 1] ?? 0;
      for (let k = 0; k < 4; k++) {
        const now = f(f(a * (kept[at + k] ?? 0)) + f(g * f((p[c + k] ?? 0) - (p[to + k] ?? 0))));
        raw[at + k] = now;
        kept[at + k] = now;
      }
      roundFlux(kept, at);
    }
    const next = buffers[i % 2 === 0 ? 0 : 1];
    for (let n = 0; n < sums.length; n++) {
      const c = cells[n * 5] ?? 0;
      const own = c * 4;
      const r = sums[n] ?? 0;
      const inv = f(1 / r);
      const code = memory[own + 3] ?? 0;
      const front = !(code > 0) && (smell[c * 2 + 1] ?? 0) < 0;
      const role = code > 0 || front;
      const signs = front ? [-1, -1, -1, -1] : role ? roleSigns(code) : [];
      const much = front ? f(f(JOINED.frontTakes) * i0) : i0;
      for (let k = 0; k < 4; k++) {
        let out = 0;
        let into = 0;
        for (let e = 0; e < 4; e++) {
          out = f(out + (raw[c * 16 + e * 4 + k] ?? 0));
          into = f(into + (raw[(cells[n * 5 + 1 + e] ?? 0) * 16 + e * 4 + k] ?? 0));
        }
        const off = f(out - into);
        const pc = p[own + k] ?? 0;
        if (!role) {
          next[own + k] = f(pc - f(off * inv));
          continue;
        }
        // What a food gives, or a front takes, solved together with the pressure of its cell (flow.wgsl limitAt()).
        const sign = signs[k] ?? 0;
        const acc = f(f(r * pc) - off);
        const rest = f(sign * f(f(acc * inv) - (level[k] ?? 0)));
        const most = f(much * inv);
        const full = f(rest + most);
        const part = f(f(rest + f(f(most * limit) * limitScale)) / f(1 + f(most * limitScale)));
        const there = rest >= limit ? rest : full > f(limit - f(1 / limitScale)) ? part : full;
        const given = f(f(sign * f(there - rest)) * r);
        next[own + k] = f(f(acc + given) * inv);
      }
    }
    p = next;
  }
  return { pressure: p, flux: kept };
}

/**
 * One step of the flow: the ports, the update, then the pressure iterations. `u`: the uniform block; `step` and
 * `seed`: those of the simulation; `cells`: the cells of the sites (sites.ts FlowSites). `sinks`: with the rules of
 * stage 4, what the flow of the strain reads of its sinks (ADR 0070). `loss`, `shut` and `joined`: as in flowUpdate().
 */
export function flowStep(
  grid: FlowGrid,
  u: Float32Array,
  fields: FlowFields,
  trail: Float32Array,
  step: number,
  seed: number,
  cells: Uint32Array,
  sinks?: FlowSinks,
  loss = 0,
  shut = false,
  joined = false,
): FlowFields {
  const ports = flowPorts(grid, u, cells, fields);
  const smell = joined ? smells(grid, u, cells, fields, ports, loss) : undefined;
  const memory = flowUpdate(grid, u, fields, trail, step, seed, ports, sinks?.took, loss, shut, joined, smell);
  if (joined && smell) {
    const solved = flowCarry(
      grid,
      u,
      memory,
      fields.pressure,
      fields.flux ?? new Float32Array(memory.length * 4),
      ports,
      smell,
    );
    return { memory, ...solved, smell, before: solved.pressure, ports };
  }
  const extra = sinks ? sinksAndSources(u, memory, ports, sinks.rates, sinks.state) : undefined;
  let [pressure, before] = [fields.pressure, fields.before];
  for (let i = 0; i < FLOW_ITERATIONS; i++) {
    const next = flowPressure(grid, u, memory, pressure, before, i === 0 ? 1 : i === 1 ? 2 : 0, ports, extra);
    [before, pressure] = [pressure, next];
  }
  return { ...fields, memory, pressure, before, ports };
}

/** The mean pressure of the four lanes of a cell (`lanes`, Sim.readPressure()), in float32 as the passes compute it. */
export function meanPressure(lanes: ArrayLike<number>): number {
  const f = Math.fround;
  return f(f(f(f((lanes[0] ?? 0) + (lanes[1] ?? 0)) + (lanes[2] ?? 0)) + (lanes[3] ?? 0)) * 0.25);
}

/**
 * What the cell of an agent gives its sensors while the rules of stage 4 run (agents.wgsl driftOf(), ADR 0075), in
 * float32: undefined if it holds no tube of the agent's strain, else the ground, what a sensor on a cell without a tube
 * reads: the mean pressure of the cell (`lanes`) less the sensor offset `so` times take / G there (`take`, takesOf()).
 */
export function groundOf(tube: boolean, lanes: ArrayLike<number>, take: number, so: number): number | undefined {
  const f = Math.fround;
  return tube ? f(meanPressure(lanes) - f(so * take)) : undefined;
}

/**
 * The drift of one food (agents.wgsl driftOf(), ADR 0100, part B): the drift of a strain over the foods that its last
 * flow pass covered (`covered`, lane w of the first vec4 of its state), at least one, in float32.
 */
export const driftOfFoods = (drift: number, covered: number): number =>
  Math.fround(Math.fround(drift) / Math.max(1, covered));

/**
 * The value that a sensor of an agent reads while the rules of stage 4 run (agents.wgsl sense(), ADR 0070, ADR 0075),
 * in float32 as the passes compute it: `read`, what it reads without the rules (not blocked), minus the drift of one
 * food (driftOfFoods()) times the
 * mean pressure of the cell of the sensor (`lanes`) if that cell holds a tube of the strain (`tube`), else times the
 * ground of the agent's cell (groundOf()). An agent on a cell without a tube of its strain (`ground` undefined) reads
 * no drift.
 */
export function drifted(
  read: number,
  drift: number,
  ground: number | undefined,
  tube: boolean,
  lanes: ArrayLike<number>,
): number {
  if (ground === undefined) return read;
  const f = Math.fround;
  return f(read - f(drift * (tube ? meanPressure(lanes) : ground)));
}
