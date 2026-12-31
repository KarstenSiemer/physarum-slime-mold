// The joined rules of the body (ADR 0133) on both backends, in Chromium with real GPU APIs (ADR 0010): growth on the trail,
// the way back, and the slower starvation. joined-reference.ts is the CPU copy that this file compares with.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { WebGl2Backend } from './gl/backend';
import { program, readTarget, readUint4Target, target, textures, writeTarget } from './gl/gl';
import fluxGlsl from './gl/glsl/flux.glsl?raw';
import fullscreen from './gl/glsl/fullscreen.vert?raw';
import { bodyOf, JOINED, wallAge } from './joined';
import {
  armAt,
  arrived,
  closedTo,
  hopHome,
  joinedStep,
  laysTrail,
  leads,
  movedOn,
  smellAt,
  stopped,
  wallAt,
  type JoinedGround,
} from './joined-reference';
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
import { AgentToolKind } from './pack';
import { readBuffer } from './readback';
import fluxWgsl from './shaders/flux.wgsl?raw';
import { flowSites, type FoodStroke } from './sites';
import { smellOf, supplyIn, supplyLoss } from './supply';
import { plasmLevels } from './slime';
import {
  DIR_ERROR,
  nearEdge,
  packLanes,
  pointAhead,
  steerDraws,
  thicknessOf,
  thickMove,
  thickOffset,
  trailAt,
  type TrailGrid,
} from './thick-reference';
import type { AgentState, Backend, Sim, Stroke } from './types';
import { WebGpuBackend } from './webgpu';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};
const ALIVE = 4;
const [W, H] = [64, 48];
const CELLS = W * H;

const scene = (patch: Partial<Settings> = {}): Settings => ({
  ...defaultSettings(),
  model: 'extended',
  boundary: 'wrap',
  layout: 'mixed',
  collisions: false,
  flow: true,
  supplyReach: 300,
  trailGrowth: 0.02,
  slimeLife: 0,
  seed: 7,
  // Half of the agents each. The second strain lays more trail, so its low level of a tube is another one.
  strains: [defaultStrain(0, 2), { ...defaultStrain(1, 2), deposit: 12 }],
  ...patch,
});
const random = (seed: number) => {
  let r = seed;
  return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
};
const alive = (a: AgentState | undefined) => a !== undefined && (a.bits & ALIVE) !== 0;

describe.each(Object.entries(BACKENDS))('the joined rules on %s (ADR 0133)', (kind, create) => {
  let backend: Backend;
  const live: Sim[] = [];
  beforeAll(async () => {
    backend = await create(document.createElement('canvas'));
  }, 600_000);
  afterEach(() => {
    for (const s of live.splice(0)) s.destroy();
  });
  afterAll(() => {
    backend.destroy();
  });
  async function make(s: Settings, n: number) {
    const sim = await backend.createSim(s, W, H, n);
    live.push(sim);
    return sim;
  }
  /** One flow memory for all cells: D, a tube or none, the lane of the supply, and the thickness of the tube (1 or more without it). */
  const memoryOf = (at: (c: number) => [number, number, number, number?]) => {
    const m = new Float32Array(CELLS * 4);
    for (let c = 0; c < CELLS; c++) {
      const [d, body, supply, thick] = at(c);
      m.set(
        [d, body, thick === undefined ? (body ? 1 : 0.02) : bodyOf(body) * (JOINED.base + d) * thick, supply],
        c * 4,
      );
    }
    return m;
  };

  it('computes a step of the dead and of the starved agents as the CPU copy', async () => {
    const s = scene({ lightGrowth: 0.75 });
    const sim = await make(s, 3000);
    const rnd = random(3);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
    // Light on some cells, and food on others.
    const env = Uint8Array.from({ length: CELLS * 4 }, (_, i) =>
      i % 4 === 2 && rnd() < 0.3 ? Math.floor(rnd() * 256) : i % 4 === 1 && rnd() < 0.3 ? 255 : 0,
    );
    sim.writeEnv(env);
    // A half is dead, and a half of these is on its way back.
    const start = await sim.readAgents();
    for (let i = 0; i < 3000; i += 2) {
      const a = start[i];
      if (a) sim.writeAgent(i, { ...a, heading: i % 4 ? -1 : a.heading, bits: a.bits & ~ALIVE });
    }
    const low = plasmLevels(s);
    expect(new Set(start.map((a) => a.bits & 3))).toEqual(new Set([0, 1]));
    expect((low[1] ?? 0) / (low[0] ?? 1)).toBeGreaterThan(1.5);
    const seen = { starved: 0, grown: 0, home: 0, there: 0, onFood: 0, hopped: 0, waits: 0, reserve: 0 };
    for (let round = 0; round < 6; round++) {
      // Every level of D, tubes and none, a supply that changes from cell to cell with the smell of new food beside it (ADR
      // 0143), and trail from none to far too much.
      const memory = [0, 1].map(() =>
        memoryOf(() => [
          pick([0, 0.004, 0.0099, 0.0101, 0.05, 0.3, 0.9]),
          rnd() < 0.8 ? 1 : 0,
          Math.fround((rnd() < 0.3 ? -1 : rnd() < 0.2 ? -2 : Math.fround(-1 - rnd())) - 2 * pick([0, 0, 8, 1000])),
        ]),
      );
      const trail = new Float32Array(CELLS * 4);
      for (let i = 0; i < trail.length; i++)
        if (i % 4 < 2) trail[i] = (low[i % 4] ?? 0) * pick([0, 0.4, 0.5, 2, 17, 19]);
      for (const [strain, m] of memory.entries()) sim.writeFlow(m, strain);
      sim.writeTrail(trail);
      // Some more go on their way back in every round.
      for (const [i, a] of (await sim.readAgents()).entries())
        if (i % 6 === 1) sim.writeAgent(i, { ...a, heading: -1, bits: a.bits & ~ALIVE });
      const before = await sim.readAgents();
      const g: JoinedGround = {
        grid: { width: W, height: H, boundary: 'wrap', env },
        settings: s,
        step: sim.step,
        memory,
        trail,
      };
      sim.run(1);
      const [after, want] = [await sim.readAgents(), joinedStep(g, before)];
      for (const [i, w] of want.entries()) {
        const [a, b] = [after[i], before[i]];
        if (!a || !b) throw new Error(`no agent ${String(i)}`);
        const name = `agent ${String(i)} in step ${String(g.step)}`;
        if (!w) {
          expect(alive(a), name).toBe(true);
          continue;
        }
        expect([alive(a), a.x, a.y], name).toEqual([alive(w), expect.closeTo(w.x, 3), expect.closeTo(w.y, 3)]);
        expect(a.heading, name).toBeCloseTo(w.heading, 3);
        if (alive(b)) seen.starved++;
        if (alive(w) && !alive(b) && b.heading >= 0) seen.grown++;
        if (alive(w) && b.heading < 0) seen.there++;
        if (!alive(w) && w.heading < 0) seen.home++;
        // On food in a tube without flow, and where no way of 6 cells leads to more supply (ADR 0143).
        const d = memory[b.bits & 3]?.[(Math.floor(b.y) * W + Math.floor(b.x)) * 4] ?? 0;
        if (alive(w) && b.heading < 0 && d < JOINED.alive) seen.onFood++;
        const off = (v: number, n: number) => v - n * Math.round(v / n);
        const far = Math.hypot(off(w.x - b.x, W), off(w.y - b.y, H));
        if (!alive(w) && b.heading < 0 && w.heading < 0) seen.waits += Number(far === 0);
        if (!alive(w) && b.heading < 0 && far > 1 && far < 5) seen.hopped++;
        if (b.heading < 0 && !alive(w) && w.heading === 0) seen.reserve++;
      }
    }
    // Every branch of the rules ran.
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(20);
  }, 240_000);

  // The walls of the tubes (ADR 0143). Each agent moves with the heading that it has: in the first step of a run none turns.
  it('lets plasm into a starved tube and out of a thick one with their chances, and lays its trail, as the CPU copy', async () => {
    const s = scene({
      stepOrder: 'move-first',
      diffusion: 0,
      strains: [defaultStrain(0, 2), { ...defaultStrain(1, 2), stepSize: 2.2 }],
    });
    const rnd = random(5);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
    const seen = { shut: 0, entered: 0, bare: 0, out: 0, other: 0, held: 0, dry: 0, laid: 0, led: 0, away: 0, food: 0 };
    let left = 0;
    for (let round = 0; round < 5; round++) {
      const sim = await make(s, 3000);
      // In the middle of a cell and in one of 8 directions, so that the last bits of a sine move no agent to another cell.
      for (const [i, a] of (await sim.readAgents()).entries())
        sim.writeAgent(i, {
          ...a,
          x: Math.floor(rnd() * W) + 0.5,
          y: Math.floor(rnd() * H) + 0.5,
          heading: Math.fround((Math.floor(rnd() * 8) * Math.PI) / 4),
        });
      const memory = [0, 1].map(() =>
        memoryOf(() => {
          const D = pick([0, 0.004, 0.0099, 0.0101, 0.05, 0.3]);
          return [
            D,
            pick([0, 0.0499, 0.0501, 1, 1000.5]),
            // The smell of new food opens a closed tube for a step toward the food and along it (ADR 0143).
            -1.5 - 2 * pick([0, 0, 1, 499, 500, 1000]),
            // A tube on food conducts 4 times its body. It counts as thick, and its wall holds no more than that of a thick tube.
            pick([0.02, 0.09, 0.11, 0.2, 0.3, 0.6, 1, FLOW.food / (JOINED.base + D)]),
          ];
        }),
      );
      for (const [strain, m] of memory.entries()) sim.writeFlow(m, strain);
      sim.writeTrail(new Float32Array(CELLS * 4));
      /** The deposits of the step, in agents per cell and strain. */
      const laid = new Float32Array(CELLS * 4);
      const before = await sim.readAgents();
      const env = new Uint8Array(CELLS * 4);
      const grid: FlowGrid = { width: W, height: H, boundary: 'wrap', env };
      const g: JoinedGround = { grid, settings: s, step: 0, memory, trail: new Float32Array(CELLS * 4) };
      sim.run(1);
      const [after, dead] = [await sim.readAgents(), joinedStep(g, before)];
      for (const [i, b] of before.entries()) {
        const a = after[i];
        if (!a || dead[i]) continue; // starved in this step
        const w = movedOn(g, b, i);
        const name = `agent ${String(i)} of round ${String(round)}`;
        expect([alive(a), a.x, a.y], name).toEqual([true, expect.closeTo(w.x, 3), expect.closeTo(w.y, 3)]);
        expect(a.heading, name).toBeCloseTo(w.heading, 3);
        const step = s.strains[b.bits & 3]?.stepSize ?? 0;
        const to = [b.x + step * Math.cos(b.heading), b.y + step * Math.sin(b.heading)] as const;
        const cell = ((Math.floor(to[1]) + H) % H) * W + ((Math.floor(to[0]) + W) % W);
        const here = (Math.floor(b.y) * W + Math.floor(b.x)) * 4;
        const [own, other] = [memory[b.bits & 3], memory[1 - (b.bits & 3)]];
        const dry = (m: Float32Array | undefined, c: number) => (m?.[c] ?? 0) < JOINED.closed;
        const tube = (m: Float32Array | undefined, c: number) => (m?.[c + 1] ?? 0) >= FLOW.bodyLow;
        const stays = stopped(g, b, i, ...to);
        if (!stays) {
          const lays = laysTrail(g, b, i, ...to);
          seen[lays ? 'laid' : 'dry']++;
          if (lays) laid[cell * 4 + (b.bits & 3)] = (laid[cell * 4 + (b.bits & 3)] ?? 0) + 1;
        }
        if (wallAt(g, b, ...to) && !closedTo(g, b, ...to)) {
          if (stays) seen.held++;
          else left++;
        }
        const shut = !dry(own, here) && dry(own, cell * 4) && tube(own, cell * 4);
        if (shut && leads(g, b, ...to)) seen.led++;
        else if (shut && (own?.[cell * 4 + 3] ?? 0) < -3) seen.away++;
        // Steps from a food into its own tube that a wall as thick as the food conducts would hold.
        const most = (c: number) => bodyOf(own?.[c + 1] ?? 0) * (JOINED.base + (own?.[c] ?? 0));
        const onFood = tube(own, here) && tube(own, cell * 4) && (own?.[here + 2] ?? 0) > 2 * most(here);
        const less =
          (own?.[cell * 4 + 2] ?? 0) * most(here) < JOINED.holdShare * (own?.[here + 2] ?? 0) * most(cell * 4);
        if (onFood && less && !wallAt(g, b, ...to)) seen.food++;
        if (closedTo(g, b, ...to)) seen[stays ? 'shut' : 'entered']++;
        else if (dry(own, here) && tube(own, here)) seen.out++;
        else if (dry(own, cell * 4)) seen.bare++;
        else if (dry(other, cell * 4) && tube(other, cell * 4)) seen.other++;
      }
      // Without diffusion a cell holds the deposits of the step alone.
      const deposit = (k: number) => s.strains[k % 4]?.deposit ?? 0;
      expect(await sim.readTrail(), `trail of round ${String(round)}`).toEqual(laid.map((n, k) => n * deposit(k)));
    }
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(200);
    // 5 % of the steps out of a thick tube.
    expect(left).toBeGreaterThan(8);
  }, 240_000);

  // Living dish has agents that turn first, and that step farther on thick trail. The tube that counts is the one where the
  // step ends.
  it('asks the walls of the tubes where the step ends, for agents that turn and that step farther on thick trail', async () => {
    const s = scene({
      stepOrder: 'move-first',
      trailSaturation: 0,
      // The smell of new food counts as much as thick trail.
      foodStrength: 0.5,
      strains: [
        {
          ...defaultStrain(0, 2),
          ...{
            sensorAngle: 40,
            rotationAngle: 30,
            sensorOffset: 3,
            stepSize: 0.7,
            randomTurn: 0.2,
            attraction: [1, 0.6, 0, 0],
          },
          ...{ sensorAdd: 8, stepAdd: 3, thickTrail: 900, lookAhead: 5, stepNoise: 0.5 },
        },
        {
          ...defaultStrain(1, 2),
          ...{
            sensorAngle: 60,
            rotationAngle: 50,
            sensorOffset: 5,
            stepSize: 1.2,
            randomTurn: 0.05,
            attraction: [-0.5, 1, 0, 0],
          },
          // More than an old wall leaves (ADR 0143), and less in the other strain.
          ...{ sensorAdd: 26, stepAdd: 5.5, thickTrail: 500, lookAhead: 2.5, stepNoise: 1 },
        },
      ],
    });
    const rnd = random(11);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
    const sim = await make(s, 6000);
    // The first step of a run turns no agent.
    sim.run(1);
    const memory = [0, 1].map(() =>
      memoryOf(() => [
        pick([0, 0.0099, 0.0101, 0.3]),
        // The ticks of the wall: 0, 1, 250, 500, and in a new arm 501, 900, 1,000 and 1,001.
        pick([0, 0.0499, 0.0501, 1, 2.1, 501, 1000.5, 1001, 1003, 1003, 1500.5, 1800.5, 2001, 2003]),
        -1.5 - 2 * pick([0, 0, 300, 1000]),
        pick([0.05, 1]),
      ]),
    );
    for (const [strain, m] of memory.entries()) sim.writeFlow(m, strain);
    const trail = Float32Array.from({ length: CELLS * 4 }, (_, i) =>
      i % 4 < 2 ? Math.fround(1 + 2000 * rnd() ** 2) : 0,
    );
    sim.writeTrail(trail);
    for (let i = 0; i < 6000; i++)
      sim.writeAgent(i, {
        x: Math.fround(rnd() * W * 0.999),
        y: Math.fround(rnd() * H * 0.999),
        heading: Math.fround(rnd() * 2 * Math.PI),
        bits: ALIVE | (i % 2),
      });
    const before = await sim.readAgents();
    const grid: FlowGrid = { width: W, height: H, boundary: 'wrap', env: new Uint8Array(CELLS * 4) };
    const g: JoinedGround = { grid, settings: s, step: sim.step, memory, trail };
    sim.run(1);
    const [after, dead] = [await sim.readAgents(), joinedStep(g, before)];
    const map: TrailGrid = { w: W, h: H, boundary: 'wrap', trail };
    const lanes = s.strains.map((_, k) => packLanes(s, k));
    const off = (d: number, n: number) => Math.abs(d - n * Math.round(d / n));
    // `turned`, `longer`: agents for which the cell along the old heading, or at the plain Step size, gives the other answer.
    // `nearer`: agents that turn another way because the wall of their tube is old (ADR 0143). `smelled`: because they smell new
    // food. `unsmelled`: agents with a sensor on ground that smells, behind ground that does not. `arm`: held by a new arm alone.
    const seen = { closed: 0, open: 0, turned: 0, longer: 0, nearer: 0, smelled: 0, unsmelled: 0, arm: 0 };
    for (const [i, b] of before.entries()) {
      const [a, p, st] = [after[i], lanes[b.bits & 3], s.strains[b.bits & 3]];
      if (!a || !p || !st) throw new Error(`no agent ${String(i)}`);
      if (dead[i]) continue; // starved in this step
      // Agents that a rounding of the GPU can decide stay out: a point near a cell edge, or two sensors that read the same.
      const points: [number, number][] = [];
      const reads: number[] = [];
      /** The sensors on ground that smells, behind ground that does not. */
      const hidden: number[] = [];
      const senseWith = (so: number, smells: boolean) => (x: number, y: number) => {
        points.push([x, y]);
        const trails =
          trailAt(map, x, y, 0) * (st.attraction[0] ?? 0) + trailAt(map, x, y, 1) * (st.attraction[1] ?? 0);
        const smell = smells ? smellAt(g, b, so, x, y) : 0;
        const cell = (((Math.floor(y) + H) % H) * W + ((Math.floor(x) + W) % W)) * 4;
        if (smells && smellOf(memory[b.bits & 3]?.[cell + 3] ?? 0) > 0) {
          if (smell === 0) hidden.push(so);
          // The cells on the way count too.
          for (let j = 1; j < so; j++)
            points.push([b.x + ((x - b.x) * j) / Math.ceil(so), b.y + ((y - b.y) * j) / Math.ceil(so)]);
        }
        reads.push(trails + smell);
        return trails + smell;
      };
      const age = wallAge(memory[b.bits & 3]?.[(Math.floor(b.y) * W + Math.floor(b.x)) * 4 + 1] ?? 0);
      const move = (wall: number, smells = true) => {
        const so = thickOffset(p, thicknessOf(map, p, b.bits & 3, b.x, b.y, b.heading), wall);
        return thickMove(map, p, b.bits & 3, b, steerDraws(i, g.step, s.seed), senseWith(so, smells), true, wall);
      };
      const [young, bare] = [move(0), move(age, false)];
      points.length = reads.length = hidden.length = 0;
      const m = move(age);
      points.push(pointAhead(b.x, b.y, b.heading, p.lookAhead), pointAhead(b.x, b.y, m.heading, p.lookAhead), [
        m.x,
        m.y,
      ]);
      const sorted = reads.toSorted((x, y) => x - y);
      if (points.some((q) => nearEdge(...q)) || sorted.some((v, k) => k > 0 && v - (sorted[k - 1] ?? 0) < 0.1))
        continue;
      const w = arrived(g, b, i, m.heading, m.x, m.y);
      const name = `agent ${String(i)}`;
      expect(alive(a), name).toBe(true);
      expect(off(a.heading - w.heading, 2 * Math.PI), name).toBeLessThan(1e-3);
      expect(off(a.x - w.x, W), name).toBeLessThan(DIR_ERROR * (1 + m.step));
      expect(off(a.y - w.y, H), name).toBeLessThan(DIR_ERROR * (1 + m.step));
      const shut = stopped(g, b, i, m.x, m.y);
      seen[shut ? 'closed' : 'open']++;
      if (off(bare.heading - m.heading, 2 * Math.PI) > 0.1) seen.smelled++;
      if (hidden.length > 0) seen.unsmelled++;
      if (shut && armAt(g, b, m.x, m.y) && !wallAt(g, b, m.x, m.y) && !closedTo(g, b, m.x, m.y)) seen.arm++;
      if (age === 1 && off(young.heading - m.heading, 2 * Math.PI) > 0.1) seen.nearer++;
      if (stopped(g, b, i, ...pointAhead(b.x, b.y, b.heading, m.step)) !== shut) seen.turned++;
      if (stopped(g, b, i, ...pointAhead(b.x, b.y, m.heading, st.stepSize)) !== shut) seen.longer++;
    }
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(200);
  }, 240_000);

  it.each([false, true])(
    'gives the walls of a tube to its own strain only, and their chances, with Light shuts the way %s',
    async (lightShuts) => {
      const s = scene({
        boundary: 'box',
        stepOrder: 'move-first',
        diffusion: 0,
        lightShuts,
        strains: [defaultStrain(0), defaultStrain(1)],
      });
      type Ground = readonly [d: number, body: number, thick: number];
      const fed: Ground = [0.3, 1, 1];
      const bare: Ground = [0.2, 0, 1];
      const empty: Ground = [0, 1, 1];
      const half: Ground = [0.005, 1, 1];
      const left: Ground = [0, 0, 1];
      const thin: Ground = [0.3, 1, 0.24];
      const less: Ground = [0.3, 1, 0.26];
      const least: Ground = [0.3, 1, 0.09];
      // About 2,000 agents of strain B step from column 20 to column 21. `there` is the ground of B, `other` that of strain A. It
      // gives the share that crosses, and the share of these that lays its trail.
      const cross = async (here: Ground, there: Ground, other: Ground = bare) => {
        const sim = await make(s, 4000);
        const own = (await sim.readAgents()).flatMap((a, i) => ((a.bits & 3) === 1 ? [i] : []));
        for (const [k, i] of own.entries())
          sim.writeAgent(i, { x: 20.5, y: 5.5 + (k % 30), heading: 0, bits: ALIVE | 1 });
        const ground = ([d, body, thick]: Ground): [number, number, number, number] => [d, body, -1.5, thick];
        sim.writeFlow(
          memoryOf(() => ground(other)),
          0,
        );
        sim.writeFlow(
          memoryOf((c) => ground(c % W <= 20 ? here : there)),
          1,
        );
        sim.writeTrail(new Float32Array(CELLS * 4));
        sim.run(1);
        const agents = await sim.readAgents();
        const mine = own.map((i) => agents[i]).filter((a): a is AgentState => alive(a));
        expect(mine.length).toBeGreaterThan(1900);
        const crossed = mine.filter((a) => a.x > 21).length;
        // As at a wall: who does not cross stays where it is and turns.
        for (const a of mine) if (a.x < 21) expect([a.x, a.heading === 0]).toEqual([20.5, false]);
        const trail = await sim.readTrail();
        const sum = (k: number) => trail.reduce((n, v, i) => (i % 4 === 1 && ((i - 1) / 4) % W === k ? n + v : n), 0);
        expect(sum(20)).toBe(0);
        return [crossed / mine.length, sum(21) / (s.strains[1]?.deposit ?? 0) / Math.max(1, crossed)] as const;
      };
      // A starved tube lets plasm in with the chance D / 0.01, and as few steps into it lay a trail. 0.05 is 4.5 deviations of 2,000.
      const about = (p: number, by: number) => expect.closeTo(p, by) as number;
      const some = (v: number, [low, high]: readonly [number, number]) => {
        expect(v).toBeGreaterThan(low);
        expect(v).toBeLessThan(high);
      };
      expect(await cross(fed, empty)).toEqual([0, 0]);
      expect(await cross(bare, empty)).toEqual([0, 0]);
      for (const here of [fed, bare]) {
        const [crossed, lays] = await cross(here, half);
        some(crossed, [0.45, 0.55]);
        some(lays, [0.43, 0.57]);
      }
      // Plasm inside an empty tube goes on, and lays nothing in it.
      for (const here of [empty, left]) expect(await cross(here, empty)).toEqual([1, 0]);
      some((await cross(half, half))[1], [0.45, 0.55]);
      // The wall of a thick tube lets 5 % into a tube less than a quarter as thick.
      const [leaves, lays] = await cross(fed, thin);
      some(leaves, [0.028, 0.072]);
      expect(lays).toBeCloseTo(1, 6);
      for (const [here, there, other] of [
        [fed, less],
        [thin, fed],
        [least, [0.3, 1, 0.02]],
        [fed, left],
        [fed, bare],
        [empty, bare],
        [fed, bare, empty],
      ] as [Ground, Ground, Ground?][])
        expect(await cross(here, there, other), JSON.stringify([here, there, other])).toEqual([1, about(1, 6)]);
    },
    240_000,
  );

  it('grows a colony only on its trail, and starves it with half the chance', async () => {
    const s = scene({ strains: [defaultStrain(0)] });
    const low = plasmLevels(s)[0] ?? 0;
    // All dead. The left half holds trail and no tube, so only growth on the trail brings an agent to life.
    const born = async (trail: number, d = 0.5) => {
      const sim = await make({ ...s, layout: 'empty' }, 4000);
      sim.writeFlow(memoryOf(() => [d, 0, -1.5]));
      sim.writeTrail(
        Float32Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W < W / 2 ? trail : 0)),
      );
      sim.run(1);
      return (await sim.readAgents()).filter(alive);
    };
    const grown = await born(2 * low);
    // 4,000 agents, half of the points on trail, and the chance 0.02.
    expect(grown.length).toBeGreaterThan(20);
    expect(grown.length).toBeLessThan(65);
    expect(grown.filter((a) => a.x >= W / 2)).toEqual([]);
    for (const none of [await born(0.4 * low), await born(19 * low), await born(2 * low, 0.001)])
      expect(none).toEqual([]);
    // Starvation: all alive on ground without supply. The mean of 4 steps is 4 · 4,000 · 0.01 = 160 deaths, and twice as
    // many with the chance of before.
    const sim = await make(s, 4000);
    for (let k = 0; k < 4; k++) {
      sim.writeFlow(memoryOf(() => [0, 0, -1]));
      sim.run(1);
    }
    const deaths = (await sim.readAgents()).filter((a) => !alive(a)).length;
    expect(deaths).toBeGreaterThan(110);
    expect(deaths).toBeLessThan(210);
  }, 240_000);

  it('brings starved plasm up the supply through its tube, not through a wall, and never into the wound of a cut', async () => {
    const s = scene({ boundary: 'box', strains: [defaultStrain(0)] });
    const going = Array.from({ length: 200 }, (_, i) => ({ x: 50.5, y: 4.5 + (i % 40), heading: -1, bits: 0 }));
    const go = async (steps: number, wall: boolean, tool?: Parameters<Sim['run']>[1]) => {
      const sim = await make({ ...s, layout: 'empty' }, going.length);
      if (wall)
        sim.writeEnv(Uint8Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 === 0 && (i / 4) % W === 30 ? 255 : 0)));
      for (const [i, a] of going.entries()) sim.writeAgent(i, a);
      for (let k = 0; k < steps; k++) {
        // The supply rises to the left. Flow passes in the first 20 columns.
        sim.writeFlow(
          memoryOf((c) => [c % W < 20 ? 0.5 : 0.001, 1, c % W === 30 && wall ? -1 : Math.fround(-1.9 + (c % W) / 100)]),
        );
        sim.run(1, tool);
      }
      return sim.readAgents();
    };
    // After three steps each is 18 cells farther to the left: a step along the supply, not aslant to it, is the best.
    const three = await go(3, false);
    expect(three.filter((a) => !alive(a) && Math.abs(a.x - 32.5) < 0.01).length).toBe(going.length);
    for (const [i, a] of three.entries()) expect(a.y).toBeCloseTo(going[i]?.y ?? 0, 3);
    // Then they live again where flow passes, and no earlier.
    expect((await go(6, false)).filter(alive)).toEqual([]);
    expect((await go(7, false)).filter(alive).length).toBe(going.length);
    // The wall stops all of them on the right: no step jumps over it. There they wait, since their ground has supply (ADR 0143).
    const behind = await go(7, true);
    expect(behind.filter((a) => a.x > 30 && a.x < 36 && a.heading === -1 && !alive(a)).length).toBe(going.length);
    // In the wound of a held cut none comes to life.
    const cut = { kind: AgentToolKind.cut, x: 14.5, y: 24.5, radius: 12, strain: 0, revive: 0 } as const;
    const wound = await go(7, false, cut);
    expect(wound.filter((a) => alive(a) && Math.hypot(a.x - 14.5, a.y - 24.5) < 11).length).toBe(0);
    expect(wound.filter(alive).length).toBeGreaterThan(20);
  }, 240_000);

  // A walk from the place in the cell met the wall past its end, where the supply had passed (ADR 0143).
  it.each([false, true])(
    'takes the hop of the supply past the end of a wall, as the CPU copy, with Light shuts the way %s',
    async (lightShuts) => {
      const s = scene({ boundary: 'box', layout: 'empty', lightShuts, strains: [defaultStrain(0)] });
      const sim = await make(s, 960);
      const rnd = random(17);
      // 40 agents in each of 24 cells. No cell 6 cells away has more supply, and some that a hop reaches do.
      const starts = Array.from({ length: 24 }, (_, k) => [6 + 10 * (k % 6), 6 + 11 * Math.floor(k / 6)] as const);
      const near = (c: number, d: number) =>
        starts.some(
          ([x, y]) => [0, d].includes(Math.abs((c % W) - x)) && [0, d].includes(Math.abs(Math.floor(c / W) - y)),
        );
      const memory = memoryOf((c) => [
        0.001,
        1,
        near(c, 0) ? -1.5 : near(c, 3) ? Math.fround(-1.4 - 0.4 * rnd()) : Math.fround(-1.3),
      ]);
      const env = new Uint8Array(CELLS * 4);
      for (let c = 0; c < CELLS; c++)
        if (!near(c, 0)) {
          const kind = Math.floor(10 * rnd());
          if (kind < 2) env[c * 4] = 255;
          else if (kind < 4) env[c * 4 + 2] = 125 + kind; // 127 and 128: open, and lit enough to shut the way
        }
      sim.writeEnv(env);
      for (let i = 0; i < 960; i++) {
        const [x, y] = starts[i % 24] ?? [0, 0];
        sim.writeAgent(i, {
          x: Math.fround(x + 0.999 * rnd()),
          y: Math.fround(y + 0.999 * rnd()),
          heading: -1,
          bits: 0,
        });
      }
      sim.writeFlow(memory);
      const before = await sim.readAgents();
      const grid: FlowGrid = { width: W, height: H, boundary: 'box', env };
      const g: JoinedGround = { grid, settings: s, step: 0, memory: [memory], trail: new Float32Array(CELLS * 4) };
      sim.run(1);
      const seen = { hopped: 0, waits: 0, past: 0 };
      for (const [i, a] of (await sim.readAgents()).entries()) {
        const b = before[i];
        if (!b) throw new Error(`no agent ${String(i)}`);
        const [dx, dy] = hopHome(g, b, i);
        expect([a.x, a.y, a.heading, alive(a)], `agent ${String(i)}`).toEqual([
          Math.fround(b.x + dx),
          Math.fround(b.y + dy),
          -1,
          false,
        ]);
        if (!dx && !dy) seen.waits++;
        else {
          seen.hopped++;
          const wall = (t: number) => (env[(Math.floor(b.y + t * dy) * W + Math.floor(b.x + t * dx)) * 4] ?? 0) > 0;
          if (Array.from({ length: 99 }, (_, k) => wall(k / 99)).some(Boolean)) seen.past++;
        }
      }
      for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(20);
    },
    240_000,
  );

  it('loses no starved plasm that has supply: all of it comes home to the foods and lives there, also without flow', async () => {
    const s = scene({ boundary: 'box', layout: 'empty', strains: [defaultStrain(0)] });
    const foods: FoodStroke[] = [12, 50].map((x) => [{ kind: 'food', from: [x, 24], to: [x, 24], radius: 3 }]);
    const sim = await make(s, 2000);
    sim.paint(foods.flat());
    const env = await sim.readEnv();
    const rnd = random(23);
    for (let i = 0; i < 2000; i++)
      sim.writeAgent(i, { x: Math.fround(rnd() * W * 0.999), y: Math.fround(rnd() * H * 0.999), heading: -1, bits: 0 });
    // No tube has flow. The supply falls with the distance from the nearer food.
    const memory = memoryOf((c) => {
      const off = Math.min(...[12, 50].map((x) => Math.hypot((c % W) + 0.5 - x, Math.floor(c / W) + 0.5 - 24)));
      return [0.001, 1, env[c * 4 + 1] ? -2 : Math.fround(-1.9 + off / 100)];
    });
    for (let k = 0; k < 40; k++) {
      sim.writeFlow(memory);
      sim.run(1);
      const reserve = (await sim.readAgents()).filter((a) => !alive(a) && a.heading >= 0);
      expect(reserve.length, `reserve in step ${String(k)}`).toBe(0);
    }
    const agents = await sim.readAgents();
    expect(agents.filter(alive).length).toBeGreaterThan(1900);
    // Those that wait on the way are none: each is dead since a few steps.
    expect(agents.filter((a) => !alive(a)).length).toBeGreaterThan(0);
  }, 240_000);

  it('lets starved plasm pass no light that shuts the way, and gives no mark to a death by Random shrinkage', async () => {
    const s = scene({ boundary: 'box', strains: [defaultStrain(0)], lightShuts: true, layout: 'empty' });
    const run = async (light: number) => {
      const sim = await make(s, 40);
      sim.writeEnv(
        Uint8Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 === 2 && ((i - 2) / 4) % W === 30 ? light : 0)),
      );
      for (let i = 0; i < 40; i++) sim.writeAgent(i, { x: 50.5, y: 4.5 + i, heading: -1, bits: 0 });
      for (let k = 0; k < 5; k++) {
        sim.writeFlow(memoryOf((c) => [0.001, 1, Math.fround(-1.9 + (c % W) / 100)]));
        sim.run(1);
      }
      return (await sim.readAgents()).filter((a) => a.x < 30).length;
    };
    expect([await run(255), await run(100)]).toEqual([0, 40]);
    // Every agent dies in the first step by Random shrinkage, on ground where flow passes and supply comes.
    const sim = await make({ ...s, layout: 'mixed', shrink: 1 }, 500);
    sim.writeFlow(memoryOf(() => [0.001, 1, -1.5]));
    sim.run(1);
    const dead = await sim.readAgents();
    expect(dead.filter(alive)).toEqual([]);
    expect(dead.filter((a) => a.heading < 0)).toEqual([]);
  }, 240_000);

  it('brings no plasm to life in a wall that was just painted, and lets Inoculate take plasm on its way back', async () => {
    const s = scene({ boundary: 'box', layout: 'empty', strains: [defaultStrain(0)] });
    const run = async (painted: boolean, flow: number, tool?: Parameters<Sim['run']>[1]) => {
      const sim = await make(s, 400);
      for (let i = 0; i < 400; i++)
        sim.writeAgent(i, { x: 20.5 + (i % 20), y: 14.5 + Math.floor(i / 20), heading: -1, bits: 0 });
      // The flow memory is that of the step before the wall: a tube with flow and supply on every cell.
      sim.writeFlow(memoryOf(() => [flow, 1, -1.5]));
      if (painted) sim.paint([{ kind: 'wall', from: [30, 24], to: [30, 24], radius: 6 }]);
      const env = await sim.readEnv();
      sim.run(1, tool);
      const live = (await sim.readAgents()).filter(alive);
      return { live, inWall: live.filter((a) => (env[(Math.floor(a.y) * W + Math.floor(a.x)) * 4] ?? 0) > 0).length };
    };
    expect((await run(false, 0.5)).live.length).toBe(400);
    const walled = await run(true, 0.5);
    expect(walled.inWall).toBe(0);
    expect(walled.live.length).toBeGreaterThan(200);
    // No flow, so none lives again by itself: those that live are in the brush.
    const brush = { kind: AgentToolKind.inoculate, x: 50.5, y: 10.5, radius: 6, strain: 0, revive: 0.5 } as const;
    const { live } = await run(false, 0.001, brush);
    expect(live.length).toBeGreaterThan(100);
    expect(live.filter((a) => Math.hypot(a.x - 50.5, a.y - 10.5) > 7)).toEqual([]);
  }, 240_000);

  it('gives a tube the memory of fresh ground back while no flux runs between foods', async () => {
    const foods: FoodStroke[] = [10, 50].map((x) => [{ kind: 'food', from: [x, 24], to: [x, 24], radius: 3 }]);
    const sites = flowSites(foods, W, H, 'box');
    // The flow memory of the cells after the step: with both foods under a tube, then with one.
    const after = async (trailGrowth: number, covered: number) => {
      const s = scene({ boundary: 'box', layout: 'empty', trailGrowth, strains: [defaultStrain(0)] });
      const sim = await make(s, 10);
      sim.foodSites(sites);
      sim.paint(foods.flat());
      const env = await sim.readEnv();
      const grid: FlowGrid = { width: W, height: H, boundary: 'box', env };
      const trail = Float32Array.from({ length: CELLS * 4 }, (_, i) =>
        i % 4 || (covered === 1 && (i / 4) % W > 40) ? 0 : 20,
      );
      let fields = flowStart(grid, FLOW.fresh);
      // Tubes below, at and above the memory of fresh ground, and ground without a tube.
      for (let c = 0; c < CELLS; c++) {
        fields.memory[c * 4] = [1e-4, 0.005, 0.1, 0.2, 0.6][c % 5] ?? 0;
        fields.memory[c * 4 + 1] = c % 7 && (trail[c * 4] ?? 0) > 0 ? 1 : 0;
      }
      sim.writeFlow(fields.memory);
      const u = new Float32Array(packFlow(s, sites));
      for (let step = 0; step < 3; step++) {
        sim.writeTrail(trail);
        sim.run(1);
        const held = await sim.readTrail();
        fields = flowStep(
          grid,
          u,
          fields,
          held,
          step,
          s.seed,
          sites.cells,
          undefined,
          supplyLoss(s),
          false,
          trailGrowth > 0,
        );
      }
      const got = await sim.readFlow();
      for (let c = 0; c < CELLS; c++) expect(got[c * 4], `cell ${String(c)}`).toBeCloseTo(fields.memory[c * 4] ?? 0, 5);
      return got;
    };
    // The cell (1, 0) holds a tube with the memory 0.005, far from the foods. In 3 steps it gets 3 · 0.0004 · 0.195 more.
    const c = 4;
    expect((await after(0, 1))[c]).toBe(Math.fround(0.005));
    expect((await after(0.01, 1))[c]).toBeCloseTo(0.005 + 3 * JOINED.rate * 0.195, 6);
    // With two foods the first step gives them their roles, and from then on the tube adapts, at the same slow rate.
    expect((await after(0.01, 2))[c]).toBeCloseTo((0.005 + JOINED.rate * 0.195) * (1 - JOINED.rate) ** 2, 6);
  }, 240_000);

  it('goes on when the rules, the supply and the shared cells go off and on in a run', async () => {
    const s = scene();
    const errors: string[] = [];
    const heard = (e: GPUUncapturedErrorEvent) => errors.push(e.error.message);
    const device = backend instanceof WebGpuBackend ? backend.gpu.device : undefined;
    device?.addEventListener('uncapturederror', heard);
    const sim = await make(s, 2000);
    const go = async (name: string) => {
      const step = sim.step;
      sim.run(3);
      await sim.finish();
      expect([sim.step, errors], name).toEqual([step + 3, []]);
      expect((await sim.readAgents()).filter(alive).length, name).toBeGreaterThan(100);
    };
    await go('start');
    for (const [name, patch] of [
      ['no growth on the trail', { trailGrowth: 0 }],
      ['no supply, so none of the joined rules', { supplyReach: 0 }],
      ['one agent per cell', { collisions: true }],
      ['slime that repels', { slimeLife: 144, slimeRepels: 0.08 }],
    ] as [string, Partial<Settings>][]) {
      sim.update({ ...s, ...patch });
      await go(name);
      sim.update(s);
      await go(`back from ${name}`);
    }
    device?.removeEventListener('uncapturederror', heard);
  }, 240_000);
});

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
    ['box', 1, 64, 48],
    ['box', 2, 64, 48],
    ['box', 4, 64, 48],
    ['wrap', 1, 60, 44],
  ] as const)(
    'follows the CPU copy for 60 steps in a %s with %i strains: the memory, the pressure and the flux',
    async (boundary, strains, w, h) => {
      const foods = corners(w, h);
      // A thin wall across the bridge, whose cells touch only at their corners: no edge goes through it.
      const walls: Stroke[] = [{ kind: 'wall', from: [8.5, 19.5], to: [16.5, 27.5], radius: 0.5 }];
      const { most, nets } = await follow({ boundary, size: [w, h], strains, foods, walls, tube: ring(w, h) }, 60);
      for (const { now } of nets) expect(top(fluxOf(now))).toBeGreaterThan(1);
      expect(most.memory).toBeLessThan(MEMORY);
      expect(most.pressure).toBeLessThan(3e-4);
      expect(most.flux).toBeLessThan(3e-4);
    },
    240_000,
  );

  it('follows the CPU copy in a dish', async () => {
    const net: Net = { boundary: 'dish', size: [64, 64], foods: roundFoods, tube: roundNet };
    const { most, nets } = await follow(net, 60);
    for (const { now } of nets) expect(top(fluxOf(now))).toBeGreaterThan(1);
    expect(most.memory).toBeLessThan(MEMORY);
    expect(Math.max(most.pressure, most.flux)).toBeLessThan(3e-4);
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
    ...([1, 2, 4] as const).flatMap((n) =>
      (['box', 'wrap'] as const).map((b): [string, Net] => [`a ${b} with ${String(n)} strains`, arena(b, n)]),
    ),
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
    'gives every bit of WebGPU for 60 steps in %s, also when half of the net stops and wakes up',
    async (_, net) => {
      const pair = [await dish(net, 3, other), await dish(net)] as const;
      for (let i = 0; i < 60; i++) {
        const [a, b] = [await lay(pair[0], i), await lay(pair[1], i)];
        // Counted, since a list of so many values is slow to compare and to print.
        const off = a.map((v, j) => (v.length === b[j]?.length ? v.filter((x, c) => x !== b[j]?.[c]).length : -1));
        expect(off, `step ${String(i)}: memory, pressure, flux and smell of each strain`).toEqual(a.map(() => 0));
        for (const k of pair[0].nets.keys()) {
          const smell = a[k * 4 + 3] ?? new Float32Array(0);
          const front = smell.some((v, j) => j % 2 === 1 && v < 0);
          // The foods that do not meet come to their limit, and then they smell too.
          if (i === 29) expect(front, `strain ${String(k)} has a front`).toBe(net.foods.length > 4);
          const [memory, , flux] = a.slice(k * 4) as [Float32Array, Float32Array, Float32Array];
          if (i === 29) expect(top(flux)).toBeGreaterThan(1);
          // The right half holds a food that gives or takes, and while it stops nothing there conducts or has a role. Beside
          // the left half some cells keep a tube: the trail spreads into them.
          const right = Array.from({ length: memory.length / 4 }, (_, c) => c).filter((c) => c % net.size[0] >= 40);
          const count = (lane: number) => right.filter((c) => (memory[c * 4 + lane] ?? 0) > 0).length;
          if (i === 29) expect(Math.min(count(2), count(3)), `strain ${String(k)}`).toBeGreaterThan(0);
          if (i >= 30 && i < 40) expect([count(2), count(3)], `step ${String(i)}, strain ${String(k)}`).toEqual([0, 0]);
        }
      }
    },
    240_000,
  );
  /** Step `i` of that test: the tubes of the right half vanish for ten steps. The state of each strain after it. */
  async function lay({ sim, grid, nets, trail }: Awaited<ReturnType<typeof dish>>, i: number) {
    const left = (x: number) => x < 32;
    if (i === 30)
      for (const k of nets.keys()) {
        const memory = await sim.readFlow(k);
        fade(memory, grid.width, left);
        sim.writeFlow(memory, k);
      }
    if (i === 40) for (const [k, net] of nets.entries()) sim.writeFlow(net.memory, k);
    sim.writeTrail(trail(i >= 30 && i < 40 ? left : everywhere));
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
    for (let round = 0; round < 6; round++) {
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
    ['box', 1],
    ['wrap', 1],
    ['box', 4],
  ] as const)(
    'spreads the smell of an open food as the CPU copy for 60 steps in a %s with %i strains, around a wall, and feeds a front',
    async (boundary, strains) => {
      const { most, nets, grid } = await follow(arena(boundary, strains, true), 60);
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
        // The smell came through the whole box: the food lies 45 cells from the farthest corner.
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

  it('carries the smell 300 cells far in every direction, and with the bits of WebGPU', async () => {
    const size = [336, 336] as const;
    const [w, h] = size;
    const net: Net = { boundary: 'box', size, foods: [[4, 4]], tube: () => false };
    const fields: Float32Array[] = [];
    for (const on of other ? [other, backend] : [backend]) {
      const { sim } = await dish(net, 3, on);
      // One hop of 3 cells per step.
      sim.run(140);
      const smell = await sim.readSmell();
      fields.push(smell);
      for (const degrees of [0, 27, 45, 63, 90]) {
        const [dx, dy] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
        let r = 0;
        while (r < w && (smell[(Math.round(3 + r * dy) * w + Math.round(3 + r * dx)) * 2] ?? 0) > 0) r++;
        expect(r, `at ${String(degrees)} degrees`).toBeGreaterThan(290);
        expect(r, `at ${String(degrees)} degrees`).toBeLessThan(306);
      }
      expect(smell.length).toBe(w * h * 2);
    }
    if (fields[1]) expect(fields[1].filter((v, i) => v !== fields[0]?.[i]).length).toBe(0);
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
    for (let i = 0; i < 60; i++) {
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
    for (let i = 0; i < 60; i++) {
      one.sim.writeTrail(one.trail());
      one.sim.run(1);
    }
    const news = await one.sim.readSmell();
    expect(news[(11 * 64 + 30) * 2 + 1]).toBeGreaterThan(0);
    expect(news.some((v, i) => i % 2 === 1 && v < 0)).toBe(false);
  }, 240_000);

  it('obeys Kirchhoff’s law on a ring with a bridge: what a food gives comes to the other food', async () => {
    const size = [48, 40] as const;
    const [w, h] = size;
    const foods = [
      [4, 20],
      [43, 20],
    ] as const;
    const tube = (x: number, y: number) =>
      ((x === 4 || x === 43) && y >= 5 && y <= 34) ||
      ((y === 5 || y === 34) && x >= 4 && x <= 43) ||
      (x === 20 && y >= 5 && y <= 34);
    const d = await dish({ boundary: 'box', size, foods, tube });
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
    expect(worst / d.s.flowStrength).toBeLessThan(1e-3);
  }, 240_000);

  it('starts anew at a reset and when another model takes over', async () => {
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
    const first = await lay(d.sim, 40);
    for (const v of [...first.pressure, ...first.flux]) expect(top(v)).toBeGreaterThan(0.1);
    // An open food gets 0.25 stronger in each step.
    for (const v of first.smell) expect(top(v)).toBe(40 * JOINED.smellGrow);
    // After an odd number of steps too: the state has two copies.
    for (const more of [0, 1]) {
      await lay(d.sim, more);
      d.sim.reset();
      const empty = await state(d.sim);
      for (const v of [...empty.pressure, ...empty.flux, ...empty.smell]) expect(top(v)).toBe(0);
      expect(await lay(d.sim, 40)).toEqual(first);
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
}, 120_000);

// A net at rest has a closed skin around its tubes and slime beside them (ADR 0143). It must join a new food all the same.
// Without the smell some plasm still comes through the skin by chance: over 12 seeds it reached the food after 80 to 880 steps, 460 in
// the median, and with the smell after 60 or 80. So the test counts the runs that reach it within 100 steps.
it.each(Object.entries(BACKENDS))(
  'a net at rest on %s grows an arm to a new food 26 cells beside its tube',
  async (_kind, create) => {
    const [w, h] = [96, 72];
    const s = scene({
      ...{ boundary: 'box', layout: 'empty', supplyReach: 300, trailGrowth: 0.01, foodStrength: 0.03 },
      strains: [{ ...defaultStrain(0), sensorAdd: 20, stepSize: 0.7, crowdLimit: 64, randomTurn: 0.1 }],
    });
    const foods: FoodStroke[] = [
      [12, 16],
      [84, 16],
      [48, 46],
    ].map(([x = 0, y = 0]) => [{ kind: 'food', from: [x, y], to: [x, y], radius: 4 }]);
    const backend = await create(document.createElement('canvas'));
    const run = async (smells: boolean, seed: number) => {
      const sim = await backend.createSim({ ...s, seed }, w, h, 4000);
      sim.foodSites(flowSites(foods, w, h, 'box'));
      sim.paint(foods.flat());
      // A tube of 9 cells between the first two foods, with all of the plasm. A closed skin of 5 cells lies around it.
      const [memory, trail] = [new Float32Array(w * h * 4), new Float32Array(w * h * 4)];
      const inTube = (x: number, y: number, by: number) => x >= 10 - by && x <= 86 + by && Math.abs(y - 16) <= 4 + by;
      for (let c = 0; c < w * h; c++) {
        const [x, y] = [c % w, Math.floor(c / w)];
        if (inTube(x, y, 0)) memory.set([1, 1001, 0.5, -1.5], c * 4);
        else memory.set(inTube(x, y, 5) ? [1e-4, 1001, 1e-4, -1.5] : [1e-4, 0, 0, -1], c * 4);
        if (inTube(x, y, 0)) trail[c * 4] = 30;
      }
      const rnd = random(seed);
      for (let i = 0; i < 4000; i++)
        sim.writeAgent(i, {
          ...{ x: 11 + 74 * rnd(), y: 12.5 + 7 * rnd(), heading: Math.fround(2 * Math.PI * rnd()) },
          bits: i < 3000 ? ALIVE : 0,
        });
      sim.writeFlow(memory);
      sim.writeTrail(trail);
      const smell = new Float32Array(w * h * 2);
      for (let k = 0; k < 9; k++) smell[((45 + Math.floor(k / 3) - 1) * w + 47 + (k % 3) - 1) * 2] = JOINED.smell;
      // Else the food starts to smell now. After 100 steps the smell is 25 at the food, so it reaches 6 cells far.
      if (smells) sim.writeSmell(smell);
      let covered = -1;
      while (sim.step < 100 && covered < 0) {
        sim.run(20);
        const flow = await sim.readFlow();
        const near = (c: number) => Math.hypot((c % w) - 47.5, Math.floor(c / w) - 45.5) < 3;
        if (flow.some((v, i) => i % 4 === 1 && v >= FLOW.bodyLow && near(i >> 2))) covered = sim.step;
      }
      sim.destroy();
      return covered;
    };
    const reached = [0, 0];
    for (let seed = 1; seed <= 3; seed++)
      for (const [i, smells] of [true, false].entries())
        if ((await run(smells, seed)) > 0) reached[i] = (reached[i] ?? 0) + 1;
    expect(reached[0]).toBe(3);
    // Without the smell its skin holds the net in for longer.
    expect(reached[1]).toBeLessThan(2);
    backend.destroy();
  },
  480_000,
);

// Both backends sort the agents themselves while they share cells (ADR 0005, ADR 0142). No rule may read the slot: the
// steps, the way back, growth on the trail and slime that repels give the bytes of a run that never sorts. The last row
// of the agents' layout holds 19 agents, so slots without an agent move too. The dish is small and the run short, since a runner of
// CI needs four times as long for a step as a Mac with the same software graphics: 500 steps on 144 × 144 cells took half of a shard.
it.each(Object.entries(BACKENDS))(
  'the joined rules give the same state on %s after 200 steps, with the agents sorted and unsorted',
  async (_kind, create) => {
    const s = scene({
      boundary: 'dish',
      layout: 'center',
      supplyReach: 60,
      slimeLife: 144,
      slimeRepels: 0.08,
      strains: [{ ...defaultStrain(0), sensorAdd: 4, stepAdd: 1, stepSize: 0.5, crowdLimit: 64, stepNoise: 0.7 }],
    });
    const foods: FoodStroke[] = [
      [48, 48],
      [30, 40],
      [66, 58],
    ].map(([x = 0, y = 0]) => [{ kind: 'food', from: [x, y], to: [x, y], radius: 3 }]);
    const backend = await create(document.createElement('canvas'));
    const run = async (sortInterval: number) => {
      const sim = await backend.createSim(s, 96, 96, 6 * 2048 + 19);
      // Both simulations have `sortInterval`, and Sim does not: only tests and measurements change it.
      if (!('sortInterval' in sim)) throw new Error('no sort');
      sim.sortInterval = sortInterval;
      sim.foodSites(flowSites(foods, 96, 96, 'dish'));
      sim.paint(foods.flat());
      sim.run(100);
      // Most of the net starves, so its plasm goes back.
      const flow = await sim.readFlow();
      for (let c = 0; c < 96 * 96; c++) if (Math.abs((c % 96) - 38) < 14) flow[c * 4] = 0.001;
      sim.writeFlow(flow);
      sim.run(100);
      const out = {
        agents: await sim.readAgents(),
        trail: await sim.readTrail(),
        flow: await sim.readFlow(),
        pressure: await sim.readPressure(),
        flux: await sim.readFlux(),
        repellent: await sim.readRepellent(),
        alive: await sim.alive(),
      };
      sim.destroy();
      return out;
    };
    const unsorted = await run(0);
    expect(unsorted.agents.filter(alive).length).toBeGreaterThan(500);
    expect(unsorted.agents.filter((v) => !alive(v)).length).toBeGreaterThan(20);
    // Some of them are on their way back.
    expect(unsorted.agents.filter((v) => !alive(v) && v.heading < 0).length).toBeGreaterThan(20);
    for (const interval of [32, 7]) expect(await run(interval), `sort every ${interval} steps`).toEqual(unsorted);
    backend.destroy();
  },
  600_000,
);

it('the joined rules, empty tubes, new food and slime that repels give the same agents on WebGPU and WebGL2 for 200 steps', async () => {
  const s = scene({
    boundary: 'dish',
    layout: 'center',
    supplyReach: 20,
    slimeLife: 144,
    slimeRepels: 0.08,
    strains: [{ ...defaultStrain(0), sensorAdd: 4, stepAdd: 1, stepSize: 0.5, crowdLimit: 64, stepNoise: 0.7 }],
  });
  const foods: FoodStroke[] = [
    [48, 48],
    [30, 40],
    [66, 58],
    [48, 74],
  ].map(([x = 0, y = 0]) => [{ kind: 'food', from: [x, y], to: [x, y], radius: 3 }]);
  const runs = [];
  for (const create of Object.values(BACKENDS)) {
    const backend = await create(document.createElement('canvas'));
    const sim = await backend.createSim(s, 96, 96, 6000);
    sim.foodSites(flowSites(foods, 96, 96, 'dish'));
    sim.paint(foods.slice(0, 3).flat());
    sim.run(100);
    // The last food opens in a part of the net that is bare now, and it smells at once with full strength.
    sim.paint(foods.slice(3).flat());
    const smell = await sim.readSmell();
    for (let c = 0; c < 96 * 96; c++)
      if (Math.max(Math.abs((c % 96) - 47), Math.abs(Math.floor(c / 96) - 73)) <= 1) smell[c * 2] = JOINED.smell;
    sim.writeSmell(smell);
    const [flow, trail] = [await sim.readFlow(), await sim.readTrail()];
    const near = (x: number, y: number) => Math.hypot(x - 47, y - 73) < 16;
    for (let c = 0; c < 96 * 96; c++)
      if (near(c % 96, Math.floor(c / 96))) {
        flow.set([FLOW.fresh, 0, 0, -1], c * 4);
        trail.fill(0, c * 4, c * 4 + 4);
      }
    sim.writeTrail(trail);
    for (const [i, v] of (await sim.readAgents()).entries())
      if (near(v.x, v.y)) sim.writeAgent(i, { ...v, heading: 0, bits: v.bits & ~ALIVE });
    // A band of the net starves, so its tubes close and its plasm goes back.
    for (let c = 0; c < 96 * 96; c++) if (Math.abs((c % 96) - 38) < 6) flow[c * 4] = 0.001;
    sim.writeFlow(flow);
    sim.run(100);
    runs.push({
      agents: await sim.readAgents(),
      repellent: await sim.readRepellent(),
      trail: await sim.readTrail(),
      smell: await sim.readSmell(),
      flow: await sim.readFlow(),
    });
    sim.destroy();
    backend.destroy();
  }
  const [a, b] = runs;
  expect(a?.agents.filter(alive).length).toBeGreaterThan(500);
  // Some died and came to life again, and some are on their way or in the reserve.
  expect(a?.agents.filter((v) => !alive(v)).length).toBeGreaterThan(20);
  expect(b?.agents).toEqual(a?.agents);
  expect(b?.repellent).toEqual(a?.repellent);
  // Plasm follows the smell: new arms with a wall of their own (ADR 0143).
  expect(a?.flow.filter((v, i) => i % 4 === 1 && v >= 2 * JOINED.wallTicks + 2).length).toBeGreaterThan(20);
  expect(b?.smell).toEqual(a?.smell);
  expect(b?.flow).toEqual(a?.flow);
  // The deposits too: a starved tube takes only some (ADR 0143).
  expect(b?.trail).toEqual(a?.trail);
  // It builds the passes of both backends: a slow runner of CI needs minutes for them.
}, 480_000);
