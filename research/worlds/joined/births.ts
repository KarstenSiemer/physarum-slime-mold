// Rule G, growth where agents share cells, as a change of the shader text in memory. The app has no such rule: its own
// growth needs one agent per cell.
//
// A dead agent draws one random point of the grid per step, as the respawn of the flow does (respawn() in agents.wgsl).
// It comes to life there when the ground is not starved and the trail lies in a middle range [lo, hi]: beside plasm, not
// in a crowd and not on empty ground.
export interface Birth {
  /** The chance of a draw on such a cell. */
  chance: number;
  /** The range of the trail. */
  lo: number;
  hi: number;
}

export function swap(text: string, from: string, to: string): string {
  if (text.split(from).length !== 2) throw new Error(`not once in the shader: ${from}`);
  return text.replace(from, () => to);
}
/** A number as both shader languages read it. */
export const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** WebGPU: the variants of agents.wgsl with the flow. */
export function patchWgsl(code: string, birth?: Birth): string {
  if (!birth || !code.includes('fn respawn(')) return code;
  return swap(
    code,
    '  if (m.y < F.c.z || rand(&rng) >=',
    `  let near = textureLoad(trail, q, 0)[a.bits & 3u];
  if (m.x * m.x >= F.e.y && near >= ${f(birth.lo)} && near <= ${f(birth.hi)} && rand(&rng) < ${f(birth.chance)}) {
    return Spot(wrapPos(p), rand(&rng) * TAU, c);
  }
  if (m.y < F.c.z || rand(&rng) >=`,
  );
}

/** WebGL2: the agent pass alone (the claim points run only with one agent per cell). */
export function patchGlsl(code: string, birth?: Birth): string {
  const map = 'uniform sampler2D trail;';
  if (!birth || !code.includes('#define FLOW 1') || !code.includes('Spot respawn(') || !code.includes(map)) return code;
  // The respawn stands before the uniforms of the pass.
  const text = swap(swap(code, map, ''), 'Spot respawn(', `${map}\nSpot respawn(`);
  return swap(
    text,
    '  if (m.y < F.c.z || rand(rng) >=',
    `  float near = texelFetch(trail, q, 0)[bitsOf(a) & 3u];
  if (m.x * m.x >= F.e.y && near >= ${f(birth.lo)} && near <= ${f(birth.hi)} && rand(rng) < ${f(birth.chance)}) {
    return Spot(wrapPos(p), rand(rng) * TAU, c);
  }
  if (m.y < F.c.z || rand(rng) >=`,
  );
}
