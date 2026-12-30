// The rules of the cut that this study compares, as changes of the shader text in memory, for WebGPU and WebGL2. The app
// has only `old`. A source that a rule does not touch comes back as it is.
//
// Each candidate replaces the loop of placement(): what an alive agent in the wound of a held cut, or under a painted
// wall, does in its step.

export type Kind =
  /** The rule of the app: the first of 8 random points of the grid with an open cell outside the wound. */
  | 'old'
  /** (a) As `old`, but only a cell with living slime of the own strain counts. `draws` points. */
  | 'area'
  /** (b) Next to another agent of the own strain outside the wound, drawn by its id. */
  | 'agent'
  /** (c) Straight out of the wound, to its edge. */
  | 'edge'
  /** (d) As `area`, but the points come from a square around the agent: two wound radii to each side, then four. */
  | 'near'
  /** Control: the agents of the wound die. */
  | 'die';

export interface Rule {
  kind: Kind;
  /** Points per agent and step (`area`), or per square (`near`), or agents drawn (`agent`). */
  draws?: number;
  /** `agent`: how far from the other agent, in cells. */
  offset?: number;
  /** `near`: the step at which the wall was painted. In the app it comes with the parameters (`P.extra.w`). */
  painted?: number;
  /** The layout Center spot as this many spots on a circle, for several colonies of one strain. */
  spots?: number;
}

function swap(code: string, from: string, to: string): string {
  const parts = code.split(from);
  if (parts.length !== 2) throw new Error(`${parts.length - 1} places for: ${from.slice(0, 80)}`);
  return parts.join(to);
}

const WGSL_LOOP = `    for (var k = 0u; k < 8u; k++) {
      let p = vec2f(rand(&rng) * f32(W()), rand(&rng) * f32(H()));
      let c = cellOf(p);
      if (openCell(c) && (!cut || toolDistance(p, P.tool.xy) >= P.tool.z)) { return Spot(wrapPos(p), a.heading, c); }
    }
`;
const GLSL_LOOP = `    for (int k = 0; k < 8; k++) {
      vec2 p = vec2(rand(rng) * float(W()), rand(rng) * float(H()));
      int c = cellOf(p);
      if (openCell(c) && (!cut || toolDistance(p, P.tool.xy) >= P.tool.z)) return Spot(wrapPos(p), a.z, c);
    }
`;

const WGSL_LIVING = `// Whether cell c holds living slime of strain s: its trail is at least the low level of the strain.
fn living(c: i32, s: u32) -> bool {
  return c >= 0 && textureLoad(trail, cellCoord(u32(c)), 0)[s] >= P.slimeLow[s];
}
`;
const GLSL_LIVING = `// Whether cell c holds living slime of strain s: its trail is at least the low level of the strain.
bool living(int c, uint s) {
  return c >= 0 && texelFetch(trail, cellCoord(c), 0)[int(s)] >= P.slimeLow[int(s)];
}
`;

function wgslLoop(r: Rule): string {
  const n = r.draws ?? 8;
  const outside = '(!cut || toolDistance(p, P.tool.xy) >= P.tool.z)';
  switch (r.kind) {
    case 'area':
      return WGSL_LOOP.replace('k < 8u', `k < ${n}u`).replace(
        'openCell(c) &&',
        'openCell(c) && living(c, a.bits & 3u) &&',
      );
    case 'agent':
      return `    let s = a.bits & 3u;
    var low = 0u;
    if (s > 0u) { low = P.strainEnd[s - 1u]; }
    for (var k = 0u; k < ${n}u; k++) {
      let j = low + min(u32(rand(&rng) * f32(P.strainEnd[s] - low)), P.strainEnd[s] - low - 1u);
      let b = agents[j];
      let p = randomIn(b.pos, ${(r.offset ?? 1).toFixed(1)}, &rng);
      let c = cellOf(p);
      if ((b.bits & ALIVE) != 0u && (!cut || toolDistance(b.pos, P.tool.xy) >= P.tool.z) && openCell(c) && ${outside}) {
        return Spot(wrapPos(p), a.heading, c);
      }
    }
`;
    case 'edge':
      return `    var d = a.pos - P.tool.xy;
    if (P.cfg.z == 0u) { let z = vec2f(f32(W()), f32(H())); d -= z * round(d / z); }
    for (var k = 0u; k < 8u; k++) {
      let p = P.tool.xy + d / max(length(d), 1e-3) * (P.tool.z + (1.0 + f32(k)) * rand(&rng));
      let c = cellOf(p);
      if (openCell(c) && ${outside}) { return Spot(wrapPos(p), a.heading, c); }
    }
`;
    case 'near':
      return `    // Two squares: twice the wound to each side, then four times. Under a wall one square, which doubles from step to
    // step since the wall was painted, until it covers the grid.
    var reach = 2.0 * select(8.0, max(8.0, P.tool.z), cut);
    if (walled) { reach = min(reach * f32(1u << min(P.grid.w - ${r.painted ?? 0}u, 12u)), f32(max(W(), H()))); }
    let last = select(2.0 * reach, reach, walled);
    for (; reach <= last; reach *= 2.0) {
      for (var k = 0u; k < ${n}u; k++) {
        let p = a.pos + reach * vec2f(2.0 * rand(&rng) - 1.0, 2.0 * rand(&rng) - 1.0);
        let c = cellOf(p);
        if (!openCell(c) || (cut && toolDistance(p, P.tool.xy) < P.tool.z)) { continue; }
        if (living(c, a.bits & 3u)) { return Spot(wrapPos(p), a.heading, c); }
      }
    }
`;
    default:
      return WGSL_LOOP;
  }
}

function glslLoop(r: Rule): string {
  const n = r.draws ?? 8;
  const outside = '(!cut || toolDistance(p, P.tool.xy) >= P.tool.z)';
  switch (r.kind) {
    case 'area':
      return GLSL_LOOP.replace('k < 8', `k < ${n}`).replace('openCell(c) &&', 'openCell(c) && living(c, bits & 3u) &&');
    case 'agent':
      return `    int s = int(bits & 3u);
    uint low = s > 0 ? P.strainEnd[s - 1] : 0u;
    for (int k = 0; k < ${n}; k++) {
      uint j = low + min(uint(rand(rng) * float(P.strainEnd[s] - low)), P.strainEnd[s] - low - 1u);
      vec4 b = texelFetch(AGENTS, ivec2(int(j) % agentWidth, int(j) / agentWidth), 0);
      vec2 p = randomIn(b.xy, ${(r.offset ?? 1).toFixed(1)}, rng);
      int c = cellOf(p);
      if ((bitsOf(b) & ALIVE) != 0u && (!cut || toolDistance(b.xy, P.tool.xy) >= P.tool.z) && openCell(c) && ${outside})
        return Spot(wrapPos(p), a.z, c);
    }
`;
    case 'edge':
      return `    vec2 d = a.xy - P.tool.xy;
    if (P.cfg.z == 0u) { vec2 z = vec2(float(W()), float(H())); d -= z * floor(d / z + 0.5); }
    for (int k = 0; k < 8; k++) {
      vec2 p = P.tool.xy + d / max(length(d), 1e-3) * (P.tool.z + (1.0 + float(k)) * rand(rng));
      int c = cellOf(p);
      if (openCell(c) && ${outside}) return Spot(wrapPos(p), a.z, c);
    }
`;
    case 'near':
      return `    float reach = 2.0 * (cut ? max(8.0, P.tool.z) : 8.0);
    if (walled) reach = min(reach * float(1u << min(P.grid.w - ${r.painted ?? 0}u, 12u)), float(max(W(), H())));
    float last = walled ? reach : 2.0 * reach;
    for (; reach <= last; reach *= 2.0) {
      for (int k = 0; k < ${n}; k++) {
        float u = rand(rng);
        float v = rand(rng);
        vec2 p = a.xy + reach * vec2(2.0 * u - 1.0, 2.0 * v - 1.0);
        int c = cellOf(p);
        if (!openCell(c) || (cut && toolDistance(p, P.tool.xy) < P.tool.z)) continue;
        if (living(c, bits & 3u)) return Spot(wrapPos(p), a.z, c);
      }
    }
`;
    default:
      return GLSL_LOOP;
  }
}

/** The change of a rule for a WGSL source of the engine. */
export function wgsl(source: string, r: Rule): string {
  let code = source;
  if (r.spots && code.includes('case CENTER:'))
    code = swap(
      code,
      'case CENTER: { p = disc(center, 0.08 * m, &rng); }',
      `case CENTER: { p = disc(center + 0.27 * m * dir(f32(id % ${r.spots}u) / ${r.spots}.0 * TAU), 0.05 * m, &rng); }`,
    );
  if (!code.includes('fn placement(')) return code;
  if (r.kind === 'die') return swap(code, '  if (P.growth.x == 0u) { return false; }\n', '');
  if (r.kind === 'old') return code;
  if (r.kind === 'area' || r.kind === 'near')
    code = swap(
      code,
      'fn placement(a: Agent, id: u32) -> Spot {',
      `${WGSL_LIVING}\nfn placement(a: Agent, id: u32) -> Spot {`,
    );
  return swap(code, WGSL_LOOP, wgslLoop(r));
}

/** The same for a GLSL source. */
export function glsl(source: string, r: Rule): string {
  let code = source;
  if (r.spots && code.includes('0.08 * m')) throw new Error('several spots: WebGPU only');
  if (!code.includes('Spot placement(')) return code;
  if (r.kind === 'die') return swap(code, '  if (P.growth.x == 0u) return false;\n', '');
  if (r.kind === 'old') return code;
  const claimPoints = code.includes('gl_VertexID');
  const head = 'Spot placement(vec4 a, uint i) {';
  // The claim points declare their samplers after the tools; the agent pass too.
  if (r.kind === 'area' || r.kind === 'near') {
    code = swap(code, head, `uniform sampler2D trail;\n${GLSL_LIVING}\n${head}`);
    if (!claimPoints)
      code = swap(code, 'uniform sampler2D agentsIn;\nuniform sampler2D trail;\n', 'uniform sampler2D agentsIn;\n');
  }
  if (r.kind === 'agent') {
    const name = claimPoints ? 'agents' : 'agentsIn';
    code = swap(code, head, `uniform sampler2D ${name};\nuniform int agentWidth;\n${head}`);
    code = swap(
      code,
      claimPoints
        ? '\nuniform sampler2D agents;\nuniform sampler2D order;\nuniform int agentWidth;\n'
        : '\nuniform sampler2D agentsIn;\nuniform sampler2D trail;',
      claimPoints ? '\nuniform sampler2D order;\n' : '\nuniform sampler2D trail;',
    );
    if (!claimPoints) code = swap(code, 'uniform int agentWidth;\nuniform int mode;', 'uniform int mode;');
    return swap(code, GLSL_LOOP, glslLoop(r).replaceAll('AGENTS', name));
  }
  return swap(code, GLSL_LOOP, glslLoop(r));
}
