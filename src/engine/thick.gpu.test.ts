// The rules of agents that share cells (params.ts SHARED_CELL_KEYS) on both backends, in Chromium with real GPU APIs
// (ADR 0010): the reach and the step on thick trail, the look ahead, the uneven steps and the limit of a crowd, each
// against the CPU copy (thick-reference.ts).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultSettings, defaultStrain, type Settings, type Strain } from '../model/params';
import { cellIndex } from './brush';
import { WebGl2Backend } from './gl/backend';
import { compile } from './gl/programs';
import { GlSim } from './gl/sim';
import { instance } from './instance';
import { AgentToolKind, trailSaturation, type AgentTool } from './pack';
import {
  crowdDeposit,
  packLanes,
  pointAhead,
  steerDraws,
  thickMove,
  thicknessOf,
  trailAt,
  type ThickMove,
  type TrailGrid,
} from './thick-reference';
import type { AgentState, Backend, Sim, Stroke } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

const ALIVE = 4;
/** What a sensor reads outside a closed arena and at a wall (BLOCKED in common.wgsl). */
const BLOCKED = -1e30;
/** No agent lives at the start, agents share cells, and nothing but the rules of a test moves them. */
const shared = (strains: Partial<Strain>[], patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  collisions: false,
  layout: 'empty',
  boundary: 'wrap',
  stepOrder: 'move-first',
  trailSaturation: 0,
  shrink: 0,
  seed: 7,
  strains: strains.map((st, i) => ({ ...defaultStrain(i, strains.length), ...st })),
  ...patch,
});

/** A random number generator for the layouts of the tests. */
function random(seed: number) {
  let r = seed >>> 0;
  return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
}

/** A trail map with `fill` in every lane; `set` writes lane s of the cell (x, y). */
function trailMap(w: number, h: number, fill = 0) {
  const trail = new Float32Array(w * h * 4).fill(fill);
  return { trail, set: (x: number, y: number, s: number, v: number) => (trail[(y * w + x) * 4 + s] = v) };
}

const wrapped = (d: number, n: number) => d - n * Math.round(d / n);
/** The angle between two headings. */
const between = (a: number, b: number) => Math.abs(wrapped(a - b, 2 * Math.PI));
/**
 * The bound for the error of a direction on a GPU, per cell of the way. SwiftShader (CI) takes sine and cosine less
 * exactly than Metal: its cosine is up to 0.00019 off, and its agents end up to 0.00019 cells per cell of the step
 * beside the CPU copy (2026-12-21). WGSL allows 0.00049.
 */
const DIR_ERROR = 2.5e-4;
/**
 * Whether a point lies so near a cell edge that the rounding of a GPU can put it into the next cell. The margin holds
 * the error of a direction (DIR_ERROR) over 30 cells, more than the reach of every sensor that compare() checks.
 */
const nearEdge = (x: number, y: number) =>
  Math.min(x - Math.floor(x), Math.ceil(x) - x, y - Math.floor(y), Math.ceil(y) - y) < 30 * DIR_ERROR;

// Up to 11 s for one test on SwiftShader on an M3 Pro, about 44 s in CI: under a quarter of 180 s (ADR 0010).
const LIMIT = { timeout: 180_000 };

describe.each(Object.entries(BACKENDS))('the rules of shared cells on %s', LIMIT, (kind, create) => {
  let backend: Backend;
  const live: Sim[] = [];

  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
    // The passes compile here, under a long timeout (territory.gpu.test.ts).
    const sim = await backend.createSim(shared([{ stepAdd: 1, crowdLimit: 4 }]), 16, 16, 16);
    sim.run(2);
    await sim.finish();
    sim.destroy();
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
  });

  async function make(settings: Settings, w: number, h: number, agents: number) {
    const sim = await backend.createSim(settings, w, h, agents);
    live.push(sim);
    return sim;
  }

  /** Runs `f`; a validation error of WebGPU fails the test. */
  async function valid<T>(f: () => T | Promise<T>): Promise<T> {
    const device = kind === 'webgpu' ? instance(backend, WebGpuBackend).gpu.device : undefined;
    device?.pushErrorScope('validation');
    const v = await f();
    expect((await device?.popErrorScope())?.message).toBeUndefined();
    return v;
  }

  /**
   * One step of agents on a trail: the state after it. The first step after a reset senses nothing (ADR 0027), so it
   * runs before, while no agent lives. The step of the agents is then step 1.
   */
  async function step(
    s: Settings,
    [w, h]: readonly [number, number],
    trail: Float32Array,
    agents: AgentState[],
    prepare: (sim: Sim) => void = () => undefined,
    tool?: AgentTool,
  ) {
    const sim = await make(s, w, h, agents.length);
    prepare(sim);
    await valid(() => {
      sim.run(1);
      sim.writeTrail(trail);
      agents.forEach((a, i) => {
        sim.writeAgent(i, a);
      });
      sim.run(1, tool);
    });
    return { sim, after: await sim.readAgents() };
  }

  const TRAILS = [0, 8, 16, 32, 64];
  /** The step of an agent without a turn on each of TRAILS: 0.5 + 4 · min(T / 32, 1). */
  const STEPS = [0.5, 1.5, 2.5, 4.5, 4.5];
  // All three sensors lie at one point, so no agent turns.
  const straight: Partial<Strain> = {
    sensorAngle: 0,
    randomTurn: 0,
    stepSize: 0.5,
    stepAdd: 4,
    thickTrail: 32,
    lookAhead: 0,
  };

  it.each([
    ['one strain', 0, {}],
    ['strain B', 1, {}],
    ['the flow in the tubes', 1, { flow: true }],
    ['saturated sensors', 0, { trailSaturation: 5 }],
    ['sensing first', 0, { stepOrder: 'sense-first' }],
  ] as [string, number, Partial<Settings>][])(
    'make the step longer by the share of the strain’s own trail in its own cell (%s)',
    async (_, s, patch) => {
      const [w, h] = [64, 32];
      // The other lanes hold much trail, and the cells ahead hold none.
      const map = trailMap(w, h);
      const agents = TRAILS.map((t, i) => {
        const [x, y] = [10, 3 + 5 * i];
        for (let k = 0; k < 4; k++) map.set(x, y, k, k === s ? t : 1000);
        return { x: x + 0.5, y: y + 0.5, heading: 0, bits: ALIVE | s };
      });
      const settings = shared([straight, straight], patch);
      const { after } = await step(settings, [w, h], map.trail, agents, (sim) => {
        if (!settings.flow) return;
        // A cell with a flow memory of 1 starves no agent.
        for (const k of [0, 1])
          sim.writeFlow(
            Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 < 2 ? 1 : 0)),
            k,
          );
      });
      after.forEach((a, i) => {
        expect(a.x - 10.5, `trail ${TRAILS[i]}`).toBeCloseTo(STEPS[i] ?? 0, 5);
        expect(a.y).toBeCloseTo(3.5 + 5 * i, 5);
        expect(a.heading).toBe(0);
      });
    },
  );

  it('read the trail Look ahead cells ahead, across the seam, over a wall, and 0 outside a closed arena', async () => {
    const [w, h] = [64, 32];
    const map = trailMap(w, h);
    // Each agent looks 6 cells ahead along the row. Its own cell holds thick trail in the rows 11 and up.
    const at = (x: number, y: number) => ({ x: x + 0.5, y: y + 0.5, heading: 0, bits: ALIVE });
    map.set(16, 2, 0, 16); // thick by half ahead
    map.set(1, 5, 0, 16); // ahead of (59, 5) across the seam
    map.set(26, 8, 0, 16); // behind the wall
    map.set(10, 11, 0, 1000); // in the own cell only
    const s = shared([{ ...straight, lookAhead: 6 }]);
    const wall: Stroke = { kind: 'wall', from: [24.5, 8.5], to: [24.5, 8.5], radius: 0.6 };
    const { after } = await step(s, [w, h], map.trail, [at(10, 2), at(59, 5), at(20, 8), at(10, 11)], (sim) => {
      sim.paint([wall]);
    });
    expect(after.map((a, i) => a.x - ([10.5, 59.5, 20.5, 10.5][i] ?? 0)).map((d) => Math.round(d * 1e4) / 1e4)).toEqual(
      [2.5, 2.5, 2.5, 0.5],
    );
    // In a box the point ahead of (59, 5) is outside: the agent takes the Step size on any trail.
    map.set(59, 5, 0, 1000);
    const box = await step({ ...s, boundary: 'box' }, [w, h], map.trail, [at(59, 5), at(10, 2)]);
    expect(box.after.map((a) => Math.round(a.x * 1e4) / 1e4)).toEqual([60, 13]);
  });

  interface Compared {
    /** The agents that the test compares, with what the CPU copy gives for each. */
    checked: number;
    /** Those that turn otherwise with the sensors at the plain Sensor distance. */
    turned: number;
    /** Those whose turn gave them another k for the step than the old heading gives. */
    looked: number;
    /** Those whose step ends at the limit of 8 cells. */
    capped: number;
    moves: ThickMove[];
  }

  /**
   * Compares one step of random agents on a random trail with the CPU copy. It leaves out agents that a rounding of
   * the GPU can decide: a point near a cell edge, or two sensors that read almost the same. `skip`: agents near a wall.
   */
  function compare(
    s: Settings,
    [w, h]: readonly [number, number],
    trail: Float32Array,
    before: AgentState[],
    after: AgentState[],
    skip: (a: AgentState, reach: number) => boolean = () => false,
  ): Compared {
    const g: TrailGrid = { w, h, boundary: s.boundary, trail };
    const lanes = s.strains.map((_, i) => packLanes(s, i));
    const K = trailSaturation(s);
    const out: Compared = { checked: 0, turned: 0, looked: 0, capped: 0, moves: [] };
    before.forEach((a, id) => {
      const strain = a.bits & 3;
      const [b, p, st] = [after[id], lanes[strain], s.strains[strain]];
      if (!b || !p || !st || !(b.bits & ALIVE)) return;
      const points: [number, number][] = [];
      const reads: number[] = [];
      const outside = (x: number, y: number) => cellIndex(Math.floor(x), Math.floor(y), w, h, s.boundary) < 0;
      const sense = (x: number, y: number) => {
        points.push([x, y]);
        let v = 0;
        for (let k = 0; k < s.strains.length; k++) {
          const t = trailAt(g, x, y, k);
          v += (K > 0 ? t / (1 + t / K) : t) * (st.attraction[k] ?? 0);
        }
        reads.push(outside(x, y) ? BLOCKED : v);
        return reads.at(-1) ?? 0;
      };
      const m = thickMove(g, p, strain, a, steerDraws(id, 1, s.seed), sense);
      points.push(pointAhead(a.x, a.y, a.heading, p.lookAhead), pointAhead(a.x, a.y, m.heading, p.lookAhead));
      if (points.some(([x, y]) => nearEdge(x, y)) || skip(a, Math.max(m.offset ?? 0, m.step))) return;
      const [f = 0, l = 0, r = 0] = reads;
      const close = (x: number, y: number) => x !== y && Math.abs(x - y) < 1e-4 * Math.max(1, Math.abs(x), Math.abs(y));
      if (close(f, l) || close(f, r) || close(l, r)) return;
      // A move out of a closed arena is blocked: the agent stays and turns by a stream of its own.
      if (outside(m.x, m.y)) {
        expect([b.x, b.y], `agent ${id} at the edge`).toEqual([a.x, a.y]);
        return;
      }
      out.checked++;
      out.moves.push(m);
      if (m.step === 8) out.capped++;
      const plain = thickMove(g, { ...p, sensorAdd: 0 }, strain, a, steerDraws(id, 1, s.seed), sense);
      if (between(plain.heading, m.heading) > 1e-3) out.turned++;
      const k = (heading: number) => thicknessOf(g, p, strain, a.x, a.y, heading);
      if (Math.abs(k(a.heading) - k(m.heading)) > 0.01) out.looked++;
      expect(between(b.heading, m.heading), `the heading of agent ${id}`).toBeLessThan(1e-4);
      const error = DIR_ERROR * (1 + m.step);
      expect(Math.abs(wrapped(b.x - m.x, w)), `x of agent ${id}`).toBeLessThan(error);
      expect(Math.abs(wrapped(b.y - m.y, h)), `y of agent ${id}`).toBeLessThan(error);
    });
    return out;
  }

  /** Two strains that weigh both trails, with other numbers for every rule. */
  const RIVALS: Partial<Strain>[] = [
    {
      ...{ sensorAngle: 40, rotationAngle: 30, sensorOffset: 3, stepSize: 0.7, randomTurn: 0.2 },
      ...{ sensorAdd: 18, stepAdd: 3, thickTrail: 900, lookAhead: 5, stepNoise: 0.5, attraction: [1, 0.6, 0, 0] },
    },
    {
      ...{ sensorAngle: 60, rotationAngle: 50, sensorOffset: 5, stepSize: 1.2, randomTurn: 0.05 },
      ...{ sensorAdd: 9, stepAdd: 5.5, thickTrail: 500, lookAhead: 2.5, stepNoise: 1, attraction: [-0.5, 1, 0, 0] },
    },
  ];
  /** RIVALS and two more: every strain has numbers of its own for every rule, and weighs every trail. */
  const FOUR: Partial<Strain>[] = [
    ...RIVALS.map((st, i) => ({
      ...st,
      attraction: i ? [-0.5, 1, 0.2, -0.3] : [1, 0.6, -0.4, 0.3],
      crowdLimit: 3 - i,
    })),
    {
      ...{ sensorAngle: 30, rotationAngle: 40, sensorOffset: 2, stepSize: 0.5, randomTurn: 0.1, crowdLimit: 0 },
      ...{ sensorAdd: 24, stepAdd: 2, thickTrail: 300, lookAhead: 7, stepNoise: 0.25, attraction: [0.4, -0.6, 1, 0.5] },
    },
    {
      ...{ sensorAngle: 75, rotationAngle: 20, sensorOffset: 7, stepSize: 1.5, randomTurn: 0.15, crowdLimit: 1 },
      ...{
        sensorAdd: 12,
        stepAdd: 4.5,
        thickTrail: 700,
        lookAhead: 1,
        stepNoise: 0.75,
        attraction: [-0.2, 0.7, 0.3, 1],
      },
    },
  ];
  /** The first `strains` lanes hold trail. */
  const randomTrail = (w: number, h: number, rnd: () => number, strains = 2) =>
    Float32Array.from({ length: w * h * 4 }, (_, i) => (i % 4 < strains ? Math.fround(1 + 2000 * rnd() ** 2) : 0));
  const randomAgents = (n: number, w: number, h: number, rnd: () => number, strains = 2): AgentState[] =>
    Array.from({ length: n }, (_, i) => ({
      x: Math.fround(rnd() * w * 0.999),
      y: Math.fround(rnd() * h * 0.999),
      heading: Math.fround(rnd() * 2 * Math.PI),
      bits: ALIVE | (i % strains),
    }));

  const wall = { x: 30, y: 30, r: 2 };
  it.each([
    ['as it is', {}, false, RIVALS],
    ['with walls', {}, true, RIVALS],
    ['with saturated sensors', { trailSaturation: 120 }, false, RIVALS],
    ['with saturated sensors and walls', { trailSaturation: 120 }, true, RIVALS],
    ['in a box', { boundary: 'box' }, false, RIVALS],
    // The trail map holds trail in the corners too, outside the dish.
    ['in the dish', { boundary: 'dish' }, false, RIVALS],
    ['with four strains', {}, false, FOUR],
    ['sensing first', { stepOrder: 'sense-first' }, false, RIVALS],
  ] as [string, Partial<Settings>, boolean, Partial<Strain>[]][])(
    'turn and move every agent as the CPU copy does, %s',
    async (_, patch, walls, strains) => {
      const size = [72, 64] as const;
      const rnd = random(99);
      const trail = randomTrail(...size, rnd, strains.length);
      let agents = randomAgents(patch.boundary === 'dish' ? 800 : 500, ...size, rnd, strains.length);
      // An agent outside the dish does not move.
      if (patch.boundary === 'dish')
        agents = agents.filter((a) => cellIndex(Math.floor(a.x), Math.floor(a.y), ...size, 'dish') >= 0);
      const s = shared(strains, patch);
      const { after } = await step(s, size, trail, agents, (sim) => {
        if (walls) sim.paint([{ kind: 'wall', from: [wall.x, wall.y], to: [wall.x, wall.y], radius: wall.r }]);
      });
      const near = (a: AgentState, reach: number) =>
        Math.hypot(wrapped(a.x - wall.x, size[0]), wrapped(a.y - wall.y, size[1])) < wall.r + reach + 2;
      const seen = compare(s, size, trail, agents, after, walls ? near : undefined);
      expect(seen.checked, 'checked').toBeGreaterThan(250);
      expect(seen.turned, 'turned by the extra sensor distance').toBeGreaterThan(20);
      expect(seen.looked, 'looked ahead after a turn').toBeGreaterThan(50);
      // The noise gives almost every agent a step of its own below the limit of 8 cells.
      const steps = seen.moves.map((m) => m.step).filter((d) => d < 8);
      expect(new Set(steps).size).toBeGreaterThan(0.9 * steps.length);
    },
  );

  // A tool puts an agent into a cell instead of its move, and such an agent leaves no trail (model.md, section 7.2).
  it.each([
    ['the Cut tool', AgentToolKind.cut],
    ['the inoculate tool', AgentToolKind.inoculate],
  ] as const)('let %s place agents without a deposit, and move and count the others', async (_, kind_) => {
    const size = [72, 64] as const;
    const [w, h] = size;
    const rnd = random(17);
    const trail = randomTrail(...size, rnd, 4).map((v) => v / 50);
    const tool: AgentTool = { kind: kind_, x: 20.5, y: 18.5, radius: 9, strain: 2, revive: 1 };
    const cut = kind_ === AgentToolKind.cut;
    const held = (x: number, y: number) => Math.hypot(wrapped(x - tool.x, w), wrapped(y - tool.y, h)) < tool.radius;
    // The agents stand in a part of the grid, so that many cells get a crowd. Every fifth is dead for the inoculation.
    const agents = randomAgents(3000, 28, 26, rnd, 4).map((a, i) => (cut || i % 5 ? a : { ...a, bits: a.bits & 3 }));
    const s = shared(FOUR, { diffusion: 0 });
    const { sim, after } = await step(s, size, trail, agents, undefined, tool);
    const placed = (a: AgentState) => (cut ? held(a.x, a.y) : !(a.bits & ALIVE));
    expect(compare(s, size, trail, agents, after, placed).checked).toBeGreaterThan(1500);
    const counts = new Float64Array(w * h * 4);
    const count = (i: number) => (counts[i] = (counts[i] ?? 0) + 1);
    let put = 0;
    after.forEach((b, i) => {
      const a = agents[i];
      if (!a || !(b.bits & ALIVE)) return;
      if (!placed(a)) count(cellIndex(Math.floor(b.x), Math.floor(b.y), w, h, 'wrap') * 4 + (b.bits & 3));
      else {
        put++;
        expect(held(b.x, b.y), `agent ${i}`).toBe(!cut);
      }
    });
    expect(put).toBeGreaterThan(cut ? 400 : 100);
    // Crowds above the limit of each strain that has one.
    for (const [k, st] of s.strains.entries())
      expect(counts.filter((n, i) => i % 4 === k && n > st.crowdLimit).length, `strain ${k}`).toBeGreaterThan(5);
    // The wound of a cut holds no trail. Elsewhere the old trail decays, and the agents that moved add theirs.
    const lanes = s.strains.map((_, k) => packLanes(s, k));
    const want = counts.map((n, i) => {
      const [c, k] = [i >> 2, i % 4];
      const [p, st] = [lanes[k], s.strains[k]];
      if (!p || !st || (cut && held((c % w) + 0.5, Math.floor(c / w) + 0.5))) return 0;
      return (trail[i] ?? 0) * (1 - st.decay) + crowdDeposit(p, n);
    });
    expect(error(await sim.readTrail(), want)).toBeLessThan(1e-5);
  });

  it('starve agents by the flow in the tubes, and move the others as the CPU copy does', async () => {
    const size = [72, 64] as const;
    const rnd = random(5);
    const trail = randomTrail(...size, rnd);
    const agents = randomAgents(2000, ...size, rnd);
    const s = shared(RIVALS, { flow: true });
    // The left half holds a flow memory of 1, the right half none: there about 2 % of the agents die in a step, and a
    // dead agent can come to life on the left half in the same step. So the test compares the agents of the left half.
    const memory = Float32Array.from({ length: size[0] * size[1] * 4 }, (_, i) =>
      i % 4 < 2 && (i >> 2) % size[0] < size[0] / 2 ? 1 : 0,
    );
    const { after } = await step(s, size, trail, agents, (sim) => {
      for (const k of [0, 1]) sim.writeFlow(memory, k);
    });
    const dead = agents.filter((_, i) => !((after[i]?.bits ?? 0) & ALIVE));
    expect(dead.length).toBeGreaterThan(5);
    expect(dead.length).toBeLessThan(60);
    const right = (a: AgentState) => a.x >= size[0] / 2;
    expect(dead.every(right)).toBe(true);
    expect(compare(s, size, trail, agents, after, right).checked).toBeGreaterThan(600);
  });

  it('make a step at most 8 cells long, also after the noise', async () => {
    const size = [72, 64] as const;
    const rnd = random(3);
    const trail = randomTrail(...size, rnd);
    const agents = randomAgents(400, ...size, rnd);
    const s = shared([
      { ...RIVALS[0], stepSize: 6, stepAdd: 6, stepNoise: 0.5 },
      { ...RIVALS[1], stepSize: 7, stepAdd: 0, stepNoise: 1, sensorAdd: 0 },
    ]);
    const { after } = await step(s, size, trail, agents);
    const seen = compare(s, size, trail, agents, after);
    expect(seen.checked).toBeGreaterThan(200);
    expect(seen.capped).toBeGreaterThan(50);
    expect(seen.capped).toBeLessThan(seen.checked - 50);
    // Uneven steps are a rule of their own: they run without an extra distance and an extra step.
    const noise = shared([{ ...RIVALS[0], sensorAdd: 0, stepAdd: 0 }, defaultStrain(1, 2)]);
    const alone = await step(noise, size, trail, agents);
    expect(compare(noise, size, trail, agents, alone.after).checked).toBeGreaterThan(200);
  });

  // The limits of the sums (thickAdds()), and the walks to a wall that reach as far.
  it('sense at most 64 cells away, and a wall on the way blocks the sensor', async () => {
    const [w, h] = [80, 160];
    const map = trailMap(w, h);
    map.set(20, 20, 0, 1000); // the own cell of the agent, for k = 1
    map.set(20, 84, 0, 50); // 64 cells to the right of its heading
    const agent = { x: 20.5, y: 20.5, heading: 0, bits: ALIVE };
    const s = shared([
      { sensorAngle: 90, rotationAngle: 45, sensorOffset: 60, sensorAdd: 60, stepSize: 0, thickTrail: 40 },
    ]);
    const open = await step(s, [w, h], map.trail, [agent]);
    expect(open.after[0]?.heading).toBeCloseTo(Math.PI / 4, 5);
    // The sensor behind the wall reads less than the two that see bare ground, so the agent turns to the left.
    const block: Stroke = { kind: 'wall', from: [16, 50.5], to: [25, 50.5], radius: 0.5 };
    const shut = await step(s, [w, h], map.trail, [agent], (sim) => {
      sim.paint([block]);
    });
    const env = await shut.sim.readEnv();
    const rows = Array.from({ length: h }, (_, y) => y).filter((y) => (env[(y * w + 20) * 4] ?? 0) >= 128);
    expect(rows, 'a wall one cell thick').toEqual([50]);
    expect(between(shut.after[0]?.heading ?? 0, -Math.PI / 4)).toBeLessThan(1e-5);
  });

  it('move at most 8 cells on thick trail, and never over a wall one cell thick', async () => {
    const [w, h] = [64, 32];
    const map = trailMap(w, h, 1000);
    const s = shared([{ ...straight, stepSize: 6, stepAdd: 6 }]);
    const at = (x: number, y: number) => ({ x: x + 0.5, y: y + 0.5, heading: 0, bits: ALIVE });
    const { sim, after } = await step(s, [w, h], map.trail, [at(10, 5), at(10, 20)], (sim) => {
      sim.paint([{ kind: 'wall', from: [14.5, 16], to: [14.5, 25], radius: 0.5 }]);
    });
    const env = await sim.readEnv();
    const columns = Array.from({ length: w }, (_, x) => x).filter((x) => (env[(20 * w + x) * 4] ?? 0) >= 128);
    expect(columns, 'a wall one cell thick').toEqual([14]);
    expect(after[0]?.x).toBeCloseTo(18.5, 5);
    // Blocked: it stays and turns to a random direction.
    expect([after[1]?.x, after[1]?.y]).toEqual([10.5, 20.5]);
  });

  // Four strains with their own limits, and in every cell another number of agents of each. The agents stand still, so
  // the numbers are the ones of the test. 300 is above what 8 bits hold.
  const LIMITS = [0, 1, 64, 4];
  const CROWDS = [
    [2, 9, 100, 64],
    [9, 100, 2, 1],
    [1, 1, 1, 1],
    [30, 2, 9, 9],
    [0, 4, 64, 0],
    [64, 0, 300, 2],
  ];
  const PLACES = CROWDS.map((_, i) => ({ x: 4 + 8 * (i % 3), y: 6 + 12 * Math.floor(i / 3) }));
  const crowdAgents = () =>
    CROWDS.flatMap((crowd, i) =>
      crowd.flatMap((n, s) =>
        Array.from({ length: n }, () => ({
          x: (PLACES[i]?.x ?? 0) + 0.5,
          y: (PLACES[i]?.y ?? 0) + 0.5,
          heading: 0,
          bits: ALIVE | s,
        })),
      ),
    );
  const crowdSettings = (limits: readonly number[], patch: Partial<Settings> = {}) =>
    shared(
      limits.map((crowdLimit, i) => ({ crowdLimit, sensorAngle: 0, stepSize: 0, deposit: 3 + i, decay: 0.25 })),
      patch,
    );
  const CROWD_GRID = [24, 24] as const;

  /** The trail after a step on bare ground: the deposits, and sensing first the means and the decay after them. */
  function crowdTrail(s: Settings) {
    const [w, h] = CROWD_GRID;
    let map = new Float64Array(w * h * 4);
    CROWDS.forEach((crowd, i) => {
      crowd.forEach((n, k) => {
        const { x, y } = PLACES[i] ?? { x: 0, y: 0 };
        map[(y * w + x) * 4 + k] = crowdDeposit(packLanes(s, k), n);
      });
    });
    if (s.stepOrder === 'move-first') return map;
    for (let pass = 0; pass < s.diffusion; pass++) {
      const next = new Float64Array(map.length);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let k = 0; k < 4; k++)
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const c = (((y + dy + h) % h) * w + ((x + dx + w) % w)) * 4 + k;
                next[(y * w + x) * 4 + k] = (next[(y * w + x) * 4 + k] ?? 0) + (map[c] ?? 0) / 9;
              }
      map = next;
    }
    return map.map((v, i) => v * (1 - (s.strains[i % 4]?.decay ?? 0)));
  }

  /** The largest relative error of a trail map; a value that must be 0 counts as it is. */
  const error = (got: Float32Array, want: Float64Array) =>
    want.reduce((max, v, i) => Math.max(max, Math.abs((got[i] ?? 0) - v) / (v || 1)), 0);

  it.each(
    (['move-first', 'sense-first'] as const).flatMap((stepOrder) =>
      [0, 1, 2].flatMap((diffusion) => [false, true].map((coveredFood) => ({ stepOrder, diffusion, coveredFood }))),
    ),
  )(
    'lay the root of the agents of each strain in a cell, up to its limit ($stepOrder, $diffusion passes, covered food $coveredFood)',
    async (patch) => {
      const [w, h] = CROWD_GRID;
      const s = crowdSettings(LIMITS, { ...patch, coveredFoodFactor: 0.25 });
      const none = trailMap(w, h).trail;
      const food = (sim: Sim) => {
        sim.paint([{ kind: 'food', from: [4.5, 6.5], to: [16.5, 6.5], radius: 2 }]);
      };
      const { sim, after } = await step(s, CROWD_GRID, none, crowdAgents(), food);
      expect(after.every((a) => a.bits & ALIVE && a.x % 1 === 0.5)).toBe(true);
      const trail = await sim.readTrail();
      const want = crowdTrail(s);
      expect(error(trail, want)).toBeLessThan(patch.stepOrder === 'move-first' ? 1e-6 : 1e-5);
      // Up to one agent, and without a limit, the deposit is the one of the code before, bit for bit.
      if (patch.stepOrder === 'move-first')
        CROWDS.forEach((crowd, i) => {
          crowd.forEach((n, k) => {
            const { x, y } = PLACES[i] ?? { x: 0, y: 0 };
            if (n <= 1 || LIMITS[k] === 0) expect(trail[(y * w + x) * 4 + k], `${n} agents`).toBe(n * (3 + k));
          });
        });
      // The limit changes no scent. Without a limit on any strain every agent lays its deposit.
      const off = crowdSettings([0, 0, 0, 0], { ...patch, coveredFoodFactor: 0.25 });
      const plain = await step(off, CROWD_GRID, none, crowdAgents(), food);
      expect(error(await plain.sim.readTrail(), crowdTrail(off))).toBeLessThan(1e-5);
      const scent = await sim.readScent();
      expect(scent.some((v) => v > 0)).toBe(true);
      expect(scent).toEqual(await plain.sim.readScent());
    },
  );

  it.runIf(kind === 'webgl2')('follow the CPU copy on WebGL2 without float blending', async () => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl?.getExtension('EXT_color_buffer_float')) throw new Error('WebGL2 with float render targets needed');
    const programs = compile(gl);
    const start = (s: Settings, [w, h]: readonly [number, number], trail: Float32Array, agents: AgentState[]) => {
      const sim = new GlSim(gl, programs, s, w, h, agents.length, false);
      live.push(sim);
      sim.run(1);
      sim.writeTrail(trail);
      agents.forEach((a, i) => {
        sim.writeAgent(i, a);
      });
      sim.run(1);
      return sim;
    };
    // The panels count exactly, also above 255. The trail holds half floats: 11 bits.
    const s = crowdSettings(LIMITS, { diffusion: 2 });
    const crowds = start(s, CROWD_GRID, trailMap(...CROWD_GRID).trail, crowdAgents());
    expect(error(await crowds.readTrail(), crowdTrail(s))).toBeLessThan(1e-3);
    // Whole numbers up to 2,048 are exact in a half float.
    const size = [72, 64] as const;
    const rnd = random(99);
    const trail = randomTrail(...size, rnd).map(Math.floor);
    const agents = randomAgents(500, ...size, rnd);
    const moved = start(shared(RIVALS), size, trail, agents);
    expect(compare(shared(RIVALS), size, trail, agents, await moved.readAgents()).checked).toBeGreaterThan(250);
  });

  const state = async (sim: Sim) => ({ agents: await sim.readAgents(), trail: Array.from(await sim.readTrail()) });

  // The settings of a scene keep their values under a switch to One agent per cell, and a link can bring them past
  // sanitize(): the engine then runs none of the rules (params.ts sharesCells()).
  it.each([
    ['with One agent per cell', { collisions: true }],
    // Here the passes without the gate are not those of the flow, so this case also fails on WebGPU without it.
    ['with One agent per cell and the flow in the tubes', { collisions: true, flow: true }],
    ['in the Jones model', { model: 'jones' }],
  ] as [string, Partial<Settings>][])('change no byte %s', async (_, patch) => {
    const run = async (rules: Partial<Strain>) => {
      const strains = [0, 1].map((i) => ({ ...defaultStrain(i, 2), ...rules }));
      const s = { ...shared(strains, patch), layout: 'sectors' as const, density: 0.4 };
      const sim = await make(s, 64, 48, 1200);
      await valid(() => {
        sim.run(12);
      });
      return state(sim);
    };
    const all = { sensorAdd: 20, stepAdd: 3, thickTrail: 5, lookAhead: 4, stepNoise: 0.5, crowdLimit: 2 };
    expect(await run(all)).toEqual(await run({}));
  });

  it('act from the next step on after a move of a slider, and stop as well', async () => {
    const s = shared([{ sensorAngle: 0, stepSize: 0.5, deposit: 5, decay: 0.1 }]);
    const sim = await make(s, 64, 16, 9);
    const at = { x: 8.5, y: 8.5, heading: 0, bits: ALIVE };
    const place = () => {
      for (let i = 0; i < 9; i++) sim.writeAgent(i, at);
      sim.writeTrail(trailMap(64, 16, 100).trail);
    };
    const with_ = (patch: Partial<Strain>) => ({ ...s, strains: s.strains.map((st) => ({ ...st, ...patch })) });
    // Every pair of the textures and buffers that a step takes in turn has held the groups of the plain pass before.
    await valid(() => {
      sim.run(5);
    });
    const now = async (settings: Settings) => {
      sim.update(settings);
      place();
      await valid(() => {
        sim.run(1);
      });
      const { agents, trail } = await state(sim);
      return [agents[0]?.x, trail[(8 * 64 + Math.floor(agents[0]?.x ?? 0)) * 4]];
    };
    // The step first adds the diffused trail of 100, less the decay.
    const close = (got: (number | undefined)[], [x, t]: [number, number]) => {
      expect(got[0]).toBeCloseTo(x, 5);
      expect(got[1]).toBeCloseTo(t, 3);
    };
    for (let k = 0; k < 2; k++) {
      close(await now(s), [9, 90 + 45]);
      close(await now(with_({ stepAdd: 3 })), [12, 90 + 45]);
      close(await now(with_({ stepAdd: 3, crowdLimit: 4 })), [12, 90 + 10]);
      close(await now(with_({ crowdLimit: 100 })), [9, 90 + 15]);
      expect((await now(with_({ stepNoise: 1 })))[0]).not.toBeCloseTo(9, 3);
    }
  });

  // Sim.prepare() asks for the passes that encodeStep() takes (ADR 0105), and for no agent pass beside them.
  it.each([
    ['alone', {}, false],
    ['with the flow, walls, saturated sensors and covered food', { flow: true, trailSaturation: 50 }, true],
  ] as [string, Partial<Settings>, boolean][])(
    'are built before the first step, %s',
    async (_, patch, more) => {
      // A backend of its own: it has built nothing yet.
      const canvas = document.createElement('canvas');
      const own = await create(canvas);
      const s = shared([{ ...RIVALS[0], crowdLimit: 9 }], { ...patch, coveredFood: more, diffusion: 2 });
      const sim = await own.createSim(s, 32, 32, 40);
      if (more) sim.paint([{ kind: 'wall', from: [5, 5], to: [9, 9], radius: 1 }]);
      const built: string[] = [];
      if (own instanceof WebGpuBackend) {
        const { device } = own.gpu;
        const [now, later] = [
          device.createComputePipeline.bind(device),
          device.createComputePipelineAsync.bind(device),
        ];
        vi.spyOn(device, 'createComputePipeline').mockImplementation((d) => (built.push(entry(d)), now(d)));
        vi.spyOn(device, 'createComputePipelineAsync').mockImplementation((d) => (built.push(entry(d)), later(d)));
      } else {
        const gl = canvas.getContext('webgl2');
        if (!gl) throw new Error('no WebGL2 context');
        const source = gl.shaderSource.bind(gl);
        vi.spyOn(gl, 'shaderSource').mockImplementation((shader, code) => {
          // Only agents.frag reads the clearance. The sort reads the agents too (order.frag).
          if (code.includes('uniform sampler2D clearance;')) built.push('advance');
          else built.push(code.includes('#define CROWD 1') ? 'crowd' : 'other');
          source(shader, code);
        });
      }
      await sim.prepare?.();
      const ahead = built.length;
      expect(built.filter((b) => b === 'advance')).toEqual(['advance']);
      if (kind === 'webgl2') expect(built).toContain('crowd');
      sim.run(3);
      await sim.finish();
      expect(built.slice(ahead)).toEqual([]);
      vi.restoreAllMocks();
      sim.destroy();
      own.destroy();
    },
    // A fresh device builds every pass: on SwiftShader that is most of the time (prepare.gpu.test.ts).
    300_000,
  );
});

const entry = (d: GPUComputePipelineDescriptor) => d.compute.entryPoint ?? '';
