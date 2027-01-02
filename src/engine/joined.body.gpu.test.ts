// The joined rules of the body (ADR 0133) on both backends, in Chromium with real GPU APIs (ADR 0010): growth on the trail,
// the way back, and the slower starvation. joined-reference.ts is the CPU copy that this file compares with.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { defaultStrain, type Settings } from '../model/params';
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
import { FLOW, packFlow } from './flow';
import { flowStart, flowStep, type FlowGrid } from './flow-reference';
import { AgentToolKind, sourceScale } from './pack';
import { meanGrid, meanStep } from './diffuse-reference';
import { flowSites, type FoodStroke } from './sites';
import { smellOf, supplyLoss } from './supply';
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
import type { AgentState, Backend, Sim } from './types';
import { WebGpuBackend } from './webgpu';
import { BACKENDS, random, scene } from './joined-scene';

const ALIVE = 4;
const [W, H] = [64, 48];
const CELLS = W * H;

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

  it('lets a food give off a thousandth of its scent where an agent laid trail beside it, also with its switch off', async () => {
    // ADR 0153. An agent on a starving tube lays trail only now and then, and without it the food there is open. Each of the four
    // strains covers a food. The unit test of coveredFactor() has the switch on.
    const strains = [0, 1, 2, 3];
    const s = scene({ strains: strains.map((k) => defaultStrain(k, 4)), coveredFood: false, coveredFoodFactor: 0.5 });
    const sim = await make(s, 500);
    const rnd = random(8);
    const env = Uint8Array.from({ length: CELLS * 4 }, (_, i) => (i % 4 === 1 && rnd() < 0.5 ? 255 : 0));
    sim.writeEnv(env);
    for (const k of strains)
      sim.writeFlow(
        memoryOf((c) => [c % W < 32 ? 0.0005 : 0.3, 1, -1]),
        k,
      );
    const before = Float64Array.from(await sim.readScent()).filter((_, i) => i % 2 === 0);
    sim.run(1);
    const [after, counts, agents] = [await sim.readScent(), await sim.readCounts(), await sim.readAgents()];
    const held = new Uint8Array(CELLS);
    for (const a of agents) if (alive(a)) held[Math.floor(a.y) * W + Math.floor(a.x)] = 1;
    const near = (c: number, test: (q: number) => boolean) =>
      [-1, 0, 1].some((dy) =>
        [-1, 0, 1].some((dx) => test(((Math.floor(c / W) + dy + H) % H) * W + (((c % W) + dx + W) % W))),
      );
    const seen = { covered: 0, open: 0, silent: 0 };
    const source = (c: number) => {
      if (!env[c * 4 + 1]) return 0;
      const covered = near(c, (q) => strains.some((k) => (counts[q * 4 + k] ?? 0) > 0));
      if (covered) seen.covered++;
      else if (near(c, (q) => held[q] === 1)) seen.silent++;
      else seen.open++;
      return 255 * s.foodStrength * sourceScale(s) * (covered ? 0.001 : 1);
    };
    const want = meanStep(before, meanGrid(env, W, H, 'wrap', true), 3, 1 - s.scentDecay, source, s.stepOrder);
    for (let c = 0; c < CELLS; c++)
      expect(Math.abs((after[c * 2] ?? 0) - (want[c] ?? 0)), `cell ${String(c)}`).toBeLessThan(1e-4);
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(50);
  });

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

// A net at rest has a closed skin around its tubes and slime beside them (ADR 0143). It must join a new food all the same.
// Without the smell some plasm still comes through the skin by chance: over 12 seeds it reached the food after 80 to 880 steps, 460 in
// the median, and with the smell after 60 or 80. A step costs up to a second on a slow runner of CI, so the test has one seed: both
// backends give the same agents, and with the seeds 1 to 6 each gave 60 or 80 steps with the smell and none within 100 without it.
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
    const seed = 1;
    const run = async (smells: boolean) => {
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
      // Else the food starts to smell now. After 80 steps the smell is 20 at the food, so it reaches 6 cells far.
      if (smells) sim.writeSmell(smell);
      let covered = -1;
      while (sim.step < 80 && covered < 0) {
        sim.run(20);
        const flow = await sim.readFlow();
        const near = (c: number) => Math.hypot((c % w) - 47.5, Math.floor(c / w) - 45.5) < 3;
        if (flow.some((v, i) => i % 4 === 1 && v >= FLOW.bodyLow && near(i >> 2))) covered = sim.step;
      }
      sim.destroy();
      return covered;
    };
    expect(await run(true)).toBeGreaterThan(0);
    // Without the smell its skin holds the net in for longer.
    expect(await run(false)).toBe(-1);
    backend.destroy();
  },
  480_000,
);

// Both backends sort the agents themselves while they share cells (ADR 0005, ADR 0142). No rule may read the slot: the
// steps, the way back, growth on the trail and slime that repels give the bytes of a run that never sorts. The last row
// of the agents' layout holds 19 agents, so slots without an agent move too. The dish is small and the run short, since a runner of
// CI needs four times as long for a step as a Mac with the same software graphics: 500 steps on 144 × 144 cells took half of a shard.
it.each(Object.entries(BACKENDS))(
  'the joined rules give the same state on %s after 80 steps, with the agents sorted and unsorted',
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
      sim.run(60);
      // Most of the net starves, so its plasm goes back.
      const flow = await sim.readFlow();
      for (let c = 0; c < 96 * 96; c++) if (Math.abs((c % 96) - 38) < 14) flow[c * 4] = 0.001;
      sim.writeFlow(flow);
      sim.run(20);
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
    // The app sorts every 32 steps. A sort every 7 steps comes at every phase of the other rules.
    expect(await run(7)).toEqual(unsorted);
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
