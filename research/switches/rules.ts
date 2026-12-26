// The candidates for a switch that lets nothing through, as changes of the shader text in memory, for WebGPU and
// WebGL2. The app has none of them.
import { one, type One } from './one-rule.ts';

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
function swap(text: string, from: string, to: string, times = 1): string {
  if (text.split(from).length !== times + 1) throw new Error(`not ${times} times in the shader: ${from}`);
  return text.replaceAll(from, () => to);
}

export interface Rules {
  /**
   * Light as a door: no agent moves onto a cell whose light byte is 128 or more, no child is born there, and an agent
   * that is there dies. `blind`: a sensor on such a cell reads blocked, as on a wall. `open`: the sensors read as today.
   */
  door?: 'blind' | 'open' | undefined;
  /** The chance per step that an agent dies on a cell with full light; less light, less chance. */
  harm?: number | undefined;
  /** The least flow memory on the cells of a food: the plasm on a food never starves. */
  floor?: number | undefined;
  /** The same on the battery alone, the first food of the scene. */
  battery?: number | undefined;
  /**
   * With the flow: a cell that becomes a tube takes the memory of the tubes beside it, at most that of fresh ground.
   * Without this each new cell brings the memory of fresh ground, and a piece that is cut off never starves as a whole.
   */
  inherit?: boolean | undefined;
  /**
   * The supply, in the place of the flow memory: each tube cell gets the largest memory among itself and its neighbours
   * with a tube, less 0.5 / `steps`, and a tube on a food has 0.5. So the plasm starves, by the rules of the flow, when no
   * tube has joined it to a food for up to `steps` steps. Starved ground opens again after `reopen` steps.
   */
  supply?: { steps: number; reopen: number } | undefined;
  /** The supply rule that the switches share with the joined rules, in the place of `supply`. */
  one?: One | undefined;
}

export function wgsl(source: string, r: Rules): string {
  let code = source;
  const agents = code.includes('fn canClaim(');
  if (r.door && agents) {
    code = swap(
      code,
      'fn habitable(c: i32) -> bool { return c >= 0 && !isWall(env[c]); }',
      `fn habitable(c: i32) -> bool { return c >= 0 && !isWall(env[c]); }
fn shut(c: i32) -> bool { return ((env[c] >> 16u) & 0xffu) >= 128u; }`,
    );
    code = swap(
      code,
      'return habitable(c) && c != cellOf(a.pos)',
      'return habitable(c) && !shut(c) && c != cellOf(a.pos)',
    );
    code = swap(
      code,
      'fn openCell(c: i32) -> bool { return habitable(c)',
      'fn openCell(c: i32) -> bool { return habitable(c) && !shut(c)',
    );
    code = swap(
      code,
      'toolDistance(a.pos, P.tool.xy) < P.tool.z) || underWall(a);',
      'toolDistance(a.pos, P.tool.xy) < P.tool.z) || underWall(a) || (cellOf(a.pos) >= 0 && shut(cellOf(a.pos)));',
    );
    if (r.door === 'blind')
      code = swap(code, 'if (!habitable(c) || (SENSE_WALLS', 'if (!habitable(c) || shut(c) || (SENSE_WALLS');
  }
  if (r.harm && agents)
    code = swap(
      code,
      'alive = rand(&r) >= P.scent.w;',
      `alive = rand(&r) >= P.scent.w;
    let c = cellOf((*a).pos);
    if (c >= 0) {
      var q = rngSeed(id, 21u);
      alive = alive && rand(&q) * 255.0 >= ${f(r.harm)} * f32((env[c] >> 16u) & 0xffu);
    }`,
    );
  if (r.door && code.includes('fn divideInto('))
    code = swap(code, '} else if (occ[m] == 0u) {', '} else if (occ[m] == 0u && ((env[m] >> 16u) & 0xffu) < 128u) {');
  if (r.floor && code.includes('fn roleCode(')) {
    const vanish = '  if (m.y >= U.c.z && body < U.c.z && d * d < U.e.y) { d = U.d.x; }';
    code = swap(
      code,
      vanish,
      `  if (envOf(env[p.y * i32(W()) + p.x]).y > 0.0) { d = max(d, ${f(r.floor)}); }\n${vanish}`,
    );
  }
  if (r.battery && code.includes('fn roleCode(')) {
    const vanish = '  if (m.y >= U.c.z && body < U.c.z && d * d < U.e.y) { d = U.d.x; }';
    code = swap(
      code,
      vanish,
      `  if (envOf(env[p.y * i32(W()) + p.x]).y > 0.0 && distance(vec2f(p), U.sites[0].xy) < 9.0) { d = max(d, ${f(r.battery)}); }\n${vanish}`,
    );
  }
  if (r.inherit && code.includes('fn roleCode(')) {
    const at = '  // Only a cell with a tube conducts: food';
    code = swap(
      code,
      at,
      `  if (m.y < U.c.z && body >= U.c.z) {
    var near = 0.0;
    if (qe.x >= 0) { let n = textureLoad(memory, qe, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
    if (qw.x >= 0) { let n = textureLoad(memory, qw, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
    if (qs.x >= 0) { let n = textureLoad(memory, qs, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
    if (qn.x >= 0) { let n = textureLoad(memory, qn, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
    if (near > 0.0) { d = clamp(near, U.d.x, U.c.w); }
  }
${at}`,
    );
  }
  if (r.supply && code.includes('fn roleCode(')) {
    const from = code.indexOf('  if (m.y >= U.c.z) {\n    if (fed())');
    const to = code.indexOf('  // The tube body follows');
    if (from < 0 || to < from) throw new Error('the update of the flow memory is another one');
    code = `${code.slice(0, from)}${supplyWgsl(r.supply)}${code.slice(to)}`;
  }
  return one(code, r.one, false);
}

const share = (s: { steps: number; reopen: number }) => ({
  less: (0.5 / s.steps).toFixed(8),
  grow: (1 + Math.log(100) / s.reopen).toFixed(8),
});
/**
 * A cell that becomes a tube takes the memory of its neighbours, not that of the ground: else the edge of a tube, where cells
 * come and go, would feed a piece that is cut off.
 */
const supplyWgsl = (s: { steps: number; reopen: number }) => `  var near = 0.0;
  if (qe.x >= 0) { let n = textureLoad(memory, qe, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
  if (qw.x >= 0) { let n = textureLoad(memory, qw, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
  if (qs.x >= 0) { let n = textureLoad(memory, qs, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
  if (qn.x >= 0) { let n = textureLoad(memory, qn, 0); if (n.y >= U.c.z) { near = max(near, n.x); } }
  if (m.y >= U.c.z) {
    d = max(U.d.x, min(max(d, near), 0.5) - ${share(s).less});
    if (envOf(env[p.y * i32(W()) + p.x]).y > 0.0) { d = 0.5; }
  } else {
    d = min(U.c.w, max(d, U.d.x) * ${share(s).grow});
    let now = clamp((textureLoad(trail, p, 0)[u32(U.f.z)] - U.d.y) * U.d.z, 0.0, 1.0);
    if (m.y + U.c.y * (now - m.y) >= U.c.z) { d = max(U.d.x, near - ${share(s).less}); }
  }
`;
const supplyGlsl = (s: { steps: number; reopen: number }) => `  float near = 0.0;
  vec4 n;
  if (qe.x >= 0) { n = texelFetch(memory, qe, 0); if (n.y >= U.c.z) near = max(near, n.x); }
  if (qw.x >= 0) { n = texelFetch(memory, qw, 0); if (n.y >= U.c.z) near = max(near, n.x); }
  if (qs.x >= 0) { n = texelFetch(memory, qs, 0); if (n.y >= U.c.z) near = max(near, n.x); }
  if (qn.x >= 0) { n = texelFetch(memory, qn, 0); if (n.y >= U.c.z) near = max(near, n.x); }
  if (m.y >= U.c.z) {
    d = max(U.d.x, min(max(d, near), 0.5) - ${share(s).less});
    if (texelFetch(env, p, 0).g > 0.0) d = 0.5;
  } else {
    d = min(U.c.w, max(d, U.d.x) * ${share(s).grow});
    float now = clamp((texelFetch(trail, p, 0)[int(U.f.z)] - U.d.y) * U.d.z, 0.0, 1.0);
    if (m.y + U.c.y * (now - m.y) >= U.c.z) d = max(U.d.x, near - ${share(s).less});
  }
`;

export function glsl(source: string, r: Rules): string {
  let code = source;
  const shut = (q: string) => `texelFetch(env, ${q}, 0).b * 255.0 >= 127.5`;
  if (r.door && code.includes('bool openCell(int c)')) {
    code = swap(
      code,
      'bool openCell(int c) { return habitable(c)',
      `bool openCell(int c) { return habitable(c) && !(${shut('cellCoord(c)')})`,
    );
    code = swap(
      code,
      'toolDistance(a.xy, P.tool.xy) < P.tool.z) || underWall(a);',
      `toolDistance(a.xy, P.tool.xy) < P.tool.z) || underWall(a) || (cellOf(a.xy) >= 0 && ${shut('cellCoord(cellOf(a.xy))')});`,
    );
  }
  if (r.door && code.includes('bool canClaim(')) {
    code = swap(
      code,
      'return habitable(c) && c != cellOf(a.xy)',
      `return habitable(c) && !(${shut('cellCoord(c)')}) && c != cellOf(a.xy)`,
    );
    if (r.door === 'blind') {
      code = swap(
        code,
        'if (!habitable(c) || !clearPath(pos, p, clear)) return BLOCKED;',
        `if (!habitable(c) || ${shut('c')} || !clearPath(pos, p, clear)) return BLOCKED;`,
      );
      code = swap(code, 'if (!habitable(c)) return BLOCKED;', `if (!habitable(c) || ${shut('c')}) return BLOCKED;`);
    }
  }
  if (r.harm && code.includes('alive = rand(r) >= P.scent.w;'))
    code = swap(
      code,
      'alive = rand(r) >= P.scent.w;',
      `alive = rand(r) >= P.scent.w;
    int c = cellOf(a.xy);
    if (c >= 0) {
      uint q = rngSeed(i, 21u);
      alive = alive && rand(q) * 255.0 >= ${f(r.harm)} * floor(texelFetch(env, cellCoord(c), 0).b * 255.0 + 0.5);
    }`,
    );
  if (r.door && code.includes('int target(uint bits, int c, uint i)'))
    code = swap(
      code,
      '} else if (texelFetch(occ, cellCoord(m), 0).r < 0.5) {',
      `} else if (texelFetch(occ, cellCoord(m), 0).r < 0.5 && !(${shut('cellCoord(m)')})) {`,
      code.split('} else if (texelFetch(occ, cellCoord(m), 0).r < 0.5) {').length - 1,
    );
  const vanish = '  if (m.y >= U.c.z && body < U.c.z && d * d < U.e.y) d = U.d.x;';
  if (r.floor && code.includes(vanish))
    code = swap(code, vanish, `  if (texelFetch(env, p, 0).g > 0.0) d = max(d, ${f(r.floor)});\n${vanish}`);
  if (r.battery && code.includes(vanish))
    code = swap(
      code,
      vanish,
      `  if (texelFetch(env, p, 0).g > 0.0 && distance(vec2(p), U.sites[0].xy) < 9.0) d = max(d, ${f(r.battery)});\n${vanish}`,
    );
  const conducts =
    '  // Only a cell with a tube conducts: food that the plasmodium does not cover is open ground, as any other.';
  if (r.inherit && code.includes(vanish))
    code = swap(
      code,
      conducts,
      `  if (m.y < U.c.z && body >= U.c.z) {
    float near = 0.0;
    vec4 n;
    if (qe.x >= 0) { n = texelFetch(memory, qe, 0); if (n.y >= U.c.z) near = max(near, n.x); }
    if (qw.x >= 0) { n = texelFetch(memory, qw, 0); if (n.y >= U.c.z) near = max(near, n.x); }
    if (qs.x >= 0) { n = texelFetch(memory, qs, 0); if (n.y >= U.c.z) near = max(near, n.x); }
    if (qn.x >= 0) { n = texelFetch(memory, qn, 0); if (n.y >= U.c.z) near = max(near, n.x); }
    if (near > 0.0) d = clamp(near, U.d.x, U.c.w);
  }
${conducts}`,
    );
  if (r.supply && code.includes(vanish)) {
    const from = code.indexOf('  if (m.y >= U.c.z) {\n    if (fed())');
    const to = code.indexOf('  // The tube body follows');
    if (from < 0 || to < from) throw new Error('the update of the flow memory is another one');
    code = `${code.slice(0, from)}${supplyGlsl(r.supply)}${code.slice(to)}`;
  }
  return one(code, r.one, true);
}
