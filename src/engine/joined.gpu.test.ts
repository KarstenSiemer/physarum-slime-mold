// The joined rules of the body (ADR 0133) on both backends, in Chromium with real GPU APIs (ADR 0010): growth on the trail,
// the way back, and the slower starvation. joined-reference.ts is the CPU copy that this file compares with.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultSettings, defaultStrain, type Settings } from '../model/params';
import { WebGl2Backend } from './gl/backend';
import { JOINED } from './joined';
import { arrived, closedTo, joinedStep, movedOn, type JoinedGround } from './joined-reference';
import { FLOW, packFlow } from './flow';
import { flowStart, flowStep, type FlowGrid } from './flow-reference';
import { AgentToolKind } from './pack';
import { flowSites, type FoodStroke } from './sites';
import { supplyLoss } from './supply';
import { plasmLevels } from './slime';
import {
  DIR_ERROR,
  nearEdge,
  packLanes,
  pointAhead,
  steerDraws,
  thickMove,
  trailAt,
  type TrailGrid,
} from './thick-reference';
import type { AgentState, Backend, Sim } from './types';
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

describe.each(Object.entries(BACKENDS))('the joined rules on %s (ADR 0133)', (_kind, create) => {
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
  /** One flow memory for all cells: D, a tube or none, and the lane of the supply. */
  const memoryOf = (at: (c: number) => [number, number, number]) => {
    const m = new Float32Array(CELLS * 4);
    for (let c = 0; c < CELLS; c++) {
      const [d, body, supply] = at(c);
      m.set([d, body, body ? 1 : 0.02, supply], c * 4);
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
    const seen = { starved: 0, grown: 0, home: 0, there: 0, reserve: 0 };
    for (let round = 0; round < 6; round++) {
      // Every level of D, tubes and none, a supply that changes from cell to cell, and trail from none to far too much.
      const memory = [0, 1].map(() =>
        memoryOf(() => [
          pick([0, 0.004, 0.0099, 0.0101, 0.05, 0.3, 0.9]),
          rnd() < 0.8 ? 1 : 0,
          rnd() < 0.3 ? -1 : rnd() < 0.2 ? -2 : Math.fround(-1 - rnd()),
        ]),
      );
      const trail = new Float32Array(CELLS * 4);
      for (let i = 0; i < trail.length; i++)
        if (i % 4 < 2) trail[i] = (low[i % 4] ?? 0) * pick([0, 0.4, 0.5, 2, 17, 19]);
      for (const [strain, m] of memory.entries()) sim.writeFlow(m, strain);
      sim.writeTrail(trail);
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
        if (b.heading < 0 && !alive(w) && w.heading === 0) seen.reserve++;
      }
    }
    // Every branch of the rules ran.
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(20);
  }, 240_000);

  // Empty tubes close (ADR 0143). Each agent moves with the heading that it has: in the first step of a run none turns.
  it('lets plasm out of a tube without flow and none in, as the CPU copy', async () => {
    const s = scene({ strains: [defaultStrain(0, 2), { ...defaultStrain(1, 2), stepSize: 2.2 }] });
    const rnd = random(5);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
    const seen = { closed: 0, bare: 0, out: 0, other: 0 };
    for (let round = 0; round < 3; round++) {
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
        memoryOf(() => [pick([0, 0.004, 0.0099, 0.0101, 0.05, 0.3]), pick([0, 0.0499, 0.0501, 1]), -1.5]),
      );
      for (const [strain, m] of memory.entries()) sim.writeFlow(m, strain);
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
        if (closedTo(g, b, ...to)) seen.closed++;
        else if (dry(own, here) && tube(own, here)) seen.out++;
        else if (dry(own, cell * 4)) seen.bare++;
        else if (dry(other, cell * 4) && tube(other, cell * 4)) seen.other++;
      }
    }
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(200);
  }, 240_000);

  // Living dish has agents that turn first, and that step farther on thick trail. The tube that counts is the one where the
  // step ends.
  it('closes an empty tube to agents that turn and that take the longer step on thick trail, as the CPU copy', async () => {
    const s = scene({
      stepOrder: 'move-first',
      trailSaturation: 0,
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
          ...{ sensorAdd: 4, stepAdd: 5.5, thickTrail: 500, lookAhead: 2.5, stepNoise: 1 },
        },
      ],
    });
    const rnd = random(11);
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
    const sim = await make(s, 6000);
    // The first step of a run turns no agent.
    sim.run(1);
    const memory = [0, 1].map(() =>
      memoryOf(() => [pick([0, 0.0099, 0.0101, 0.3]), pick([0, 0.0499, 0.0501, 1]), -1.5]),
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
    const seen = { closed: 0, open: 0, turned: 0, longer: 0 };
    for (const [i, b] of before.entries()) {
      const [a, p, st] = [after[i], lanes[b.bits & 3], s.strains[b.bits & 3]];
      if (!a || !p || !st) throw new Error(`no agent ${String(i)}`);
      if (dead[i]) continue; // starved in this step
      // Agents that a rounding of the GPU can decide stay out: a point near a cell edge, or two sensors that read the same.
      const points: [number, number][] = [];
      const reads: number[] = [];
      const m = thickMove(map, p, b.bits & 3, b, steerDraws(i, g.step, s.seed), (x, y) => {
        points.push([x, y]);
        const read = trailAt(map, x, y, 0) * (st.attraction[0] ?? 0) + trailAt(map, x, y, 1) * (st.attraction[1] ?? 0);
        reads.push(read);
        return read;
      });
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
      const shut = closedTo(g, b, m.x, m.y);
      seen[shut ? 'closed' : 'open']++;
      if (closedTo(g, b, ...pointAhead(b.x, b.y, b.heading, m.step)) !== shut) seen.turned++;
      if (closedTo(g, b, ...pointAhead(b.x, b.y, m.heading, st.stepSize)) !== shut) seen.longer++;
    }
    for (const [name, n] of Object.entries(seen)) expect(n, name).toBeGreaterThan(200);
  }, 240_000);

  it.each([false, true])(
    'closes an empty tube to its own strain only, with Light shuts the way %s',
    async (lightShuts) => {
      const s = scene({ boundary: 'box', lightShuts, strains: [defaultStrain(0), defaultStrain(1)] });
      const [fed, bare, empty, left] = [
        [0.3, 1],
        [0.2, 0],
        [0.001, 1],
        [0.001, 0],
      ] as const;
      // 30 agents of strain B step from column 20 to column 21. `there` is the ground of B, `other` that of strain A.
      const cross = async (
        here: readonly [number, number],
        there: readonly [number, number],
        other = bare as typeof here,
      ) => {
        const sim = await make(s, 80);
        const own = (await sim.readAgents()).flatMap((a, i) => ((a.bits & 3) === 1 ? [i] : [])).slice(0, 30);
        for (const [k, i] of own.entries()) sim.writeAgent(i, { x: 20.5, y: 5.5 + k, heading: 0, bits: ALIVE | 1 });
        sim.writeFlow(
          memoryOf(() => [...other, -1.5]),
          0,
        );
        sim.writeFlow(
          memoryOf((c) => [...(c % W <= 20 ? here : there), -1.5]),
          1,
        );
        sim.run(1);
        const agents = await sim.readAgents();
        const mine = own.map((i) => agents[i]).filter((a): a is AgentState => alive(a));
        expect(mine.length).toBeGreaterThan(20);
        const crossed = mine.filter((a) => a.x > 21).length / mine.length;
        // As at a wall: who does not cross stays where it is and turns.
        for (const a of mine) if (a.x < 21) expect([a.x, a.heading === 0]).toEqual([20.5, false]);
        return crossed;
      };
      expect(await cross(fed, empty)).toBe(0);
      expect(await cross(bare, empty)).toBe(0);
      for (const [here, there, other] of [
        [fed, left],
        [fed, bare],
        [empty, empty],
        [empty, bare],
        [left, empty],
        [fed, bare, empty],
      ] as const)
        expect(await cross(here, there, other), JSON.stringify([here, there, other])).toBe(1);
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
    // The wall stops all of them on the right: no step jumps over it, and they join the reserve.
    const stopped = await go(7, true);
    expect(stopped.filter((a) => a.x < 30)).toEqual([]);
    expect(stopped.filter(alive)).toEqual([]);
    // In the wound of a held cut none comes to life.
    const cut = { kind: AgentToolKind.cut, x: 14.5, y: 24.5, radius: 12, strain: 0, revive: 0 } as const;
    const wound = await go(7, false, cut);
    expect(wound.filter((a) => alive(a) && Math.hypot(a.x - 14.5, a.y - 24.5) < 11).length).toBe(0);
    expect(wound.filter(alive).length).toBeGreaterThan(20);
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
    // The cell (1, 5) holds a tube with the memory 0.005, far from the foods. In 3 steps it gets 3 · 0.0004 · 0.195 more.
    const c = (5 * W + 1) * 4;
    expect((await after(0.01, 1))[c]).toBeCloseTo(0.005 + 3 * JOINED.rate * 0.195, 6);
    expect((await after(0, 1))[c]).toBe(Math.fround(0.005));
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

// Both backends sort the agents themselves while they share cells (ADR 0005, ADR 0142). No rule may read the slot: the
// steps, the way back, growth on the trail and slime that repels give the bytes of a run that never sorts. The last row
// of the agents' layout holds 19 agents, so slots without an agent move too.
it.each(Object.entries(BACKENDS))(
  'the joined rules give the same state on %s after 500 steps, with the agents sorted and unsorted',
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
      [72, 72],
      [40, 60],
      [100, 88],
    ].map(([x = 0, y = 0]) => [{ kind: 'food', from: [x, y], to: [x, y], radius: 3 }]);
    const backend = await create(document.createElement('canvas'));
    const run = async (sortInterval: number) => {
      const sim = await backend.createSim(s, 144, 144, 6 * 2048 + 19);
      // Both simulations have `sortInterval`, and Sim does not: only tests and measurements change it.
      if (!('sortInterval' in sim)) throw new Error('no sort');
      sim.sortInterval = sortInterval;
      sim.foodSites(flowSites(foods, 144, 144, 'dish'));
      sim.paint(foods.flat());
      sim.run(500);
      const out = {
        agents: await sim.readAgents(),
        trail: await sim.readTrail(),
        flow: await sim.readFlow(),
        pressure: await sim.readPressure(),
        repellent: await sim.readRepellent(),
        alive: await sim.alive(),
      };
      sim.destroy();
      return out;
    };
    const unsorted = await run(0);
    expect(unsorted.agents.filter(alive).length).toBeGreaterThan(500);
    expect(unsorted.agents.filter((v) => !alive(v)).length).toBeGreaterThan(20);
    for (const interval of [32, 7]) expect(await run(interval), `sort every ${interval} steps`).toEqual(unsorted);
    backend.destroy();
  },
  600_000,
);

it('the joined rules, empty tubes and slime that repels give the same agents on WebGPU and WebGL2 for 200 steps', async () => {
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
  ].map(([x = 0, y = 0]) => [{ kind: 'food', from: [x, y], to: [x, y], radius: 3 }]);
  const runs = [];
  for (const create of Object.values(BACKENDS)) {
    const backend = await create(document.createElement('canvas'));
    const sim = await backend.createSim(s, 96, 96, 6000);
    sim.foodSites(flowSites(foods, 96, 96, 'dish'));
    sim.paint(foods.flat());
    sim.run(100);
    // A band of the net starves, so its tubes close and its plasm goes back.
    const flow = await sim.readFlow();
    for (let c = 0; c < 96 * 96; c++) if (Math.abs((c % 96) - 38) < 6) flow[c * 4] = 0.001;
    sim.writeFlow(flow);
    sim.run(100);
    runs.push({ agents: await sim.readAgents(), repellent: await sim.readRepellent(), flow: await sim.readFlow() });
    sim.destroy();
    backend.destroy();
  }
  const [a, b] = runs;
  expect(a?.agents.filter(alive).length).toBeGreaterThan(500);
  // Some died and came to life again, and some are on their way or in the reserve.
  expect(a?.agents.filter((v) => !alive(v)).length).toBeGreaterThan(20);
  expect(b?.agents).toEqual(a?.agents);
  expect(b?.repellent).toEqual(a?.repellent);
  // It builds the passes of both backends: a slow runner of CI needs minutes for them.
}, 480_000);
