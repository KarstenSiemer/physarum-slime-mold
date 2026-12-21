// The levers of rules for the study of the margin of the growth front (2026-12-21), one candidate cause each. A lever is
// a change of the WGSL text on its way to the GPU: it changes no file of the app, and it exists on WebGPU only.
// margin.gpu.test.ts takes the key VITE_VARIANT=<name>[:<number>[x<number>...]][,<name>...], for example
// VITE_VARIANT=jonesOff,paidWindow:9 or VITE_VARIANT=patchSinks:8x100x0.5, and calls installRules() before it makes the
// backend. margin-rules.test.ts holds every text that a lever looks for to the shaders of the working tree.
//
// How the text gets there (read on 2026-12-21): Vite gives sim.ts the WGSL files as they are (`?raw`, no minifier). Each
// module is common.wgsl + variant(file, blocks), and every module of a pass goes through
// GPUDevice.createShaderModule(). The cache of the pipelines hangs on the device, which the backend makes after the wrap.
// No pipeline outlives the page. Every pipeline here has the layout 'auto', and sim.ts binds the exact set of bindings
// that an entry point names: a lever must neither add a binding to an entry point nor take one away (a test checks it).
//
// The levers, all but trailCap, rootDeposit, smoothSense and the rules by trail only while the rules of the growth front run:
// - jonesOff            No parent of Jones' rule gets a child. The plasm that it does not spend stays in the budget, and
//                       the front and the respawns may spend it later.
// - jonesYoung:<steps>  A child of Jones' rule only onto ground that is younger than <steps> (see the age below).
// - paidWindow:<n>      A front agent asks for a paid child only while the 5 × 5 cells around it, with its own, hold
//                       fewer than n agents of any strain. A refused agent draws no key and adds nothing to P, but it
//                       still counts into F, the cap of the credit. What is not spent goes first to the other front
//                       agents (k · P < B), then to Jones' rule in the same step, and the rest stays in the budget.
// - bodyFull:<x>        The tube body is full at x times the trail of today (trailFull x in place of 1). The low end stays.
// - gamma:<g>[x<Q0>]    f(Q) = q / (1 + q) with q = Q^g for another g than 1.8. The vein threshold is g0 / (g − 1). A
//                       larger g also lowers the target of the whole sheet, where Q is far below 1: at Q = 0.13 it is
//                       0.025 today, 0.006 with g = 2.5 and 0.002 with g = 3. That is below FLOW.half = 0.01, where agents
//                       starve and no child is born. With Q0 the curve turns around that flux: q = Q0^(1.8 − g) · Q^g, so
//                       the target at Q0 stays and only the exponent changes. The threshold holds for any factor of q.
//                       Q = 0.09 to 0.17 is an estimate for the sheet of base-crown-s1: the median D of the tube cells at
//                       a front age of 450, 800 and 1,250 steps, less what is left of the fresh memory of 0.2.
// - unsat:<cap>[x<g>[x<a>]]  f(Q) = min(a · Q^g, cap), with g = 1.8 and a = 1 if not given: then only the saturation
//                       goes, and f stays Q^1.8 at a small flux. f(1) is then 1, not 1/2. To hold f(1) = 1/2 takes
//                       a = 1/2, which also halves the target of the sheet at g = 1.8. unsat:<cap>x1.3333x0.5 is the rule
//                       min(Q^(4/3) / 2, cap): three changes at once (g, a, saturation). D may go above 1. The respawn
//                       reads at most 1, or its chance would grow with D; every other reader takes any D.
// - patchSinks:<sigma>x<period>x<share>  A tube cell can be a sink only while its square of sigma × sigma cells is open.
//                       Each square is open with the chance <share>, drawn anew every <period> steps for each strain. The
//                       flux S stays, since each sink takes S · r / R. The keys of the paid births read the same rates
//                       and follow the open squares. F, the cap of the credit, does not at once: an agent counts until its
//                       rate is exactly 0, which takes 1,255 steps after a square closes (142 with VITE_TAU=10). The
//                       sensors read what a sink takes (agents.wgsl driftOf()), so the drift of the agents changes too.
//                       The period must be long against 333 steps, the time of D (FLOW.rate), and against VITE_TAU: of
//                       squares drawn anew every 100 steps D keeps about 39 % of the swing, of 1,000 steps 95 %. A period
//                       longer than the run gives fixed squares, the strongest case.
// - push:<factor>       The chance that a cell joins the territory in a step, times the factor.
// - poresRisk:<p>x<from>x<to>x<level>  A remedy, not a cause (knowledge base, models-from-the-web.md, 1.7): on ground
//                       of an age between <from> and <to> steps an agent on a cell with D < level dies with the chance p
//                       per step more. The vein threshold g0 / (gamma − 1) = 0.0025 is no useful level: it is below
//                       FLOW.half, where starvation kills already. The deaths go back to the budget as others do.
// - trailCap:<v>        The trail of a cell never goes above v: the pass cuts it right after the deposits of the step. Many
//                       programs with these agents keep the trail in a texture that ends at 1. Agents on full ground
//                       read the same value ahead and beside, so they walk straight on. Works without the rules of the
//                       front too.
// - senseByTrail:<add>x<full>[x<p>[x<ahead>]]  The sensor distance of an agent grows with the trail of its strain in its own cell: from
//                       the setting on empty ground to the setting plus <add> cells at a trail of <full> or more. So an
//                       agent looks near at a thin rim and far on a thick tube. Works without the rules of the front too.
// - moveByTrail:<low>x<high>x<full>[x<p>[x<noise>[x<ahead>]]]  The step of an agent grows with the trail of its strain in its own cell: from <low>
//                       cells on empty ground to <high> cells at a trail of <full> or more, in place of the setting. So an
//                       agent creeps at the rim and runs in a thick tube. Only without the rule of one agent per cell.
//                       With <noise> each step is longer or shorter by a chance share of up to <noise>.
// - turnByTrail:<sa>x<ra>x<full>[x<p>]  The sensor angle and the rotation angle go from the settings on empty ground to
//                       <sa> and <ra> degrees at a trail of <full> or more.
//                       In these three rules <p> is a power of the share trail / <full>, 1 if not given. senseByTrail
//                       and moveByTrail take one more value <ahead>: they read the trail that many cells ahead of the
//                       agent, so it slows before it leaves its tube, and a lone agent does not read its own deposit.
// - smoothSense         A sensor reads the trail between the four nearest cells, by its place between them, and not the
//                       one cell it lies in. Works without the rules of the front too.
// - rootDeposit:<max>[x<cap>]  A cell with n agents gets the deposit of √min(n, <max>) agents, so that a crowd lays
//                       little more trail than a few agents do. Only without the rule of one agent per cell. With <cap>
//                       the pass also cuts the trail there, as trailCap does.
//
// The age of ground: no pass of growth or of the agents binds the front stamps (slime.wgsl alone writes them), and a lever
// can add no binding. But both bind the territory, a byte per cell of which the strains use 4 bits, and its other readers
// look at the bit of a strain only. So `push` keeps a clock in the 4 bits that are free: 15 when a cell joins its first
// territory, and one less at every step that is a multiple of a period, down to 0. The start territory begins at 15 too.
// The age counts from that step, and that is later than the front stamp: the stamp comes as soon as the trail reaches its
// low level, and the trail diffuses past the territory. In the runs base-crown-s1 to -s3 and base-start-s1 a cell joins
// 165 to 240 steps after its stamp in the mean, half of the cells after 150 to 250. (The cells with a stamp outside the
// territory over the cells that join per step give the mean; their ages give the rest.) So an age here of n steps is a
// front age of about n + 175: subtract 175 from a front age to get the number for the lever. Compare the clock with F.u32
// in the first run. It is right to half a period, 1/29 of <steps> or <to>. The dump terr.u8 then holds the clock in its
// high 4 bits.

import { FLOW } from '../../src/engine/flow';

/** The modules that a lever can change, each with a text that only this module holds, and only with the rules of the front. */
export const MODULES = {
  growth: 'fn jones(',
  flow: 'fn frontTotal(',
  sinks: 'fn tubeOut(',
  territory: 'fn addDisc(',
  agents: 'fn driftOf(',
  // The agents without the rules of the front. Only the first mark that a text holds counts (moduleOf()).
  agentsPlain: 'fn steer(',
  // The diffusion is one text with and without the rules of the front.
  diffuse: 'fn sources(',
} as const;
export type ModuleName = keyof typeof MODULES;

/** One change of a module: `find` must be in its text exactly once. `append`: functions for its end. */
export interface Patch {
  module: ModuleName;
  edits: readonly { find: string; put: string }[];
  append?: string;
  /** One of several modules of the lever: a run needs to make at least one of them. */
  oneOf?: true;
}

/** A number of a lever, with the test that it must pass. */
interface Arg {
  name: string;
  ok: (v: number) => boolean;
  rule: string;
  optional?: boolean;
}
interface Lever {
  args: readonly Arg[];
  patches: (v: readonly number[]) => Patch[];
}

/** A number as a float and as a u32 of WGSL. */
const f32 = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const u32 = (v: number) => `${v}u`;

/** The share of the trail of an agent's strain in its own cell of `full`, 1 at most, to the power p. */
const shareOf = (full: number, p: number, ahead = 0, heading = 'a.heading') => {
  const at = ahead ? `a.pos + ${f32(ahead)} * dir(${heading})` : 'a.pos';
  const share = `min(textureLoad(trail, cellXY(vec2i(floor(${at}))), 0)[s] / ${f32(full)}, 1.0)`;
  return p === 1 ? share : `pow(${share}, ${f32(p)})`;
};

const count = (name: string, least = 1): Arg => ({
  name,
  ok: (v) => Number.isInteger(v) && v >= least,
  rule: `a whole number of at least ${least}`,
});
const above = (name: string, low: number): Arg => ({ name, ok: (v) => v > low, rule: `above ${low}` });
const chance = (name: string): Arg => ({ name, ok: (v) => v > 0 && v <= 1, rule: 'above 0 and at most 1' });

/** The top of the clock of the age (4 bits). */
export const CLOCK = 15;

/**
 * The clock of the ground for ages from `from` up to `to` steps: the steps of one tick, and the highest value of the clock
 * at the age `from`. A cell joins at any phase of the tick, so the clock reaches CLOCK − k at the age k − 1/2 ticks in the
 * mean: 0 at 14.5 ticks.
 */
export function clockOf(from: number, to: number): { period: number; top: number } {
  const period = Math.max(1, Math.round(to / (CLOCK - 0.5)));
  const ticks = from > 0 ? Math.max(1, Math.round(from / period + 0.5)) : 0;
  return { period, top: CLOCK - ticks };
}

/** The clock in the free bits of the territory. */
const clockPatch = (period: number): Patch => ({
  module: 'territory',
  edits: [
    {
      find: 'out |= bits << (8u * k);',
      put: 'out |= clocked((held >> (8u * k)) & 0xffu, bits) << (8u * k);',
    },
    {
      find: 'out |= (1u << u32(disc.w)) << (8u * k);',
      put: 'out |= ((1u << u32(disc.w)) | 0xf0u) << (8u * k);',
    },
  ],
  append: `
fn clocked(before: u32, bits: u32) -> u32 {
  if ((before & 0xfu) == 0u && (bits & 0xfu) != 0u) { return bits | 0xf0u; }
  if ((bits >> 4u) != 0u && P.grid.w % ${u32(period)} == 0u) { return bits - 0x10u; }
  return bits;
}
`,
});

/** The adaptation target f(Q) of flow.wgsl. */
const POWER = 'pow(flux, vec4f(U.a.y))';

export const LEVERS: Readonly<Record<string, Lever>> = {
  jonesOff: {
    args: [],
    patches: () => [
      {
        module: 'growth',
        edits: [{ find: 'if (rand(&rng) < chance) {', put: 'if (rand(&rng) < 0.0 * chance) {' }],
      },
    ],
  },
  jonesYoung: {
    args: [count('steps', CLOCK)],
    patches: ([steps = 0]) => [
      clockPatch(clockOf(0, steps).period),
      {
        module: 'growth',
        edits: [
          {
            find: 'if (!inTerritory(m, s)) { continue; }',
            put: 'if (!inTerritory(m, s) || !youngGround(m)) { continue; }',
          },
        ],
        append: `
fn youngGround(c: i32) -> bool {
  let q = cellCoord(u32(c));
  let texel = textureLoad(territory, vec2i(q.x >> 2u, q.y), 0).x;
  return ((texel >> (8u * u32(q.x & 3) + 4u)) & 0xfu) != 0u;
}
`,
      },
    ],
  },
  paidWindow: {
    args: [count('n')],
    patches: ([n = 0]) => [
      {
        module: 'growth',
        edits: [
          {
            find: 'if (freeAround(s, q) == 0u || key(id) == 0u) { return; }',
            put: `if (freeAround(s, q) == 0u || key(id) == 0u || crowdAround(q) >= ${u32(n)}) { return; }`,
          },
        ],
        append: `
fn crowdAround(q: vec2i) -> u32 {
  var n = 0u;
  for (var dy = -2; dy <= 2; dy++) {
    for (var dx = -2; dx <= 2; dx++) {
      let m = gridCell(q + vec2i(dx, dy));
      if (m >= 0) { n += occ[m]; }
    }
  }
  return n;
}
`,
      },
    ],
  },
  bodyFull: {
    // trailLow is 0.2 and trailFull 1 (flow.ts FLOW): U.d.z = 1 / (0.8 u), and the lever makes it 1 / ((x − 0.2) u).
    args: [above('x', 0.2)],
    patches: ([x = 1]) => [
      {
        module: 'flow',
        edits: [
          {
            find: 'let presence = clamp((t - U.d.y) * U.d.z, 0.0, 1.0);',
            put: `let presence = clamp((t - U.d.y) * U.d.z * ${f32(0.8 / (x - 0.2))}, 0.0, 1.0);`,
          },
        ],
      },
    ],
  },
  gamma: {
    args: [above('g', 0), { ...above('Q0', 0), optional: true }],
    patches: ([g = FLOW.gamma, q0 = 1]) => [
      {
        module: 'flow',
        edits: [{ find: POWER, put: `${f32(q0 ** (FLOW.gamma - g))} * pow(flux, vec4f(${f32(g)}))` }],
      },
    ],
  },
  unsat: {
    args: [above('cap', 0), { ...above('g', 0), optional: true }, { ...above('a', 0), optional: true }],
    patches: ([cap = 1, g = FLOW.gamma, a = 1]) => [
      {
        module: 'flow',
        edits: [
          { find: POWER, put: `pow(flux, vec4f(${f32(g)}))` },
          { find: 'let f = qg / (1.0 + qg);', put: `let f = min(${f32(a)} * qg, vec4f(${f32(cap)}));` },
        ],
      },
      {
        module: 'agents',
        edits: [{ find: 'F.e.z * (m.x - F.e.w)', put: 'F.e.z * (min(m.x, 1.0) - F.e.w)' }],
      },
    ],
  },
  patchSinks: {
    args: [count('sigma'), count('period'), chance('share')],
    patches: ([sigma = 1, period = 1, share = 1]) => [
      {
        module: 'sinks',
        edits: [
          {
            find: 'if (tube) { weight = sinkWeight(q, c, s); }',
            put: 'if (tube && patchOpen(q, s)) { weight = sinkWeight(q, c, s); }',
          },
        ],
        append: `
fn patchOpen(q: vec2i, s: u32) -> bool {
  let draw = pcg((P.grid.w / ${u32(period)}) ^ pcg(s ^ pcg(P.cfg.x ^ 0x9a7cu)));
  let h = pcg((u32(q.x) / ${u32(sigma)}) ^ pcg((u32(q.y) / ${u32(sigma)}) ^ draw));
  return f32(h >> 8u) * (1.0 / 16777216.0) < ${f32(share)};
}
`,
      },
    ],
  },
  push: {
    args: [{ name: 'factor', ok: (v) => v >= 0 && Number.isFinite(v), rule: 'at least 0' }],
    patches: ([factor = 1]) => [
      {
        module: 'territory',
        edits: [
          {
            find: 'if (rand(&rng) < F.push[k >> 2u][k & 3u]) {',
            put: `if (rand(&rng) < ${f32(factor)} * F.push[k >> 2u][k & 3u]) {`,
          },
        ],
      },
    ],
  },
  trailCap: {
    args: [above('v', 0)],
    patches: ([v = 0]) => [
      {
        module: 'diffuse',
        edits: [
          {
            find: '*t += vec4f(counts[c]) * P.deposit;',
            put: `*t = min(*t + vec4f(counts[c]) * P.deposit, vec4f(${f32(v)}));`,
          },
        ],
      },
    ],
  },
  rootDeposit: {
    args: [above('max', 0), { ...above('cap', 0), optional: true }],
    patches: ([max = 1, cap = 0]) => [
      {
        module: 'diffuse',
        edits: [
          {
            find: '*t += vec4f(counts[c]) * P.deposit;',
            put: cap
              ? `*t = min(*t + sqrt(min(vec4f(counts[c]), vec4f(${f32(max)}))) * P.deposit, vec4f(${f32(cap)}));`
              : `*t += sqrt(min(vec4f(counts[c]), vec4f(${f32(max)}))) * P.deposit;`,
          },
        ],
      },
    ],
  },
  senseByTrail: {
    args: [
      above('add', 0),
      above('full', 0),
      { ...above('p', 0), optional: true },
      { ...above('ahead', 0), optional: true },
    ],
    patches: ([add = 0, full = 1, p = 1, ahead = 0]) =>
      (['agents', 'agentsPlain'] as const).map((module) => ({
        module,
        oneOf: true,
        edits: [
          {
            find: 'let so = P.sensorOffset[s];',
            put: `let so = P.sensorOffset[s] + ${f32(add)} * ${shareOf(full, p, ahead)};`,
          },
        ],
      })),
  },
  moveByTrail: {
    args: [
      above('low', 0),
      above('high', 0),
      above('full', 0),
      { ...above('p', 0), optional: true },
      { ...above('noise', 0), optional: true },
      { ...above('ahead', 0), optional: true },
    ],
    patches: ([low = 1, high = 1, full = 1, p = 1, noise = 0, ahead = 0]) =>
      (['agents', 'agentsPlain'] as const).map((module) => ({
        module,
        oneOf: true,
        edits: [
          {
            find: 'let p = a.pos + P.stepSize[s] * dir(h);',
            put: `let p = a.pos + mix(${f32(low)}, ${f32(high)}, ${shareOf(full, p, ahead, 'h')})${noise ? ` * (1.0 + ${f32(noise)} * (2.0 * rand(&rng) - 1.0))` : ''} * dir(h);`,
          },
        ],
      })),
  },
  turnByTrail: {
    args: [above('sa', 0), above('ra', 0), above('full', 0), { ...above('p', 0), optional: true }],
    patches: ([sa = 1, ra = 1, full = 1, p = 1]) =>
      (['agents', 'agentsPlain'] as const).map((module) => ({
        module,
        oneOf: true,
        edits: [
          {
            find: 'let sa = P.sensorAngle[s];',
            put: `let sa = mix(P.sensorAngle[s], radians(${f32(sa)}), ${shareOf(full, p)});`,
          },
          {
            find: 'let ra = P.rotationAngle[s];',
            put: `let ra = mix(P.rotationAngle[s], radians(${f32(ra)}), ${shareOf(full, p)});`,
          },
        ],
      })),
  },
  smoothSense: {
    args: [],
    patches: () =>
      (['agents', 'agentsPlain'] as const).map((module) => ({
        module,
        oneOf: true,
        edits: [{ find: 'var t = textureLoad(trail, q, 0);', put: 'var t = trailAt(p);' }],
        append: `
fn trailAt(p: vec2f) -> vec4f {
  let c = floor(p - 0.5);
  let f = p - 0.5 - c;
  let i = vec2i(c);
  return mix(
    mix(textureLoad(trail, cellXY(i), 0), textureLoad(trail, cellXY(i + vec2i(1, 0)), 0), f.x),
    mix(textureLoad(trail, cellXY(i + vec2i(0, 1)), 0), textureLoad(trail, cellXY(i + vec2i(1, 1)), 0), f.x),
    f.y,
  );
}
`,
      })),
  },
  poresRisk: {
    args: [chance('p'), count('from', 0), count('to', CLOCK), above('level', 0)],
    patches: ([p = 0, from = 0, to = 0, level = 0]) => {
      const { period, top } = clockOf(from, to);
      if (top < 1) throw new Error(`poresRisk: from ${from} is not far enough below to ${to}`);
      return [
        clockPatch(period),
        {
          module: 'agents',
          edits: [
            {
              find: 'return rand(&r) < F.e.x * F.e.y / (d * d + F.e.y);',
              put: 'return rand(&r) < F.e.x * F.e.y / (d * d + F.e.y) + poreRisk(q, d);',
            },
          ],
          append: `
fn poreRisk(q: vec2i, d: f32) -> f32 {
  let texel = textureLoad(territory, vec2i(q.x >> 2u, q.y), 0).x;
  let clock = (texel >> (8u * u32(q.x & 3) + 4u)) & 0xfu;
  return select(0.0, ${f32(p)}, clock >= 1u && clock <= ${u32(top)} && d < ${f32(level)});
}
`,
        },
      ];
    },
  },
};

/** The patches of a VITE_VARIANT. Throws for an unknown lever, a wrong number, and two levers that change one place. */
export function parseVariant(variant: string): Patch[] {
  const patches = variant.split(',').flatMap((part) => {
    const [name = '', numbers, ...rest] = part.trim().split(':');
    const lever = Object.hasOwn(LEVERS, name) ? LEVERS[name] : undefined;
    if (!lever) throw new Error(`no lever ${name}: ${Object.keys(LEVERS).join(', ')}`);
    const given = numbers === undefined ? [] : numbers.split('x');
    const least = lever.args.filter((a) => !a.optional).length;
    if (rest.length > 0 || given.length < least || given.length > lever.args.length) {
      throw new Error(`${name} takes ${lever.args.map((a) => (a.optional ? `[${a.name}]` : a.name)).join(' x ')}`);
    }
    const values = given.map((text, i) => {
      const [arg, v] = [lever.args[i], Number(text)];
      if (text.trim() === '' || !Number.isFinite(v) || !arg?.ok(v)) {
        throw new Error(`${name}: ${arg?.name ?? ''} must be ${arg?.rule ?? 'a number'}: ${text}`);
      }
      return v;
    });
    return lever.patches(values);
  });
  const seen = new Set<string>();
  for (const { module, edits } of patches) {
    for (const { find } of edits) {
      if (seen.has(`${module} ${find}`)) throw new Error(`two levers change the same place of ${module}: ${find}`);
      seen.add(`${module} ${find}`);
    }
  }
  return patches;
}

/** The module of a WGSL text, or undefined for one that no lever changes. */
export function moduleOf(code: string): ModuleName | undefined {
  return (Object.keys(MODULES) as ModuleName[]).find((name) => code.includes(MODULES[name]));
}

/** The text of a module with the patches for it. Throws when a text that a patch looks for is not in it once. */
export function rewrite(code: string, patches: readonly Patch[]): string {
  const module = moduleOf(code);
  let out = code;
  let end = '';
  for (const p of patches.filter((q) => q.module === module)) {
    for (const { find, put } of p.edits) {
      const parts = out.split(find);
      if (parts.length !== 2)
        throw new Error(`${p.module}: ${parts.length - 1} times in the shader, not once: ${find}`);
      out = parts.join(put);
    }
    end += p.append ?? '';
  }
  return out + end;
}

/**
 * Wraps createShaderModule() of `proto` (GPUDevice.prototype) for a variant, before a device makes a module. The check
 * that it returns throws when a text did not match, when a module that a lever changes was never made, when a changed
 * module does not compile, and when a device that made one reported an error: a pass that fails would do nothing in
 * silence. Call it after some steps and at the end.
 */
export function installRules(variant: string, proto: Pick<GPUDevice, 'createShaderModule'>): () => Promise<void> {
  const patches = parseVariant(variant);
  const made = new Set<ModuleName>();
  const errors: string[] = [];
  const compiled: Promise<void>[] = [];
  const devices = new WeakSet<GPUDevice>();
  const make = proto.createShaderModule;
  proto.createShaderModule = function (this: GPUDevice, d: GPUShaderModuleDescriptor) {
    const name = moduleOf(d.code);
    if (!name || !patches.some((p) => p.module === name)) return make.call(this, d);
    if (!devices.has(this)) {
      devices.add(this);
      this.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
    }
    let code: string;
    try {
      code = rewrite(d.code, patches);
    } catch (e) {
      errors.push(String(e));
      throw e;
    }
    const module = make.call(this, { ...d, code });
    made.add(name);
    compiled.push(
      module.getCompilationInfo().then((info) => {
        for (const m of info.messages) {
          if (m.type === 'error') errors.push(`${name}, line ${m.lineNum}: ${m.message}`);
        }
      }),
    );
    return module;
  };
  return async () => {
    await Promise.all(compiled);
    if (errors.length > 0) throw new Error(`VITE_VARIANT=${variant}: ${errors.join('; ')}`);
    const missing = [...new Set(patches.filter((p) => !p.oneOf).map((p) => p.module))].filter((m) => !made.has(m));
    const group = patches.filter((p) => p.oneOf).map((p) => p.module);
    if (group.length > 0 && !group.some((m) => made.has(m))) missing.push(...group);
    if (missing.length > 0) {
      throw new Error(
        `VITE_VARIANT=${variant}: the run never made ${missing.join(', ')}. Do the rules of the front run?`,
      );
    }
  };
}
