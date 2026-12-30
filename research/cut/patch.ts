// Puts a rule of rules.ts into the shaders that the engine builds, and binds the trail where the rule reads it.
import type { Simulation } from '../../src/engine/sim';
import type { Backend } from '../../src/engine/types';
import { glsl, wgsl, type Rule } from './rules';

let rule: Rule = { kind: 'old' };
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
const make = GPUDevice.prototype.createShaderModule;
GPUDevice.prototype.createShaderModule = function (d) {
  return make.call(this, { ...d, code: wgsl(d.code, rule) });
};
// eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this` below
const source = WebGL2RenderingContext.prototype.shaderSource;
WebGL2RenderingContext.prototype.shaderSource = function (shader, text) {
  source.call(this, shader, glsl(text, rule));
};

/** The rule of every shader built from now on. */
export const useRule = (r: Rule) => {
  rule = r;
};

/** `settle`, `pay`, `reborn` and the claim points of the app do not bind the trail; the rules `area` and `near` read it there. */
function bindTrail(sim: Simulation) {
  if (rule.kind !== 'area' && rule.kind !== 'near') return;
  const s = sim as unknown as Record<string, unknown> & {
    trailViews: GPUTextureView[];
    parity: number;
    trail: { texture: WebGLTexture }[];
    p: number;
  };
  if (typeof s.bind === 'function') {
    const bind = s.bind as (key: string, pipeline: unknown, resources: unknown[]) => unknown;
    s.bind = (key: string, pipeline: unknown, resources: unknown[]) => {
      if (!/^(settle|pay|reborn)\d/.test(key)) return bind.call(s, key, pipeline, resources);
      const more = [...resources];
      more[2] = s.trailViews[s.parity];
      return bind.call(s, `${key}-trail${String(s.parity)}`, pipeline, more);
    };
  } else if (typeof s.points === 'function') {
    const points = s.points as (...a: unknown[]) => unknown;
    s.points = (
      kind: number,
      dst: unknown,
      eq: unknown,
      agents?: unknown,
      unit?: unknown,
      more?: object,
      p?: unknown,
    ) => points.call(s, kind, dst, eq, agents, unit, kind === 1 ? { ...more, trail: s.trail[s.p]!.texture } : more, p);
  }
}

/** Every simulation of the backend gets the trail bound, also for the steps that Engine.load() runs. */
export function bindTrails(backend: Backend) {
  const create = backend.createSim.bind(backend);
  backend.createSim = async (...a) => {
    const sim = await create(...a);
    bindTrail(sim as unknown as Simulation);
    return sim;
  };
}
