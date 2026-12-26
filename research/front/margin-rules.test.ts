// The levers of margin-rules.ts against the shaders of the working tree: every text that a lever looks for is there once,
// a rewritten module differs only at these places and at its end, and no entry point gains or loses a binding (the bind
// groups of sim.ts hold the exact set). A change of a shader then breaks this test, and no run of the study in silence.
// It does not compile the WGSL: only a run on the GPU does, and there the check of installRules() reads the errors.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLOW } from '../../src/engine/flow';
import { variant } from '../../src/engine/shaders/variant';
import { CLOCK, clockOf, installRules, LEVERS, moduleOf, MODULES, parseVariant, rewrite } from './margin-rules';

const read = (file: string) => readFileSync(new URL(`../../src/engine/${file}`, import.meta.url), 'utf8');
const shader = (file: string) => read(`shaders/${file}.wgsl`);
const common = shader('common');
/** The modules with the rules of the front, assembled as Kernels does in sim.ts, and the modules without them. */
const WITH = {
  growth: common + variant(shader('growth'), ['FLOW', 'TERRITORY']),
  flow: common + variant(shader('flow'), ['TERRITORY']),
  flowEight: common + variant(shader('flow'), ['TERRITORY', 'EIGHT']),
  sinks: common + shader('sinks'),
  territory: common + shader('territory'),
  agents: common + variant(shader('agents'), ['FLOW', 'TERRITORY']),
  diffuse: common + shader('diffuse'),
};
/** The agents without the rules of the front, the module of the runs of the closed rim: only the rules by trail change it. */
const PLAIN = [[], ['FLOW']].map((on) => common + variant(shader('agents'), on));
const WITHOUT = [
  ...['growth', 'flow', 'tubes'].flatMap((f) => [[], ['FLOW'], ['EIGHT']].map((on) => common + variant(shader(f), on))),
  ...['walls', 'init', 'sort'].map((f) => common + shader(f)),
  common + shader('amount') + shader('slime'),
  common + shader('brush') + shader('paint'),
  common + shader('brush') + shader('amount') + shader('slime-paint'),
  ...['render', 'bloom', 'histogram'].map(shader),
];
const VARIANTS = [
  'jonesOff',
  'trailCap:20',
  'rootDeposit:64',
  'smoothSense',
  'rootDeposit:64x80',
  'senseByTrail:20x50',
  'senseByTrail:20x50x2x6',
  'moveByTrail:0.3x2x80',
  'moveByTrail:0.3x2x80x2',
  'moveByTrail:0.3x2x80x1x0.5',
  'moveByTrail:0.3x2x80x1x0.5x6',
  'turnByTrail:20x40x80',
  'jonesYoung:600',
  'paidWindow:9',
  'bodyFull:3',
  'gamma:2.5',
  'gamma:2.5x0.13',
  'unsat:4',
  'unsat:4x1.3333x0.5',
  'patchSinks:8x1000x0.5',
  'push:0.5',
  'poresRisk:0.01x300x1500x0.08',
  'poresRisk:0.01x0x1500x0.05',
];

/** A name before a bracket: a call, or a word as `if`. */
const CALL = /\b([A-Za-z_]\w*)\s*\(/g;

/** The bindings that each entry point names, itself or through the functions that it calls, and all calls. */
function uses(code: string) {
  const text = code.replace(/\/\/.*$/gm, '');
  const bindings = new Map([...text.matchAll(/@binding\((\d+)\)\s*var(?:<[^>]*>)?\s+(\w+)/g)].map((m) => [m[2], m[1]]));
  const bodies = new Map<string, string>();
  for (const m of text.matchAll(/\bfn\s+(\w+)\s*\(/g)) {
    let [i, depth] = [text.indexOf('{', m.index), 0];
    const from = i;
    do {
      if (text[i] === '{') depth++;
      if (text[i] === '}') depth--;
      i++;
    } while (depth > 0 && i < text.length);
    expect(depth).toBe(0);
    bodies.set(m[1] ?? '', text.slice(from, i));
  }
  const entries = [...text.matchAll(/@compute[^{]*?\bfn\s+(\w+)/g)].map((m) => {
    const [seen, done, todo] = [new Set<string>(), new Set<string>(), [m[1] ?? '']];
    for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
      for (const word of (bodies.get(f) ?? '').match(/\b[A-Za-z_]\w*/g) ?? []) {
        seen.add(word);
      }
      for (const [, call = ''] of (bodies.get(f) ?? '').matchAll(CALL)) {
        if (!bodies.has(call) || done.has(call)) continue;
        done.add(call);
        todo.push(call);
      }
    }
    const used = [...seen].flatMap((word) => bindings.get(word) ?? []).map(Number);
    return [m[1], used.sort((a, b) => a - b)] as const;
  });
  const calls = new Set([...text.matchAll(CALL)].map((m) => m[1] ?? ''));
  return { entries: new Map(entries), calls, bodies };
}

describe('the levers of rules for the margin study', () => {
  it('knows the modules with the rules of the front, and no other', () => {
    for (const [name, code] of Object.entries(WITH)) expect(moduleOf(code)).toBe(name.replace('Eight', ''));
    for (const [name, code] of Object.entries(WITH)) {
      expect(Object.values(MODULES).filter((mark) => code.includes(mark))).toHaveLength(name === 'agents' ? 2 : 1);
    }
    for (const code of WITHOUT) expect(moduleOf(code)).toBeUndefined();
  });

  it('changes the agents also without the rules of the front, by the four rules by trail alone', () => {
    const names = VARIANTS.filter((v) => parseVariant(v).some((p) => p.module === 'agentsPlain'));
    expect(new Set(names.map((v) => v.split(':')[0]))).toEqual(
      new Set(['senseByTrail', 'moveByTrail', 'turnByTrail', 'smoothSense']),
    );
    for (const code of PLAIN) {
      expect(moduleOf(code)).toBe('agentsPlain');
      expect(rewrite(code, parseVariant('unsat:4,poresRisk:0.01x300x1500x0.08'))).toBe(code);
      expect(rewrite(code, parseVariant('senseByTrail:20x50'))).toContain('+ 20.0 * min(');
      expect(rewrite(code, parseVariant('moveByTrail:0.3x2x80'))).toContain('a.pos + mix(0.3, 2.0, min(');
    }
  });

  it('assembles the modules as sim.ts does', () => {
    const sim = read('sim.ts');
    for (const line of [
      'createShaderModule({ code: common + source() })',
      "variant(this.agentsSource, territory ? ['FLOW', 'TERRITORY'] : ['FLOW'])",
      "...(sinks ? ['TERRITORY'] : []),",
      "...(eight ? ['EIGHT'] : []),",
      "const names = [...(territory ? ['FLOW', 'TERRITORY'] : flow ? ['FLOW'] : []), ...rules];",
      "this.module('territory', () => territoryWgsl)",
      "this.module('sinks', () => sinksWgsl)",
    ]) {
      expect(sim).toContain(line);
    }
  });

  it('tests every lever', () => {
    expect(new Set(VARIANTS.map((v) => v.split(':')[0]))).toEqual(new Set(Object.keys(LEVERS)));
  });

  it.each(VARIANTS)('%s changes only its places', (name) => {
    const patches = parseVariant(name);
    for (const code of [...Object.values(WITH), ...PLAIN]) {
      const mine = patches.filter((p) => p.module === moduleOf(code));
      const out = rewrite(code, patches);
      if (mine.length === 0) {
        expect(out).toBe(code);
        continue;
      }
      const before = code.split('\n');
      const end = mine.map((p) => p.append ?? '').join('');
      expect(out.endsWith(end)).toBe(true);
      const body = out.slice(0, out.length - end.length).split('\n');
      expect(body).toHaveLength(before.length);
      const edits = mine.flatMap((p) => p.edits);
      const changed = before.flatMap((line, i) => (line === body[i] ? [] : [[line, body[i]] as const]));
      // Each edit changes its text and nothing else of its line; the target f(Q) has two edits on two lines.
      expect(changed).toHaveLength(edits.length);
      for (const [line, now] of changed) {
        const edit = edits.find((e) => line.includes(e.find));
        expect(edit && line.replace(edit.find, () => edit.put)).toBe(now);
      }
      const [old, now] = [uses(code), uses(out)];
      expect(now.entries).toEqual(old.entries);
      // Every call that is new calls a function of the module or a built-in one.
      for (const call of now.calls) {
        expect(
          old.calls.has(call) ||
            now.bodies.has(call) ||
            ['min', 'mix', 'pow', 'radians', 'sqrt', 'select', 'if'].includes(call),
          call,
        ).toBe(true);
      }
      const open = (text: string) => ['(', ')', '{', '}', '[', ']'].map((c) => text.split(c).length - 1);
      const [was, is] = [open(code), open(out)];
      const more = is.map((n, i) => n - (was[i] ?? 0));
      expect([more[0], more[2], more[4]]).toEqual([more[1], more[3], more[5]]);
    }
  });

  it('finds the bindings of an entry point as sim.ts lists them', () => {
    // sim.ts GROWTH_BINDINGS with those of the flow and of the territory.
    const { entries } = uses(WITH.growth);
    expect(entries.get('jones')).toEqual([0, 1, 2, 3, 4, 6, 7, 10, 15, 16, 17, 19]);
    expect(entries.get('test')).toEqual([0, 1, 2, 3, 4, 6, 15, 16, 17, 18, 19]);
  });

  it('leaves the numbers of today at the value of today', () => {
    expect([FLOW.trailLow, FLOW.trailFull, FLOW.gamma]).toEqual([0.2, 1, 1.8]);
    const put = (v: string) => parseVariant(v)[0]?.edits[0]?.put;
    expect(put('bodyFull:1')).toContain('U.d.z * 1.0,');
    expect(put('bodyFull:4.2')).toContain('U.d.z * 0.2,');
    expect(put('push:1')).toContain('< 1.0 * F.push');
    expect(put('gamma:1.8')).toBe('1.0 * pow(flux, vec4f(1.8))');
    expect(put('gamma:1.8x0.13')).toBe('1.0 * pow(flux, vec4f(1.8))');
  });

  it('keeps the target of the sheet where a lever says so', () => {
    const today = (q: number) => q ** FLOW.gamma / (1 + q ** FLOW.gamma);
    /** The factor and the exponent of the power that a lever writes. */
    const power = (v: string) =>
      /^(?:(\S+) \* )?pow\(flux, vec4f\((\S+)\)\)$/.exec(parseVariant(v)[0]?.edits[0]?.put ?? '')?.slice(1) ?? [];
    for (const g of [1.4, 2.1, 2.5, 3]) {
      const [factor, exponent] = power(`gamma:${g}x0.13`).map(Number);
      const q = (factor ?? NaN) * 0.13 ** (exponent ?? NaN);
      expect(q / (1 + q)).toBeCloseTo(today(0.13), 12);
    }
    // Without the saturation alone the target is that of today at a small flux, and it goes on to the cap.
    expect(Number(power('unsat:4')[1])).toBe(FLOW.gamma);
    expect(parseVariant('unsat:4')[0]?.edits[1]?.put).toBe('let f = min(1.0 * qg, vec4f(4.0));');
    expect(0.13 ** FLOW.gamma / today(0.13)).toBeLessThan(1.03);
    expect(parseVariant('unsat:4x1.3333x0.5')[0]?.edits[1]?.put).toBe('let f = min(0.5 * qg, vec4f(4.0));');
  });

  it('keeps the readers of the territory to the bits of the strains', () => {
    // The clock lies in the free 4 bits: every other reader masks the bit of its strain.
    for (const code of [WITH.growth, WITH.agents, WITH.sinks]) {
      const reads = [...code.matchAll(/textureLoad\(territory,[^\n]*\n([^\n]*)/g)];
      expect(reads).toHaveLength(1);
      expect(reads[0]?.[1]).toContain('& (1u << s)) != 0u');
    }
  });

  it('sets the clock so that it ends at the age asked for', () => {
    for (const [from, to] of [
      [0, 600],
      [300, 1500],
      [1000, 4000],
    ] as const) {
      const { period, top } = clockOf(from, to);
      let [first, last, n] = [0, 0, 0];
      for (let join = 1; join <= period; join++) {
        let clock = CLOCK;
        let on = -1;
        for (let step = join; ; step++) {
          if (step > join && step % period === 0) clock--;
          if (on < 0 && clock <= top) on = step - join;
          if (clock > 0) continue;
          [first, last, n] = [first + on, last + step - join, n + 1];
          break;
        }
      }
      expect(Math.abs(first / n - from)).toBeLessThanOrEqual(period / 2 + 1);
      expect(Math.abs(last / n - to)).toBeLessThanOrEqual(15);
    }
  });

  it.each([
    ['nothing', /no lever/],
    ['constructor', /no lever/],
    ['', /no lever/],
    ['jonesOff:1', /takes/],
    ['paidWindow', /takes/],
    ['paidWindow:', /must be/],
    ['paidWindow:2.5', /must be/],
    ['patchSinks:8x100', /takes/],
    ['patchSinks:8x100x1.5', /must be/],
    ['bodyFull:0.2', /must be/],
    ['poresRisk:0.01x300x1500', /takes/],
    ['poresRisk:0.01x1500x1500x0.08', /not far enough/],
    ['gamma:2,unsat:4', /same place/],
    ['jonesYoung:600,poresRisk:0.01x0x600x0.08', /same place/],
  ])('refuses %s', (name, error) => {
    expect(() => parseVariant(name)).toThrow(error);
  });

  /** A device that keeps the texts of its modules. `error`: what its compiler says. */
  const device = (error?: string) => {
    const codes: string[] = [];
    const listeners: ((e: { error: Error }) => void)[] = [];
    const messages = error ? [{ type: 'error', lineNum: 1, message: error }] : [];
    const fake = {
      createShaderModule(d: { code: string }) {
        codes.push(d.code);
        return { getCompilationInfo: () => Promise.resolve({ messages }) };
      },
      addEventListener: (_: string, f: (e: { error: Error }) => void) => listeners.push(f),
    };
    return { codes, listeners, gpu: fake as unknown as GPUDevice };
  };

  it('rewrites the modules on their way to the device', async () => {
    const { codes, listeners, gpu } = device();
    const check = installRules('jonesOff,push:2', gpu);
    gpu.createShaderModule({ code: WITH.growth });
    gpu.createShaderModule({ code: WITH.flow });
    await expect(check()).rejects.toThrow(/never made territory/);
    gpu.createShaderModule({ code: WITH.territory });
    await check();
    expect(codes[0]).toContain('0.0 * chance');
    expect(codes[1]).toBe(WITH.flow);
    expect(codes[2]).toContain('2.0 * F.push');
    listeners[0]?.({ error: new Error('no such binding') });
    await expect(check()).rejects.toThrow(/no such binding/);
  });

  it('reports a text that does not match and a module that does not compile', async () => {
    const changed = device();
    const check = installRules('jonesOff', changed.gpu);
    const other = WITH.growth.replace('< chance)', '<= chance)');
    expect(() => changed.gpu.createShaderModule({ code: other })).toThrow(/0 times/);
    await expect(check()).rejects.toThrow(/0 times/);
    const broken = device('unresolved value');
    const second = installRules('jonesOff', broken.gpu);
    broken.gpu.createShaderModule({ code: WITH.growth });
    await expect(second()).rejects.toThrow(/unresolved value/);
  });
});
