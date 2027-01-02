// The solver of the joined rules (ADR 0143) on both backends, in Chromium with real GPU APIs (ADR 0010): the stored flux, the sleeping
// blocks and the smell of new food. flow-reference.ts is the CPU copy that this file compares with. It is a file of its own, so
// that CI can run it in another part than joined.body.gpu.test.ts: the two take more than half of a part together (ADR 0128).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultStrain, type Settings } from '../model/params';
import { program, readTarget, readUint4Target, target, textures, writeTarget } from './gl/gl';
import fluxGlsl from './gl/glsl/flux.glsl?raw';
import fullscreen from './gl/glsl/fullscreen.vert?raw';
import { bodyOf, JOINED, wallAge } from './joined';
import { FLOW, flowRoles, packFlow } from './flow';
import {
  blocksAtWork,
  flowStart,
  flowStep,
  openCell,
  roleSigns,
  type FlowFields,
  type FlowGrid,
} from './flow-reference';
import { packedFlux, unpackedFlux } from './flux';
import { readBuffer } from './readback';
import fluxWgsl from './shaders/flux.wgsl?raw';
import { flowSites, type FoodStroke } from './sites';
import { smellOf, supplyIn, supplyLoss } from './supply';
import type { Backend, Sim, Stroke } from './types';
import { WebGpuBackend } from './webgpu';
import { BACKENDS, random, scene } from './joined-scene';

describe.each(Object.entries(BACKENDS))('the solver of the joined rules on %s (ADR 0143)', (kind, create) => {
  let backend: Backend;
  /** On WebGL2 the backend WebGPU, whose bits it must give. One for all tests, since its passes take long to build. */
  let other: Backend | undefined;
  const live: Sim[] = [];
  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
    if (kind === 'webgl2') other = await BACKENDS.webgpu(document.createElement('canvas'));
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
    other?.destroy();
  });

  const everywhere = (_x: number, _y: number) => true;
  /**
   * The tubes outside `where` are about to vanish: without trail their body falls below the level of a tube in the next step.
   * So a food whose tube vanishes still counts as covered in that step.
   */
  const fade = (memory: Float32Array, w: number, where: (x: number, y: number) => boolean) => {
    for (let i = 0; i < memory.length; i += 4)
      if (!where((i / 4) % w, Math.floor(i / 4 / w)))
        memory[i + 1] = Math.min(memory[i + 1] ?? 0, 1.001 * FLOW.bodyLow);
  };
  const fluxOf = (f: FlowFields) => f.flux ?? new Float32Array(0);
  interface Net {
    boundary: Settings['boundary'];
    size: readonly [number, number];
    strains?: number;
    /** Whether a cell holds a tube of a strain. */
    tube: (x: number, y: number, strain: number) => boolean;
    /** A food without a tube over it is an open one, and it smells (ADR 0143). */
    foods: readonly (readonly [number, number])[];
    walls?: Stroke[];
    /** Walls that the foods are painted over. */
    under?: Stroke[];
    /** The radius of a food, 2 without it. */
    radius?: number;
    /** Tubes with the most trail, so that all of their corners stay tubes. */
    full?: (x: number, y: number) => boolean;
    /** Reach of supply. */
    reach?: number;
  }
  const smellOn = (f: FlowFields) => f.smell ?? new Float32Array(0);
  /**
   * The largest differences of the smell from the CPU copy, and of what the memory holds of it and of the supply. The memory
   * holds the smell as a whole number, so a smell that lies beside one may give two of them.
   */
  function smellOff(got: { smell: Float32Array; memory: Float32Array }, want: FlowFields) {
    const off = { smell: 0, whole: 0, supply: 0 };
    const wanted = smellOn(want);
    expect(got.smell.length).toBe(wanted.length);
    for (let i = 0; i < wanted.length; i++)
      off.smell = Math.max(off.smell, Math.abs((got.smell[i] ?? NaN) - (wanted[i] ?? 0)));
    for (let i = 3; i < got.memory.length; i += 4) {
      const [a = NaN, b = NaN] = [got.memory[i], want.memory[i]];
      const s = wanted[(i >> 1) & ~1] ?? 0;
      if (Math.abs(s - Math.round(s)) > 1e-3) off.whole = Math.max(off.whole, Math.abs(smellOf(a) - smellOf(b)));
      if (smellOf(a) === smellOf(b)) off.supply = Math.max(off.supply, Math.abs(supplyIn(a) - supplyIn(b)));
    }
    return off;
  }
  /**
   * A dish without agents whose trail the test lays anew in each step, so that the tubes stay where the net has them. The
   * CPU copy runs beside it: `step` runs both and gives the largest differences of the memory, the pressure and the flux,
   * each over the largest value of the CPU copy. `where`: the part of the grid where the net has tubes in this step.
   * Every cell of a block at work starts with some pressure, also one in a wall. `on`: the backend.
   */
  async function dish(net: Net, seed = 3, on = backend) {
    const { boundary, tube, walls = [], under = [], radius = 2, strains = 1 } = net;
    const [w, h] = net.size;
    const s = scene({
      ...{ boundary, seed, layout: 'empty', flowStrength: 24, supplyReach: net.reach ?? 300 },
      strains: Array.from({ length: strains }, (_, i) => defaultStrain(i, strains)),
    });
    const sim = await on.createSim(s, w, h, 8);
    live.push(sim);
    const foods: FoodStroke[] = net.foods.map(([x, y]) => [{ kind: 'food', from: [x, y], to: [x, y], radius }]);
    const sites = flowSites(foods, w, h, boundary);
    sim.foodSites(sites);
    sim.paint([...under, ...foods.flat(), ...walls]);
    const grid: FlowGrid = { width: w, height: h, boundary, env: await sim.readEnv() };
    const rnd = random(seed);
    // Per strain the start and the fields of the CPU copy. Every tube has a body of 1, a wall of its own age, and a flow
    // memory of its own, from 0.001 to 10, as far as the joined rules let it go (ADR 0143).
    const nets = Array.from({ length: strains }, (_, k) => {
      const { memory } = flowStart(grid, FLOW.fresh);
      for (let c = 0; c < w * h; c++)
        if (openCell(grid, c % w, Math.floor(c / w)) >= 0 && tube(c % w, Math.floor(c / w), k))
          memory.set([10 ** (1 - 4 * rnd()), 1 + 2 * Math.floor((JOINED.wallTicks + 1) * rnd())], c * 4);
      sim.writeFlow(memory, k);
      // The conductivity stands behind the body in the memory: here the body tells where the tubes are.
      const work = blocksAtWork(
        grid,
        memory.map((_, i) => memory[i - 1] ?? 0),
      );
      const works = (c: number) => work[Math.floor(c / w / 8) * Math.ceil(w / 8) + Math.floor((c % w) / 8)] === 1;
      const pressure = Float32Array.from({ length: w * h * 4 }, (_, i) => (works(i >> 2) ? 10 * rnd() - 5 : 0));
      sim.writePressure(pressure, k);
      const now: FlowFields = { ...flowStart(grid, FLOW.fresh), memory: memory.slice(), pressure };
      const across = (a: number, b: number, n: number) => {
        const far = Math.abs(a - b);
        return boundary === 'wrap' ? Math.min(far, n - far) : far;
      };
      const smell = smellOn(now);
      // An open food smells at once with full strength around its middle: a food needs 4,000 steps for it.
      for (const site of sites.list) {
        const [x = 0, y = 0] = net.foods[site.stroke] ?? [];
        if (tube(x, y, k)) continue;
        for (let c = 0; c < w * h; c++)
          if (Math.max(across(c % w, site.x, w), across(Math.floor(c / w), site.y, h)) <= 1)
            smell[c * 2] = JOINED.smell;
      }
      if (top(smell) > 0) sim.writeSmell(smell, k);
      return { memory, now };
    });
    const trail = (where = everywhere) =>
      Float32Array.from({ length: w * h * 4 }, (_, i) => {
        const [x, y] = [(i >> 2) % w, Math.floor((i >> 2) / w)];
        // Every tube is full, and some hold more plasm than others: from thin to the thickest.
        if (i % 4 >= strains || !where(x, y) || !tube(x, y, i % 4)) return 0;
        return net.full?.(x, y) ? 48 : 8 + 40 * (((i * 7919) % 97) / 97);
      });
    // `lanes`: how many values of a cell are of their own kind, each against the largest value of its kind.
    const worst = (got: Float32Array, want: Float32Array, lanes = 1) => {
      expect(got.length).toBe(want.length);
      const [off, top] = [new Array<number>(lanes).fill(0), new Array<number>(lanes).fill(0)];
      for (let i = 0; i < want.length; i++) {
        const k = i % lanes;
        off[k] = Math.max(off[k] ?? 0, Math.abs((got[i] ?? NaN) - (want[i] ?? 0)));
        top[k] = Math.max(top[k] ?? 0, Math.abs(want[i] ?? 0));
      }
      expect(got.every(Number.isFinite)).toBe(true);
      return Math.max(...off.map((v, k) => (top[k] ? v / top[k] : v)));
    };
    const run = async (where = everywhere) => {
      const step = sim.step;
      if (where !== everywhere)
        for (const [k, { now }] of nets.entries()) {
          fade(now.memory, w, where);
          sim.writeFlow(now.memory, k);
        }
      sim.writeTrail(trail(where));
      sim.run(1);
      const held = await sim.readTrail();
      const off = { memory: 0, pressure: 0, flux: 0, smell: 0, whole: 0, supply: 0 };
      for (const [k, net] of nets.entries()) {
        const u = new Float32Array(packFlow(s, sites, undefined, k));
        net.now = flowStep(grid, u, net.now, held, step, s.seed, sites.cells, undefined, supplyLoss(s), false, true);
        const got = { memory: await sim.readFlow(k), smell: await sim.readSmell(k) };
        off.memory = Math.max(off.memory, worst(got.memory, net.now.memory, 4));
        const led = smellOff(got, net.now);
        for (const name of ['smell', 'whole', 'supply'] as const) off[name] = Math.max(off[name], led[name]);
        off.pressure = Math.max(off.pressure, worst(await sim.readPressure(k), net.now.pressure));
        off.flux = Math.max(off.flux, worst(await sim.readFlux(k), fluxOf(net.now)));
      }
      return off;
    };
    /** Puts the tubes back that a step with `where` took away. */
    const again = () => {
      for (const [k, net] of nets.entries()) {
        net.now.memory = net.memory.slice();
        sim.writeFlow(net.memory, k);
      }
    };
    return { sim, s, sites, grid, step: run, again, nets, trail };
  }
  /** The largest differences of `steps` steps. */
  async function follow(net: Net, steps: number) {
    const d = await dish(net);
    const most = { memory: 0, pressure: 0, flux: 0, smell: 0, whole: 0, supply: 0 };
    for (let i = 0; i < steps; i++) {
      const off = await d.step();
      for (const k of ['memory', 'pressure', 'flux', 'smell', 'whole', 'supply'] as const)
        most[k] = Math.max(most[k], off[k]);
    }
    return { ...d, most };
  }
  /**
   * How far a lane of the memory may lie from the CPU copy, over the largest value of the lane. The thickness of a tube is read
   * back from its conductivity in each step, and a GPU does not round 1 / x and √x as a CPU does: over 60 steps the last bits
   * add up to 1.4e-6. The test of the wall of a tube has the bound of one step.
   */
  const MEMORY = 3e-6;
  const top = (v: Float32Array) => v.reduce((a, x) => Math.max(a, Math.abs(x)), 0);

  /** A ring and a bridge 3 cells wide near the border, moved by a cell for each strain. Most of the middle is at rest. */
  const ring =
    (w: number, h: number) =>
    (x: number, y: number, strain: number): boolean => {
      const [a, b] = [3 + strain, 3 + strain];
      const across = (y === b || y === h - 1 - b) && x >= a && x <= w - 1 - a;
      const down = (x === a || x === w - 1 - a) && y >= b && y <= h - 1 - b;
      // A spot in the north-west quarter of a block, far from everything else.
      const spot = x >= 32 && x <= 34 && y >= 24 && y <= 26;
      return across || down || spot || (x >= a + 7 && x <= a + 9 && y >= b && y <= h - 1 - b);
    };
  const corners = (w: number, h: number) =>
    [
      [5, 5],
      [w - 6, 5],
      [5, h - 6],
      [w - 6, h - 6],
    ] as const;

  /** A ring with a bridge for a dish of 64 × 64 cells, and its foods. */
  const roundNet = (x: number, y: number) =>
    Math.abs(Math.hypot(x - 31.5, y - 31.5) - 24) < 1.2 || (y === 31 && x > 6 && x < 57);
  const roundFoods = [
    [8, 32],
    [55, 32],
    [32, 8],
  ] as const;

  it.each([
    ['box', 1, 20, 64, 48],
    ['box', 4, 6, 64, 48],
    ['wrap', 1, 10, 60, 44],
  ] as const)(
    'follows the CPU copy in a %s with %i strains for %i steps: the memory, the pressure and the flux',
    async (boundary, strains, steps, w, h) => {
      const foods = corners(w, h);
      // A thin wall across the bridge, whose cells touch only at their corners: no edge goes through it.
      const walls: Stroke[] = [{ kind: 'wall', from: [8.5, 19.5], to: [16.5, 27.5], radius: 0.5 }];
      const { most, nets } = await follow({ boundary, size: [w, h], strains, foods, walls, tube: ring(w, h) }, steps);
      for (const { now } of nets) expect(top(fluxOf(now))).toBeGreaterThan(1);
      expect(most.memory).toBeLessThan(MEMORY);
      expect(most.pressure).toBeLessThan(3e-4);
      expect(most.flux).toBeLessThan(3e-4);
    },
    240_000,
  );

  it('follows the CPU copy in a dish', async () => {
    const net: Net = { boundary: 'dish', size: [64, 64], foods: roundFoods, tube: roundNet };
    const { most, nets } = await follow(net, 10);
    for (const { now } of nets) expect(top(fluxOf(now))).toBeGreaterThan(1);
    expect(most.memory).toBeLessThan(MEMORY);
    expect(Math.max(most.pressure, most.flux)).toBeLessThan(3e-4);
  }, 240_000);

  it('follows the CPU copy with 90 foods on one net and 10 open ones behind them in the list', async () => {
    // Germany has 151 foods (ADR 0152). A loop that stops at 64 of them misses a part of the mean pressure of the foods, and
    // every open food.
    const foods = Array.from({ length: 100 }, (_, i) => [6 + 9 * (i % 10), 6 + 9 * Math.floor(i / 10)] as const);
    const comb = (x: number, y: number) => y >= 6 && y <= 78 && x >= 6 && x <= 87 && ((y - 6) % 9 === 0 || x === 6);
    const { most, nets, sites } = await follow({ boundary: 'box', size: [96, 96], radius: 1, foods, tube: comb }, 6);
    expect(sites.list.length).toBe(100);
    for (const { now } of nets) {
      expect(top(fluxOf(now))).toBeGreaterThan(1);
      const held = sites.list.filter((_, i) => (now.ports[i * 2] ?? -1) >= 0).length;
      expect(held, 'foods with a tube').toBe(90);
      expect(top(smellOn(now)), 'the smell of the open foods').toBeGreaterThan(900);
    }
    expect(most.memory).toBeLessThan(MEMORY);
    expect(Math.max(most.pressure, most.flux)).toBeLessThan(3e-4);
    expect(most.smell).toBeLessThan(1e-3);
  }, 240_000);

  /** Three foods whose tubes do not meet, so they come to their limit. */
  const apart = [
    [8, 10],
    [32, 24],
    [55, 37],
  ] as const;
  /**
   * A net with a thin wall whose cells touch only at their corners. `open`: with a food that no tube covers, behind a wall. On the
   * periodic grid it lies on the border, and the net farther from the border.
   */
  const arena = (boundary: 'box' | 'wrap', strains: number, open = false): Net => {
    const size: readonly [number, number] = boundary === 'wrap' ? [60, 44] : [64, 48];
    const walls: Stroke[] = [{ kind: 'wall', from: [8.5, 19.5], to: [16.5, 27.5], radius: 0.5 }];
    if (!open) return { boundary, size, strains, foods: corners(...size), walls, tube: ring(...size) };
    walls.push({ kind: 'wall', from: [36.5, 16.5], to: [52.5, 16.5], radius: 1 });
    // The smell is the same in each block of 3 x 3 cells, counted from the food, and only a cell that smells more than all tubes
    // around it is a front. In the box one corner of the spot reaches into such a block alone, and on the periodic grid a corner
    // of a twig.
    if (boundary === 'box')
      return {
        ...{ boundary, size, strains, walls, foods: [...corners(64, 48), [46, 23]], tube: ring(64, 48) },
        full: (x, y) => Math.abs(x - 33) < 2 && Math.abs(y - 25) < 2,
      };
    const [inner, twig] = [ring(52, 36), (x: number, y: number) => y === 24 && x >= 5 && x <= 10];
    const foods = [...corners(52, 36).map(([x, y]) => [x + 4, y + 4] as const), [1, 23] as const];
    return {
      ...{ boundary, size, strains, foods, walls, full: twig },
      tube: (x, y, k) => inner(x - 4, y - 4, k) || twig(x, y),
    };
  };
  const arenas: [name: string, net: Net][] = [
    ...([1, 4] as const).flatMap((n) =>
      (['box', 'wrap'] as const).map((b): [string, Net] => [
        `a ${b} with ${String(n)} strains and an open food`,
        arena(b, n, true),
      ]),
    ),
    ['a dish with 2 strains', { boundary: 'dish', size: [64, 64], strains: 2, foods: roundFoods, tube: roundNet }],
    [
      'a box with foods that do not meet',
      {
        boundary: 'box',
        size: [64, 48],
        foods: apart,
        tube: (x, y) => apart.some(([a, b]) => Math.hypot(x - a, y - b) < 4.5),
      },
    ],
  ];
  // The CPU copy above needs a bound, since a graphics card does not round a quotient and a root to the nearest number. With
  // both rounded so, and from the same memory, WebGPU gave every bit of its pressure and its flux (2026-12-31, ADR 0143).
  it.runIf(kind === 'webgl2').each(arenas)(
    'gives every bit of WebGPU for 24 steps in %s, also when half of the net stops and wakes up',
    async (_, net) => {
      const pair = [await dish(net, 3, other), await dish(net)] as const;
      for (let i = 0; i < 24; i++) {
        const [a, b] = [await lay(pair[0], i), await lay(pair[1], i)];
        // Counted, since a list of so many values is slow to compare and to print.
        const off = a.map((v, j) => (v.length === b[j]?.length ? v.filter((x, c) => x !== b[j]?.[c]).length : -1));
        expect(off, `step ${String(i)}: memory, pressure, flux and smell of each strain`).toEqual(a.map(() => 0));
        for (const k of pair[0].nets.keys()) {
          const smell = a[k * 4 + 3] ?? new Float32Array(0);
          const front = smell.some((v, j) => j % 2 === 1 && v < 0);
          // The foods that do not meet come to their limit, and then they smell too.
          if (i === 14) expect(front, `strain ${String(k)} has a front`).toBe(net.foods.length > 4);
          const [memory, , flux] = a.slice(k * 4) as [Float32Array, Float32Array, Float32Array];
          if (i === 14) expect(top(flux)).toBeGreaterThan(1);
          // The right half holds a food that gives or takes, and while it stops nothing there conducts or has a role. Beside
          // the left half some cells keep a tube: the trail spreads into them.
          const right = Array.from({ length: memory.length / 4 }, (_, c) => c).filter((c) => c % net.size[0] >= 40);
          const count = (lane: number) => right.filter((c) => (memory[c * 4 + lane] ?? 0) > 0).length;
          if (i === 14) expect(Math.min(count(2), count(3)), `strain ${String(k)}`).toBeGreaterThan(0);
          if (i >= 15 && i < 19) expect([count(2), count(3)], `step ${String(i)}, strain ${String(k)}`).toEqual([0, 0]);
        }
      }
    },
    240_000,
  );
  /** Step `i` of that test: the tubes of the right half vanish for four steps. The state of each strain after it. */
  async function lay({ sim, grid, nets, trail }: Awaited<ReturnType<typeof dish>>, i: number) {
    const left = (x: number) => x < 32;
    if (i === 15)
      for (const k of nets.keys()) {
        const memory = await sim.readFlow(k);
        fade(memory, grid.width, left);
        sim.writeFlow(memory, k);
      }
    if (i === 19) for (const [k, net] of nets.entries()) sim.writeFlow(net.memory, k);
    sim.writeTrail(trail(i >= 15 && i < 19 ? left : everywhere));
    sim.run(1);
    const state: Float32Array[] = [];
    for (const k of nets.keys())
      state.push(await sim.readFlow(k), await sim.readPressure(k), await sim.readFlux(k), await sim.readSmell(k));
    return state;
  }

  it('gives the wall of a tube the shear, the thickness, the age and the mark of the CPU copy', async () => {
    const size = [64, 48] as const;
    const [w, h] = size;
    const d = await dish({ boundary: 'box', size, foods: corners(...size), tube: ring(...size) });
    // The foods get their ports and their roles.
    await d.step();
    const [net] = d.nets;
    if (!net) throw new Error('no net');
    const { memory: start, ports } = net.now;
    const rnd = random(23);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
    const [low, base] = [FLOW.bodyLow, JOINED.base];
    const u = new Float32Array(packFlow(d.s, d.sites));
    const seen = { marked: 0, rounded: 0, fresh: 0, food: 0, capped: 0, thinned: 0, thickened: 0, older: 0, old: 0 };
    for (let round = 0; round < 7; round++) {
      // The steps 1, 75, 76, 150, 151, 225 and 226: so each of the four pairs of lanes that the wall reads runs, and both sides
      // of each change but the one at step 301 (ADR 0152).
      // The steps between are skipped, not run: they would take two minutes in CI, and the round writes the whole state anyway.
      // The tubes come back before the round, and with them the ports of the foods.
      if (round % 2) {
        (d.sim as unknown as { step: number }).step += 72;
        d.sim.writeFlow(start);
        d.sim.writeTrail(new Float32Array(w * h * 4).fill(60));
        d.sim.run(1);
      }
      // Tubes of every kind, each with the conductivity of its thickness, and any flux. The foods keep their ports: a cell
      // of a food with a tube keeps one, and with it its role.
      const memory = start.slice();
      for (let c = 0; c < w * h; c++) {
        const food = (d.grid.env[c * 4 + 1] ?? 0) > 0;
        // A body beside 1,000 can lie just below the level of a tube, by the rounding: 0.04999. It is a tube all the same.
        const [body, ticks] = pick([
          ...([0, 0.0499, 0.0501, 0.0505, 0.3, 1] as const).map((b) => [b, 0] as const),
          ...[1, 250, 499, 500].flatMap((n) => [0.0501, 0.0508, 0.4, 1].map((b) => [b, n] as const)),
          [0.04999, 500],
        ]);
        const y = Math.fround(body + 2 * ticks);
        const D = Math.fround(10 ** (1 - 5 * rnd()));
        const g = bodyOf(y) * (base + D) * 10 ** (-1.7 * rnd());
        if (!food) memory.set([D, y, y >= low ? g : 0, -1.5], c * 4);
        else if ((memory[c * 4 + 1] ?? 0) >= low && y >= low) memory.set([D, y], c * 4);
      }
      const flux = Float32Array.from({ length: w * h * 16 }, () => (rnd() - 0.5) * 10 ** (4 * rnd() - 2));
      const stored = new Float32Array(flux.length);
      for (let i = 0; i < flux.length; i += 4) stored.set(unpackedFlux(packedFlux(flux.subarray(i, i + 4))), i);
      const trail = Float32Array.from({ length: w * h * 4 }, (_, i) =>
        i % 4 ? 0 : pick([0, 0, 1.5, 5, 25, 60]) * rnd(),
      );
      d.sim.writeFlow(memory);
      d.sim.writeFlux(stored);
      d.sim.writeTrail(trail);
      const step = d.sim.step;
      d.sim.run(1);
      const held = await d.sim.readTrail();
      const got = await d.sim.readFlow();
      const fields: FlowFields = { ...net.now, memory, flux: stored, ports };
      const want = flowStep(
        d.grid,
        u,
        fields,
        held,
        step,
        d.s.seed,
        d.sites.cells,
        undefined,
        supplyLoss(d.s),
        false,
        true,
      );
      for (let c = 0; c < w * h; c++) {
        const [D = 0, y = 0, z = 0] = got.subarray(c * 4);
        const [wantD = 0, wantY = 0, wantZ = 0] = want.memory.subarray(c * 4);
        const [oldD = 0, oldY = 0, oldZ = 0] = memory.subarray(c * 4);
        const name = `cell ${String(c)} of round ${String(round)}`;
        expect(Math.abs(D / wantD - 1), `D of ${name}`).toBeLessThan(1e-6);
        // The body beside the ticks has the steps of a float32 of that size.
        expect(Math.abs(y - wantY), `body of ${name}`).toBeLessThanOrEqual(2 ** -22 * Math.max(1, wantY));
        expect(Math.floor(y / 2), `age of ${name}`).toBe(Math.floor(wantY / 2));
        // So the conductivity counts for each part of the body.
        const [part, wantPart] = [z / Math.max(bodyOf(y), 1e-3), wantZ / Math.max(bodyOf(wantY), 1e-3)];
        expect(Math.abs(part - wantPart), `conductivity of ${name}`).toBeLessThanOrEqual(2e-6 * wantPart);
        const [was, is, food] = [oldY >= low, y >= low, (d.grid.env[c * 4 + 1] ?? 0) > 0];
        const old = Math.min(1, oldZ / (Math.max(bodyOf(oldY), 1e-3) * (base + oldD)));
        const share = Math.min(1, (held[c * 4] ?? 0) / JOINED.thickTrail) ** 2;
        if (was && !is && oldD > 0.02) seen.marked += Number(D === Math.fround(FLOW.floor));
        if (was && is && bodyOf(oldY) < low) seen.rounded++;
        if (!was && is && !food) seen.fresh++;
        if (is && food) seen.food += Number(Math.abs(part - FLOW.food) < 1e-5);
        if (was && D - oldD > 0.9 * JOINED.rate * (JOINED.shearMost - oldD) && oldD < 1) seen.capped++;
        if (was && is && !food && share < old - 0.1) seen.thinned++;
        if (was && is && !food && share > old + 0.1) seen.thickened++;
        if (was && is && y > oldY + 1.5) seen.older++;
        if (is && wallAge(y) === 1) seen.old++;
      }
      net.now = { ...want, ports };
    }
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(20);
  }, 240_000);

  it('holds the foods of tubes that do not meet at their limit, around the mean of the foods with a role', async () => {
    // Three foods, and a seed with which one of them neither gives nor takes: it has no role, but it holds supply.
    const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => flowRoles([true, true, true], 1, i).includes(0));
    const foods = [
      [8, 10],
      [32, 24],
      [55, 37],
    ] as const;
    const tube = (x: number, y: number) => foods.some(([a, b]) => Math.hypot(x - a, y - b) < 4.5);
    const d = await dish({ boundary: 'box', size: [64, 48], foods, tube }, seed);
    let most = 0;
    for (let i = 0; i < 30; i++) {
      const off = await d.step();
      expect(Math.max(off.pressure, off.flux), `step ${String(i)}`).toBeLessThan(3e-4);
      most = Math.max(most, top(await d.sim.readPressure()));
    }
    expect(most).toBeGreaterThan(0.75 * FLOW.head * d.s.flowStrength);
    expect((await d.sim.readFlow()).filter((v, i) => i % 4 === 3 && v > 0)).toHaveLength(2);
  }, 240_000);

  it('takes no old pressure off when the block of the first food stops while no food has a role', async () => {
    const size = [64, 48] as const;
    const net: Net = { boundary: 'box', size, foods: corners(...size), tube: ring(...size) };
    const pair = await Promise.all((other ? [other, backend] : [backend]).map((on) => dish(net, 3, on)));
    for (const d of pair) {
      for (let i = 0; i < 10; i++) await d.step();
      expect(
        Math.max(...(await d.sim.readPressure()).subarray((5 * 64 + 5) * 4, (5 * 64 + 6) * 4).map(Math.abs)),
      ).toBeGreaterThan(1);
      // Only the spot far from the foods stays, and it holds a pressure of its own.
      const off = await d.step((x, y) => x >= 32 && x <= 34 && y >= 24 && y <= 26);
      expect((await d.sim.readFlow()).some((v, i) => i % 4 === 3 && v > 0)).toBe(false);
      const pressure = await d.sim.readPressure();
      expect(top(pressure)).toBeGreaterThan(0.1);
      expect(Math.max(off.pressure, off.flux)).toBeLessThan(3e-4);
    }
    const [a, b] = await Promise.all(pair.map((d) => d.sim.readPressure()));
    if (a && b) expect(a.filter((v, i) => v !== b[i]).length).toBe(0);
  }, 240_000);

  it('works on every block of a list with more than one row of groups', async () => {
    // 41 × 17 = 697 blocks, and a tube in every cell: the lists fill two rows of 256 groups and a part of a third one.
    const size = [328, 136] as const;
    const foods = [
      [4, 4],
      [323, 131],
    ] as const;
    const { most, sim } = await follow({ boundary: 'box', size, foods, tube: () => true }, 4);
    expect(Math.max(most.pressure, most.flux)).toBeLessThan(3e-4);
    const flux = await sim.readFlux();
    const last = flux.subarray((131 * 328 + 322) * 16, (131 * 328 + 323) * 16);
    expect(top(last)).toBeGreaterThan(0.01);
  }, 240_000);

  it('holds nothing in a block at rest, and follows the CPU copy when the block wakes up', async () => {
    const size = [64, 48] as const;
    const d = await dish({ boundary: 'box', size, foods: corners(...size), tube: ring(...size) });
    for (let i = 0; i < 10; i++) await d.step();
    expect(top(await d.sim.readFlux())).toBeGreaterThan(0.1);
    const rest = await d.step(() => false);
    expect([top(await d.sim.readFlux()), top(await d.sim.readPressure())]).toEqual([0, 0]);
    expect(rest.pressure).toBe(0);
    // Also no role: the foods were covered before the step, and their tubes vanished in it.
    expect(rest.memory).toBeLessThan(MEMORY);
    expect((await d.sim.readFlow()).some((v, i) => i % 4 === 3 && v > 0)).toBe(false);
    d.again();
    for (let i = 0; i < 10; i++) {
      const off = await d.step();
      expect(Math.max(off.pressure, off.flux), `step ${String(i)} after the rest`).toBeLessThan(3e-4);
    }
    expect(top(await d.sim.readFlux())).toBeGreaterThan(0.1);
    // The right half stops, and the left one goes on beside it.
    for (let i = 0; i < 10; i++) {
      const off = await d.step((x) => x < 32);
      expect(Math.max(off.pressure, off.flux), `step ${String(i)} of the left half`).toBeLessThan(3e-4);
      expect(off.memory, `step ${String(i)} of the left half`).toBeLessThan(MEMORY);
    }
    const flux = await d.sim.readFlux();
    expect(top(flux.filter((_, i) => (i >> 4) % 64 >= 40))).toBe(0);
    expect(top(flux)).toBeGreaterThan(0.1);
  }, 240_000);

  // The smell of new food, its signal in the tubes and the fronts (ADR 0143).
  it.each([
    ['box', 1, 30],
    ['wrap', 1, 16],
    ['box', 4, 8],
  ] as const)(
    'spreads the smell of an open food as the CPU copy in a %s with %i strains for %i steps, around a wall, and feeds a front',
    async (boundary, strains, steps) => {
      const { most, nets, grid } = await follow(arena(boundary, strains, true), steps);
      expect(most.smell).toBeLessThan(2e-3);
      expect(most.whole).toBe(0);
      expect(most.supply).toBeLessThan(1e-3);
      expect(Math.max(most.pressure, most.flux)).toBeLessThan(3e-4);
      for (const [k, { now }] of nets.entries()) {
        const smell = smellOn(now);
        const fronts = smell.filter((v, i) => i % 2 === 1 && v < 0).length;
        const tubes = now.memory.filter((v, i) => i % 4 === 1 && v >= FLOW.bodyLow).length;
        expect([fronts > 0, fronts < tubes / 10], `strain ${String(k)}: ${String(fronts)} fronts`).toEqual([
          true,
          true,
        ]);
        // With enough hops of 3 cells the smell came through the whole box: the farthest corner lies 45 cells from the food.
        if (steps < 16) continue;
        const open = Array.from({ length: smell.length / 2 }, (_, c) => c).filter((c) => (grid.env[c * 4] ?? 0) < 128);
        expect(open.filter((c) => (smell[c * 2] ?? 0) > 0).length).toBe(open.length);
      }
    },
    240_000,
  );

  it('gives the smell, the signal and the fronts of the CPU copy in one step from any state', async () => {
    const seen = { fronts: 0, carried: 0, marked: 0, opened: 0, faded: 0, onFood: 0, shut: 0 };
    for (const boundary of ['box', 'wrap'] as const) {
      const d = await dish(arena(boundary, 1, true));
      const [w, h] = [d.grid.width, d.grid.height];
      await d.step();
      const [net] = d.nets;
      if (!net) throw new Error('no net');
      const { memory: start, ports } = net.now;
      const rnd = random(31);
      const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
      const u = new Float32Array(packFlow(d.s, d.sites));
      for (let round = 0; round < 6; round++) {
        const memory = start.slice();
        // In some rounds many cells hear nothing, so a cell that smells the food can be a front.
        const loud = pick([0.02, 0.3]);
        const smell = new Float32Array(w * h * 2);
        for (let c = 0; c < w * h; c++) {
          const wall = (d.grid.env[c * 4] ?? 0) >= 128;
          const food = (d.grid.env[c * 4 + 1] ?? 0) > 0;
          const y = pick([0, 0.0499, 0.0501, 1, 1, 1, 1001, 1003, 2003]);
          const D = pick([0.004, 0.0099, 0.0101, 0.3, 2]);
          const w3 = Math.fround(-1.5 - 2 * pick([0, 0, 1, 700]));
          if (!food) memory.set([D, y, y >= FLOW.bodyLow ? bodyOf(y) * (JOINED.base + D) : 0, w3], c * 4);
          const s = pick([0, 0, 5, 10, 10.5, 300.3, 700.6, 990.2, 999.9, 1000]) * pick([1, rnd()]);
          const signal = rnd() < loud ? 1000 * rnd() : pick([0, 0, 4]);
          smell.set(wall ? [0, 0] : [s, rnd() < 0.5 ? signal : -signal], c * 2);
        }
        d.sim.writeFlow(memory);
        d.sim.writeFlux(fluxOf(net.now));
        d.sim.writePressure(net.now.pressure);
        d.sim.writeSmell(smell);
        const trail = Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 ? 0 : pick([0, 0, 5, 25, 60]) * rnd()));
        d.sim.writeTrail(trail);
        const step = d.sim.step;
        d.sim.run(1);
        const held = await d.sim.readTrail();
        const fields: FlowFields = { ...net.now, memory, smell, ports };
        const args = [step, d.s.seed, d.sites.cells, undefined, supplyLoss(d.s), false, true] as const;
        const want = flowStep(d.grid, u, fields, held, ...args);
        const got = { memory: await d.sim.readFlow(), smell: await d.sim.readSmell() };
        const off = smellOff(got, want);
        const name = `round ${String(round)} in a ${boundary}`;
        expect(off.smell, `smell of ${name}`).toBeLessThan(2e-4);
        expect(off.whole, `smell in the memory of ${name}`).toBe(0);
        expect(off.supply, `supply of ${name}`).toBeLessThan(3e-4);
        // The fronts take flux in the same step.
        const flux = await d.sim.readFlux();
        const most = top(fluxOf(want));
        expect(
          flux.every((v, i) => Math.abs(v - (fluxOf(want)[i] ?? 0)) < 3e-4 * most),
          `flux of ${name}`,
        ).toBe(true);
        for (let c = 0; c < w * h; c++) {
          const [, y = 0] = got.memory.subarray(c * 4);
          expect(Math.floor(y / 2), `ticks of cell ${String(c)}, ${name}`).toBe(
            Math.floor((want.memory[c * 4 + 1] ?? 0) / 2),
          );
          const [D = 0, wantD = 0] = [got.memory[c * 4], want.memory[c * 4]];
          expect(Math.abs(D - wantD), `D of cell ${String(c)}, ${name}`).toBeLessThan(2e-6 * Math.max(1, wantD));
          const [oldY = 0, oldW = 0] = [memory[c * 4 + 1], memory[c * 4 + 3]];
          const [was, is] = [oldY >= FLOW.bodyLow, y >= FLOW.bodyLow];
          const [s = 0, signal = 0] = got.smell.subarray(c * 2);
          const food = (d.grid.env[c * 4 + 1] ?? 0) > 0;
          if (signal < 0) seen.fronts++;
          if (!was && signal > 0) seen.carried++;
          if (!was && is && smellOf(oldW) > 0) seen.marked += Number(Math.floor(y / 2) === JOINED.wallTicks + 1);
          if (was && is && Math.floor(oldY / 2) === 501 && Math.floor(y / 2) === 502) seen.opened++;
          if (s > 0 && s < Math.abs(signal) && smellOf(got.memory[c * 4 + 3] ?? 0) === 0) seen.faded++;
          if (food && signal > 0) seen.onFood++;
          if (was && (memory[c * 4] ?? 0) < JOINED.closed && s > Math.abs(signal)) seen.shut++;
        }
        net.now = { ...want, ports };
      }
    }
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(5);
  }, 240_000);

  // A food smells from its open cell nearest the centre, so also where an eraser or a wall took its middle (ADR 0143).
  const line = (radius: number): Stroke => ({ kind: 'wall', from: [33.5, 8.5], to: [33.5, 38.5], radius });
  const spot = (kind: 'erase' | 'wall', radius: number): Stroke => ({
    kind,
    from: [33.5, 23.5],
    to: [33.5, 23.5],
    radius,
  });
  it.each<[string, boolean, Partial<Net>]>([
    ['without its middle', true, { walls: [spot('erase', 2)] }],
    [
      'without its middle at the border of a periodic grid',
      true,
      {
        ...{ boundary: 'wrap', size: [60, 44], foods: [[0.5, 23.5]], strains: 2 },
        walls: [{ kind: 'erase', from: [0.5, 23.5], to: [0.5, 23.5], radius: 2 }],
      },
    ],
    ['with a wall over its middle', true, { walls: [spot('wall', 2)] }],
    ['that a thin wall parts', true, { walls: [line(0.5)] }],
    ['painted over a wall', true, { under: [line(1.5)] }],
    ['wholly under a wall', false, { walls: [spot('wall', 6)] }],
    ['painted onto a wall', false, { under: [spot('wall', 6)] }],
    ['wholly erased', false, { walls: [spot('erase', 6)] }],
  ])(
    'spreads the smell of a food %s as the CPU copy: %s',
    async (_, smells, patch) => {
      const d = await dish({
        ...{ boundary: 'box', size: [64, 48], foods: [[33.5, 23.5]], radius: 5, tube: () => false },
        ...patch,
      });
      // Every open cell smells with full strength. It loses 10 in each step in which no source holds its smell up.
      const open = (c: number) => (d.grid.env[c * 4] ?? 0) < 128;
      for (const [k, { now }] of d.nets.entries()) {
        const full = smellOn(now).map((_, i) => (i % 2 === 0 && open(i >> 1) ? JOINED.smell : 0));
        now.smell = full;
        d.sim.writeSmell(full, k);
      }
      const most = { smell: 0, whole: 0 };
      for (let i = 0; i < 110; i++) {
        const off = await d.step();
        most.smell = Math.max(most.smell, off.smell);
        most.whole = Math.max(most.whole, off.whole);
      }
      expect(most.smell).toBeLessThan(2e-3);
      expect(most.whole).toBe(0);
      for (const k of d.nets.keys()) {
        const smell = await d.sim.readSmell(k);
        const cells = Array.from({ length: smell.length / 2 }, (_, c) => c).filter(open);
        expect(cells.filter((c) => (smell[c * 2] ?? 0) > 0).length).toBe(smells ? cells.length : 0);
        expect(top(smell)).toBe(smells ? JOINED.smell : 0);
      }
    },
    240_000,
  );

  it('carries the smell 3 cells far for each 10 of its strength, in every direction', async () => {
    const size = [112, 112] as const;
    const [w, h] = size;
    const { sim, nets } = await dish({ boundary: 'box', size, foods: [[4, 4]], tube: () => false });
    // A food of full strength, 1,000, smells 300 cells far. With 300 the same hops end at 90 cells, on a small grid.
    const [net] = nets;
    if (!net) throw new Error('no net');
    const start = smellOn(net.now).map((v) => Math.min(v, 300));
    expect(top(start)).toBe(300);
    sim.writeSmell(start);
    // One hop of 3 cells per step.
    sim.run(40);
    const smell = await sim.readSmell();
    expect(smell.length).toBe(w * h * 2);
    for (const degrees of [0, 27, 45, 63, 90]) {
      const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      let r = 0;
      while (r < w && (smell[(Math.round(3 + r * dy) * w + Math.round(3 + r * dx)) * 2] ?? 0) > 0) r++;
      expect(r, `at ${String(degrees)} degrees`).toBeGreaterThan(86);
      expect(r, `at ${String(degrees)} degrees`).toBeLessThan(94);
    }
  }, 240_000);

  it('smells nothing while every food is held, in a wall that was painted over the smell, and at a food that is gone', async () => {
    const held = await dish(arena('box', 1));
    held.sim.writeSmell(new Float32Array(64 * 48 * 2).fill(500));
    // Good tubes, or the pressure of a food comes to its limit: then its tube does not join it, and it smells.
    const memory = await held.sim.readFlow();
    held.sim.writeFlow(memory.map((v, i) => (i % 4 === 0 && (memory[i + 1] ?? 0) >= FLOW.bodyLow ? 1 : v)));
    // The tubes reach the foods within a few steps.
    for (let i = 0; i < 5; i++) {
      held.sim.writeTrail(held.trail());
      held.sim.run(1);
    }
    expect(top(await held.sim.readSmell())).toBe(0);
    const net = arena('box', 1, true);
    const d = await dish(net);
    const step = () => {
      d.sim.writeTrail(d.trail());
      d.sim.run(1);
    };
    for (let i = 0; i < 20; i++) step();
    const at = async (x: number, y: number) => {
      const [smell, memory] = [await d.sim.readSmell(), await d.sim.readFlow()];
      return [smell[(y * 64 + x) * 2] ?? NaN, smellOf(memory[(y * 64 + x) * 4 + 3] ?? 0)] as const;
    };
    expect((await at(44, 34))[0]).toBeGreaterThan(900);
    d.sim.paint([{ kind: 'wall', from: [44, 34], to: [44, 34], radius: 5 }]);
    step();
    expect(await at(44, 34)).toEqual([0, 0]);
    // The ground that the wall leaves smells only what comes from its sides: the hops need two steps to the middle.
    d.sim.paint([{ kind: 'erase', from: [44, 34], to: [44, 34], radius: 5 }]);
    step();
    expect((await at(44, 34))[0]).toBe(0);
    for (let i = 0; i < 4; i++) step();
    expect((await at(44, 34))[0]).toBeGreaterThan(800);
    // Without its food the ground smells of nothing at once: no other food is open.
    d.sim.paint([{ kind: 'erase', from: [46, 23], to: [46, 23], radius: 4 }]);
    step();
    expect(top(await d.sim.readSmell())).toBe(0);
  }, 240_000);

  it('makes the nearest tube of a net the front, and no other', async () => {
    // A ring whose upper side lies 10 cells from the open food and whose lower side 17 cells. With a long reach of the supply the
    // news of the upper side is stronger in the lower one than the smell there.
    const tube = (x: number, y: number) => {
      const [across, down] = [x >= 6 && x <= 57, y >= 6 && y <= 41];
      // And a twig, of which one corner lies nearest to the food.
      return (x === 30 && y >= 9 && y <= 11) || (across && down && (x <= 8 || x >= 55 || y <= 8 || y >= 39));
    };
    const foods = [
      [7, 7],
      [56, 7],
      [7, 40],
      [33, 23],
    ] as const;
    const d = await dish({ boundary: 'box', size: [64, 48], foods, tube, reach: 2200 });
    for (let i = 0; i < 40; i++) {
      d.sim.writeTrail(d.trail());
      d.sim.run(1);
    }
    const smell = await d.sim.readSmell();
    const fronts = Array.from({ length: 64 * 48 }, (_, c) => c).filter((c) => (smell[c * 2 + 1] ?? 0) < 0);
    expect(fronts.length).toBeGreaterThan(0);
    expect(fronts.length).toBeLessThan(12);
    for (const c of fronts) {
      expect(Math.floor(c / 64), `front in row ${String(Math.floor(c / 64))}`).toBeLessThan(14);
      expect(Math.abs((c % 64) - 32)).toBeLessThan(6);
    }
    // The lower side knows of the food, and it does not go for it.
    expect(smell[(40 * 64 + 32) * 2 + 1]).toBeGreaterThan(smell[(40 * 64 + 32) * 2] ?? NaN);
    expect(smellOf((await d.sim.readFlow())[(40 * 64 + 32) * 4 + 3] ?? 0)).toBe(0);

    // With one covered food nothing takes, so the net knows of the open food and still has no front.
    const one = await dish({ boundary: 'box', size: [64, 48], foods: [foods[0], foods[3]], tube, reach: 2200 });
    for (let i = 0; i < 20; i++) {
      one.sim.writeTrail(one.trail());
      one.sim.run(1);
    }
    const news = await one.sim.readSmell();
    expect(news[(11 * 64 + 30) * 2 + 1]).toBeGreaterThan(0);
    expect(news.some((v, i) => i % 2 === 1 && v < 0)).toBe(false);
  }, 240_000);

  it('obeys Kirchhoff’s law on a ring with a bridge: what a food gives comes to the other food', async () => {
    const size = [32, 24] as const;
    const [w, h] = size;
    const foods = [
      [4, 12],
      [27, 12],
    ] as const;
    const tube = (x: number, y: number) =>
      ((x === 4 || x === 27) && y >= 4 && y <= 19) ||
      ((y === 4 || y === 19) && x >= 4 && x <= 27) ||
      (x === 12 && y >= 4 && y <= 19);
    const d = await dish({ boundary: 'box', size, foods, tube, full: () => true });
    // Equal tubes, so the flux comes to rest sooner: 400 steps leave 0.0026. The ring is small, because 600 steps of a larger one took
    // more than four minutes on a slow runner of CI.
    d.sim.writeFlow(
      (await d.sim.readFlow()).map((v, n) => (n % 4 === 0 && tube((n / 4) % w, Math.floor(n / 4 / w)) ? 1 : v)),
    );
    for (let i = 0; i < 400; i++) {
      d.sim.writeTrail(d.trail());
      d.sim.run(1);
    }
    const [memory, flux] = [await d.sim.readFlow(), await d.sim.readFlux()];
    const q = (x: number, y: number, e: number, k: number) => flux[(y * w + x) * 16 + e * 4 + k] ?? 0;
    let [worst, roles] = [0, 0];
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const signs = roleSigns(Math.max(0, memory[(y * w + x) * 4 + 3] ?? 0));
        const gives = signs.some((v) => v !== 0);
        roles += Number(gives);
        for (let k = 0; k < 4; k++) {
          const out = q(x, y, 0, k) + q(x, y, 1, k) + q(x, y, 2, k) + q(x, y, 3, k);
          const into = q(x - 1, y, 0, k) + q(x, y - 1, 1, k) + q(x - 1, y - 1, 2, k) + q(x + 1, y - 1, 3, k);
          worst = Math.max(worst, Math.abs(out - into - (signs[k] ?? 0) * d.s.flowStrength));
        }
      }
    expect(roles).toBe(2);
    expect(worst / d.s.flowStrength).toBeLessThan(5e-3);
  }, 240_000);

  it('reads the flux back that a test wrote, for each strain', async () => {
    const [w, h] = [64, 48];
    const d = await dish({ boundary: 'box', size: [w, h], tube: ring(w, h), foods: corners(w, h), strains: 2 });
    const rnd = random(5);
    const all = [0, 1].map(() => {
      const flux = Float32Array.from({ length: w * h * 16 }, () => (rnd() - 0.5) * 10 ** (4 * rnd() - 2));
      for (let i = 0; i < flux.length; i += 4) flux.set(unpackedFlux(packedFlux(flux.subarray(i, i + 4))), i);
      return flux;
    });
    for (const [k, flux] of all.entries()) d.sim.writeFlux(flux, k);
    for (const [k, flux] of all.entries()) expect(await d.sim.readFlux(k)).toEqual(flux);
  }, 120_000);

  it('starts anew at a reset and when another model takes over', async () => {
    const STEPS = 6;
    const net = arena('box', 2, true);
    const d = await dish(net);
    const state = async (sim: Sim) => {
      const both = <T>(of: (k: number) => Promise<T>) => Promise.all([of(0), of(1)]);
      return {
        memory: await both((k) => sim.readFlow(k)),
        pressure: await both((k) => sim.readPressure(k)),
        flux: await both((k) => sim.readFlux(k)),
        smell: await both((k) => sim.readSmell(k)),
      };
    };
    const lay = (sim: Sim, steps: number) => {
      for (let i = 0; i < steps; i++) {
        sim.writeTrail(d.trail());
        sim.run(1);
      }
      return state(sim);
    };
    d.sim.reset();
    const first = await lay(d.sim, STEPS);
    for (const v of [...first.pressure, ...first.flux]) expect(top(v)).toBeGreaterThan(0.1);
    // An open food gets 0.25 stronger in each step.
    for (const v of first.smell) expect(top(v)).toBe(STEPS * JOINED.smellGrow);
    // After an odd number of steps too: the state has two copies.
    for (const more of [0, 1]) {
      await lay(d.sim, more);
      d.sim.reset();
      const empty = await state(d.sim);
      for (const v of [...empty.pressure, ...empty.flux, ...empty.smell]) expect(top(v)).toBe(0);
      expect(await lay(d.sim, STEPS)).toEqual(first);
    }
    // The Extended model without the joined rules has no such flux, and it starts from fresh ground.
    d.sim.update({ ...d.s, trailGrowth: 0 });
    d.sim.writeTrail(d.trail());
    d.sim.run(1);
    expect([(await d.sim.readFlux()).length, (await d.sim.readSmell()).length]).toEqual([0, 0]);
    const body = (m: Float32Array) => m.reduce((a, v, i) => (i % 4 === 1 ? Math.max(a, v) : a), 0);
    for (const m of first.memory) expect(body(m)).toBeGreaterThan(0.5);
    expect(body(await d.sim.readFlow())).toBeLessThan(0.05);
    d.sim.update(d.s);
    d.sim.writeTrail(d.trail());
    d.sim.run(1);
    expect(body(await d.sim.readFlow())).toBeLessThan(0.05);
    expect(top(await d.sim.readFlux())).toBe(0);
    expect((await d.sim.readFlux(1)).length).toBe(64 * 48 * 16);
    // The smell starts anew too: one step old.
    for (const k of [0, 1]) expect(top(await d.sim.readSmell(k))).toBe(JOINED.smellGrow);
  }, 240_000);
});

/** Fluxes of many sizes, 4 lanes each, with the special ones first, and what the CPU copy stores for them and gives back. */
function fluxCases(n: number) {
  const rnd = random(11);
  const values = Float32Array.from({ length: n * 4 }, () => (rnd() < 0.5 ? -1 : 1) * 10 ** (18 * rnd() - 12));
  values.set([0, 0, 0, 0, 2 ** -68, 0, 0, 0, 1, 2 ** -21, 3 * 2 ** -21, -5 * 2 ** -21], 0);
  const words = Array.from({ length: n }, (_, i) => packedFlux(values.subarray(i * 4, i * 4 + 4)));
  return { values, words, back: Float32Array.from(words.flatMap((v) => [...unpackedFlux(v)])) };
}

it('stores the flux in WGSL with the bits of the CPU copy (ADR 0143)', async () => {
  const backend = await WebGpuBackend.create(document.createElement('canvas'));
  const { device } = backend.gpu;
  const n = 10_000;
  const want = fluxCases(n);
  const { values } = want;
  const code = `${fluxWgsl}
    @group(0) @binding(0) var<storage, read> values: array<vec4f>;
    @group(0) @binding(1) var<storage, read_write> words: array<array<u32, 3>>;
    @group(0) @binding(2) var<storage, read_write> back: array<vec4f>;
    @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
      if (id.x >= arrayLength(&values)) { return; }
      words[id.x] = packF(values[id.x]);
      back[id.x] = unpackF(words[id.x]);
    }`;
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
  const buffer = (size: number) => device.createBuffer({ size, usage });
  const [from, words, back] = [buffer(n * 16), buffer(n * 12), buffer(n * 16)] as const;
  device.queue.writeBuffer(from, 0, values);
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module: device.createShaderModule({ code }) },
  });
  const enc = device.createCommandEncoder();
  const pass = enc.beginComputePass();
  pass.setPipeline(pipeline);
  const entries = [from, words, back].map((it, binding) => ({ binding, resource: { buffer: it } }));
  pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
  pass.dispatchWorkgroups(Math.ceil(n / 64));
  pass.end();
  device.queue.submit([enc.finish()]);
  expect(new Uint32Array(await readBuffer(device, words))).toEqual(Uint32Array.from(want.words.flatMap((v) => [...v])));
  expect(new Float32Array(await readBuffer(device, back))).toEqual(want.back);
  backend.destroy();
}, 120_000);

it('stores the flux in GLSL with the bits of the CPU copy (ADR 0143)', () => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('no WebGL2 context with float targets');
  const side = 100;
  const want = fluxCases(side * side);
  const run = (out: string, value: string, format: number) => {
    const fragment = `#version 300 es
      precision highp float; precision highp int; precision highp sampler2D;
      ${fluxGlsl}
      uniform sampler2D values; out ${out} result;
      void main() { uvec3 words = packF(texelFetch(values, ivec2(gl_FragCoord.xy), 0)); result = ${value}; }`;
    const p = program(gl, `#version 300 es\n${fullscreen}`, fragment);
    const [from, to] = [target(gl, side, side, gl.RGBA32F), target(gl, side, side, format)];
    writeTarget(gl, from, 0, 0, side, side, want.values);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
    gl.viewport(0, 0, side, side);
    gl.useProgram(p);
    textures(gl, p, { values: from.texture });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return to;
  };
  const words = readUint4Target(gl, run('uvec4', 'uvec4(words, 0u)', gl.RGBA32UI));
  expect(words).toEqual(Uint32Array.from(want.words.flatMap((v) => [...v, 0])));
  expect(readTarget(gl, run('vec4', 'unpackF(words)', gl.RGBA32F))).toEqual(want.back);
  // The second pass of two iterations rounds the flux of the first in this way (ADR 0150).
  const values = 'texelFetch(values, ivec2(gl_FragCoord.xy), 0)';
  expect(readTarget(gl, run('vec4', `storedF(${values})`, gl.RGBA32F))).toEqual(want.back);
}, 120_000);
