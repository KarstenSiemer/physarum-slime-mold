// Flow in the tubes (ADR 0029), for the extended model while the setting is on. Prepended with common.wgsl.
//
// Every strain is a plasmodium of its own, with a flow of its own (ADR 0031): sim.ts runs these passes once per strain,
// with the memory and the pressure of that strain. The passes read the trail of that strain alone (U.f.z), so no flux
// passes from the tubes of one strain into the tubes of another.
//
// The network: every open cell (inside the arena, no wall) is a node with a conductivity g, and two cells that share a
// side are joined by an edge whose conductance is the harmonic mean of their conductivities. With the flow over 8
// neighbours (`//#if EIGHT`, ADR 0086) two cells that share a corner are joined too, where both cells beside the corner
// are open, and every edge has a weight (AXIS, DIAG). A food site is one
// painted food stroke, with the cells that it paints (ADR 0029, decision 17; sites.ts). A site that the plasmodium of
// the strain covers gives or takes the flux I0 at its port: the covered cell nearest the centre of the stroke, which
// the pass `sites` finds in every step. The pressure p follows Kirchhoff's law (Tero, Kobayashi and Nakagaki 2007,
// Eq. 1 to 3 and 6; several sources and sinks at once). Four pressure fields run side by side, one per lane of the
// textures: each has its own draw of which sites give and which take.
//
// `memory` holds per cell, for the strain of the pass: x the flow memory D (Tero's conductivity of a tube, 0.0001 to
// 1), y the tube body (the trail of the strain smoothed over time, 0 to 1), z the conductivity g, w the roles of a
// site at its port while the site gives or takes in at least one lane, else 0. With a supply from the foods (`//#if
// SUPPLY`, ADR 0132) w holds the supply of every other cell, as a number below 0 (common.wgsl supplyOf()). So a role is
// a value above 0. With the joined rules (`//#if JOINED`, ADR 0143) y holds the age of the wall too (bodyOf(), flux.wgsl), w
// the smell of new food beside the supply (smellOf()), and D goes up to 10.
//
// A step runs `blocks` and `sites` once for all strains, then for each strain `update` once and `pressure`
// FLOW_ITERATIONS times:
// - `blocks` and `sites`: for every site and strain its port, from the memory and the food of the step before.
// - `update`: the flux of every lane through the cell, from the pressure and the conductivities of the step before;
//   Tero's adaptation dD/dt = f(Q) − D with f(Q) = Q^gamma / (1 + Q^gamma) (2007, Eq. 5; 2010), as a mean over the
//   lanes; then the body from the trail, the new conductivity, and for a food site its roles.
// - `pressure`: one damped Jacobi iteration of Kirchhoff's law with the acceleration of a second-order Richardson
//   iteration (the pressure of the iteration before as momentum), from the pressure of the step before. With the joined
//   rules (`//#if JOINED`, ADR 0143) the solver at `solve` runs in its place, and `update` reads the flux that it keeps.
// - `takes`, only with the rules of stage 4: what the sink of each cell takes over its conductivity, for the sensors of
//   the next step (ADR 0075). sim.ts runs it at the start of that step, once per strain.
//
// The pressure stays bounded (ADR 0029, decision 6): only cells with a tube conduct, as many covered sites give as take
// in every lane, a site gives or takes nothing against a pressure beyond its limit, and only cells that conduct take
// the momentum of the iteration.

const SITES = 256; // FLOW_SITES in flow.ts
struct Flow {
  a: vec4f, // I0, gamma, rate, recover
  b: vec4f, // base, food conductivity, ghost conductivity, omega
  c: vec4f, // weight, body rate, body low, fresh memory
  d: vec4f, // memory floor, trail low, 1 / (trail full − trail low), site count
  e: vec4f, // death, half², birth, birth from (agents.wgsl)
  f: vec4f, // the first cell of the first site x, y (referenceCell()), the strain of the pass, blocks of `siteCells`
  g: vec4f, // steps that a lane keeps its roles, pressure limit of a site, 1 / (the part of it where the flux falls)
  sites: array<vec4f, SITES>, // its first cell x, y; its cells in `siteCells`: from z, w of them (sites.ts FlowSites)
//#if TERRITORY
  // The constants of the rules of stage 4 after the sites (territory.ts packTerritory()): the chances of the push, the
  // constants of the sinks (sinks.wgsl), and in x of `take` what the sinks of a strain take together, in units of I0
  // (sinks.ts packSinks()).
  push: array<vec4f, 2>,
  sinks: vec4f,
  take: vec4f,
//#endif
}

// Kirchhoff's law fixes a pressure field only up to a constant, and the field moves as a whole when the sites do not
// sum to zero: by rounding, or while a site at its pressure limit gives less than the others take. So that it stays
// near zero, the first two iterations of a step take the pressure of the reference cell off: iteration 1 off its
// result (RECENTRE = 1), and iteration 2 off the pressure before, its momentum (RECENTRE = 2). Both take the same
// value off, the pressure of that cell at the start of the step, so no pressure difference changes.
override RECENTRE: u32 = 0u;

@group(0) @binding(1) var<uniform> U: Flow;
@group(0) @binding(2) var trail: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> env: array<u32>;
@group(0) @binding(4) var memory: texture_2d<f32>;
@group(0) @binding(5) var memoryOut: texture_storage_2d<rgba32float, write>;
@group(0) @binding(6) var pressureIn: texture_2d<f32>;
@group(0) @binding(7) var pressureBefore: texture_2d<f32>;
@group(0) @binding(8) var pressureOut: texture_storage_2d<rgba32float, write>;
// The cells of every site, as indices y · W + x, the run of each site sorted by the distance to its centre. A run starts
// at a multiple of SITE_BLOCK and ends with NO_CELL up to the next one, so no block of SITE_BLOCK entries holds the
// cells of two sites (sites.ts FlowSites).
@group(0) @binding(9) var<storage, read> siteCells: array<u32>;
// Per strain and site (SITES per strain): x the port of the site in this step, y its port in the step before; −1 for
// none. `sites` writes them; `update` and `pressure` read them. With the joined rules more rows of SITES follow after the strains:
// one with x where each food smells (sourceOf()), then one with the foods that smell for the strain of the pass (`smelling`).
@group(0) @binding(10) var<storage, read_write> ports: array<vec2i>;
// Every layer of the memory before the step, for `blocks`.
@group(0) @binding(11) var memories: texture_2d_array<f32>;
// Per strain and block of `siteCells` (U.f.w blocks per strain): the first entry of the block whose cell covers its
// site, counted in the block, or −1. `blocks` writes it, `sites` reads it.
@group(0) @binding(12) var<storage, read_write> blockHits: array<i32>;
//#if TERRITORY

// The flow takes the sinks of its strain while the rules of stage 4 run (ADR 0070; ADR 0065, decision 1; ADR 0067,
// decisions 3 and 6). The lines between `//#if TERRITORY` and `//#endif` are part of the source only then (variant.ts);
// without them the source is the one of the code before, character for character. sinks.wgsl writes both buffers
// after `update` of the strain and before its `pressure`: `update` reads the state of the step before, `pressure` the
// rates and the state of this step.
@group(0) @binding(13) var<storage, read> rates: array<f32>; // per strain and cell: strain · W · H + cell
@group(0) @binding(14) var<storage, read> states: array<vec4f>; // per strain 2 (sinks.ts SINK_STATE_LANES)
// What the sink of each cell takes over the conductivity of the cell, for the sensors (`takes`, ADR 0075): the layer of
// the strain of the pass.
@group(0) @binding(15) var takeOut: texture_storage_2d<r32float, write>;
//#endif
//#if JOINED

// The solver of the joined rules (ADR 0143, `solve` below). The lines between `//#if JOINED` and `//#endif` are part of the
// source only with the joined rules, with those of EIGHT and with flux.wgsl before them; without them the source is the one
// of the code before, character for character. Each strain has buffers of its own. A pass reads one copy of the pressure
// and of the flux and writes the other.
@group(0) @binding(16) var<storage, read> presIn: array<vec4f>; // the pressure of each cell
@group(0) @binding(17) var<storage, read_write> presOut: array<vec4f>;
@group(0) @binding(18) var<storage, read> fluxIn: array<Edges>; // the flux of the own edges of each cell
@group(0) @binding(19) var<storage, read_write> fluxOut: array<Edges>;
// The roots of the conductances of the own edges of each cell, 4 half floats, 0 for no edge (GIVES).
@group(0) @binding(20) var<storage, read_write> roots: array<vec2u>;
// Per block of 8 × 8 cells the quarters with a tube, then per strain and block 1 while it works.
@group(0) @binding(21) var<storage, read_write> marks: array<u32>;
// The indirect size of `solve` (3 words) and of `links` (3), the blocks in the first and in the second list, then the lists:
// the blocks at work, and the same with the ones that stop in this step. `make` while they are made.
@group(0) @binding(22) var<storage, read_write> make: array<atomic<u32>>;
@group(0) @binding(22) var<storage, read> order: array<u32>;
// Per cell x the smell of new food, 0 to 1,000, and y the signal of it in the tubes, with a minus sign at a front (`smells`).
// `update` reads the copy of the step before and writes the other one, and `links` reads that.
@group(0) @binding(23) var smellIn: texture_2d<f32>;
@group(0) @binding(24) var smellOut: texture_storage_2d<rg32float, write>;
//#endif

const SITE_BLOCK = 64u;
const NO_CELL = 0xffffffffu;

// The cell at c as coordinates inside the grid if it is open: inside the arena and no wall. Else (−1, −1).
fn openXY(c: vec2i) -> vec2i {
  let q = cellXY(c);
  if (q.x < 0) { return q; }
  if (isWall(env[q.y * i32(W()) + q.x])) { return vec2i(-1); }
  return q;
}

// The conductivity of the cell at q (openXY), 0 for none.
fn conductivity(q: vec2i) -> f32 {
  if (q.x < 0) { return 0.0; }
  return textureLoad(memory, q, 0).z;
}

// The conductance of an edge: two half cells in series, the harmonic mean. 0 if one cell does not conduct.
fn edge(a: f32, b: f32) -> f32 {
  if (a <= 0.0 || b <= 0.0) { return 0.0; }
  return 2.0 * a * b / (a + b);
}

// The edge for the pressure iteration: both cells with the ghost conductivity; 0 without a neighbour.
fn ghostEdge(a: f32, q: vec2i) -> f32 {
  if (q.x < 0) { return 0.0; }
  return edge(a + U.b.z, textureLoad(memory, q, 0).z + U.b.z);
}
//#if EIGHT

// The flow over 8 neighbours (ADR 0086, the form of ADR 0081). The lines between `//#if EIGHT` and `//#endif` are part
// of the source only with it (variant.ts); without them the source is the one of the code before, character for
// character. An axis edge conducts AXIS times the harmonic mean of its two cells, a diagonal edge DIAG times: their
// ratio 1/√2 lets a broad flow read the same flux at 0° and 45°, and a vein of one cell conduct the same along an axis
// and along a diagonal; AXIS + 2 · DIAG = 1 keeps the conductance of a uniform sheet (flow.ts FLOW_EIGHT). U.g.w is 1
// then: no pass reads it, the CPU copy does (flow.ts packFlow()).
const AXIS = 0.414213568; // √2 − 1
const DIAG = 0.292893231; // 1 − 1/√2

// The diagonal neighbour of the cell p at p + o, as openXY() gives it, if the two cells beside the edge are open too: a
// at (p.x + o.x, p.y) and b at (p.x, p.y + o.y), as openXY() gave them. Else (−1, −1): a diagonal edge passes no corner
// of a wall.
fn diagonalXY(p: vec2i, o: vec2i, a: vec2i, b: vec2i) -> vec2i {
  if (a.x < 0 || b.x < 0) { return vec2i(-1); }
  return openXY(p + o);
}

// The size of the flux per lane over the diagonal edge from the cell whose conductivity is g and whose pressure is pc to
// the cell q (diagonalXY()), without its weight; 0 without the edge.
fn diagonalFlux(g: f32, pc: vec4f, q: vec2i) -> vec4f {
  let e = edge(g, conductivity(q));
  if (e <= 0.0) { return vec4f(0.0); }
  return abs(e * (pc - textureLoad(pressureIn, q, 0)));
}
//#endif
//#if JOINED

// The wall of a tube (ADR 0143). joined.ts names the source of each number and compares them (JOINED, joined.test.ts).
const SHEAR = 2.0;
const SHEAR_MOST = 10.0;
const THICK_TRAIL = 30.0;
const THICK_LEAST = 0.02;
const THICK_LAG = 0.002;
const WALL_TICKS = 500.0;
const WALL_EVERY = 3u;
// The smell of new food, its signal and the front (`smells`).
const SMELL = 1000.0;
const SMELL_LOSS = 10.0;
const SMELL_GROW = 0.25;
const FRONT_TAKES = 0.3;
const CLOSED_BELOW = 0.01;

// The lane w of the memory below 0 is -1 - R - 2 S: R the supply, 0 to 1, and S the smell as a whole number, 0 to 1,000 (ADR
// 0143). `smellOf` gives S and `supplyIn` gives R, which is 1 for a role, as in common.wgsl supplyOf().
fn smellOf(w: f32) -> f32 { return select(floor((-1.0 - w) * 0.5), 0.0, w >= 0.0); }
fn supplyIn(w: f32) -> f32 { return select(-1.0 - w - 2.0 * smellOf(w), 1.0, w >= 0.0); }

// The stored flux of the own edge k of the cell at q.
fn fluxOf(q: vec2i, k: i32) -> vec4f { return unpackF(fluxIn[indexOf(q)].e[k]); }

// The sum of the sizes of the fluxes over the edges of the cell p, whose conductivity is g, from the flux that the solver
// keeps (ADR 0143). An edge counts while both of its cells conduct. The flux holds its weight AXIS or DIAG.
fn carried(p: vec2i, g: f32, qe: vec2i, qw: vec2i, qs: vec2i, qn: vec2i) -> vec4f {
  var f = vec4f(0.0);
  if (g <= 0.0) { return f; }
  let qse = diagonalXY(p, vec2i(1, 1), qe, qs);
  let qnw = diagonalXY(p, vec2i(-1, -1), qw, qn);
  let qsw = diagonalXY(p, vec2i(-1, 1), qw, qs);
  let qne = diagonalXY(p, vec2i(1, -1), qe, qn);
  if (conductivity(qe) > 0.0) { f += abs(fluxOf(p, 0)); }
  if (conductivity(qs) > 0.0) { f += abs(fluxOf(p, 1)); }
  if (conductivity(qse) > 0.0) { f += abs(fluxOf(p, 2)); }
  if (conductivity(qsw) > 0.0) { f += abs(fluxOf(p, 3)); }
  if (conductivity(qw) > 0.0) { f += abs(fluxOf(qw, 0)); }
  if (conductivity(qn) > 0.0) { f += abs(fluxOf(qn, 1)); }
  if (conductivity(qnw) > 0.0) { f += abs(fluxOf(qnw, 2)); }
  if (conductivity(qne) > 0.0) { f += abs(fluxOf(qne, 3)); }
  return f;
}
//#endif

// The port of site i for the strain of the pass in this step, or −1: the first cell of its list that held food and a
// tube of the strain in the step before (`sites`).
fn port(i: i32) -> i32 {
  return ports[i32(U.f.z) * SITES + i].x;
}

// Whether a flux runs between foods: at least two food sites gave or took in the step before (their roles are in the
// memory at their ports of that step). Without it no cell adapts: the flow memory keeps its values, so no cell becomes
// a starved cell. The agents still follow the memory that they find (agents.wgsl starved()): on fresh ground one of
// 20,000 starves per step.
fn fed() -> bool {
//#if TERRITORY
  // While the rules of stage 4 run, also while the front of the strain took flux in the step before (ADR 0067,
  // decision 6): the state of the strain still holds it, since sinks.wgsl `state` runs after this pass.
  if (states[u32(U.f.z) * 2u + 1u].x != 0.0) { return true; }
//#endif
  var found = 0;
  for (var i = 0; i < SITES; i++) {
    let c = ports[i32(U.f.z) * SITES + i].y;
    if (c >= 0 && textureLoad(memory, cellCoord(u32(c)), 0).w > 0.0) {
      found++;
      if (found == 2) { return true; }
    }
  }
  return false;
}

// The roles of a site's cell as a sign per lane: +1 gives, −1 takes, 0 neither.
fn roleSigns(code: f32) -> vec4f {
  let c = u32(code);
  let d = vec4u(c % 3u, (c / 3u) % 3u, (c / 9u) % 3u, (c / 27u) % 3u);
  return vec4f(d == vec4u(1u)) - vec4f(d == vec4u(2u));
}

// Whether the plasmodium of the strain covers site i: a cell of the site held food and a tube of the strain in the
// step before. Every cell reads the same ports, so all cells see the same covered sites.
fn covered(i: i32) -> bool {
  return port(i) >= 0;
}

// The roles of the food site whose port is p, as a number whose digit k in base 3 is its role in lane k: 1
// gives, 2 takes, 0 neither (flowRoles() in flow.ts has the rule and the reasons). Only covered sites get a role, and
// only two or more of them. Two sites: the first gives and the other takes. More: a hash orders the covered sites
// anew every U.g.x steps, each lane at another time; the first half gives, the second half takes, and with an odd
// count the last one does neither.
fn roleCode(p: vec2i) -> f32 {
  let n = i32(U.d.w);
  var cover: array<bool, SITES>;
  var count = 0;
  var first = -1;
  var mine = -1;
  let c = p.y * i32(W()) + p.x;
  for (var i = 0; i < n; i++) {
    cover[i] = covered(i);
    if (cover[i]) {
      count++;
      if (first < 0) { first = i; }
      if (port(i) == c) { mine = i; }
    }
  }
  if (mine < 0 || count < 2) { return 0.0; }
  let pairs = count / 2;
  let hold = u32(U.g.x);
  var code = 0.0;
  var unit = 1.0;
  for (var k = 0u; k < 4u; k++) {
    var digit = 0.0;
    if (count == 2) {
      digit = select(2.0, 1.0, mine == first);
    } else {
      let epoch = (P.grid.w + k * hold / 4u) / hold;
      let salt = pcg(epoch ^ pcg((k + 1u) ^ pcg(P.cfg.x ^ 0x1abu)));
      let h = pcg(u32(mine) ^ salt);
      var rank = 0;
      for (var j = 0; j < n; j++) {
        if (!cover[j] || j == mine) { continue; }
        let other = pcg(u32(j) ^ salt);
        if (other < h || (other == h && j < mine)) { rank++; }
      }
      if (rank < pairs) { digit = 1.0; } else if (rank < 2 * pairs) { digit = 2.0; }
    }
    code += digit * unit;
    unit *= 3.0;
  }
  return code;
}

// The share of its flux that the site at this port gives or takes, per lane: all of it while its pressure lies within
// the limit U.g.y of the mean pressure of the sites, on the side it pushes to, and none beyond. The mean of a lane
// runs over every site that gives or takes in at least one lane, also over a site that rests in this lane. So a
// site that no tube joins to the others stops, and its part of the network does not run away from the rest.
fn headroom(pc: vec4f, signs: vec4f) -> vec4f {
  let n = i32(U.d.w);
  var level = vec4f(0.0);
  var count = 0.0;
  for (var i = 0; i < n; i++) {
    let c = port(i);
    if (c < 0) { continue; }
    let s = cellCoord(u32(c));
    if (textureLoad(memory, s, 0).w > 0.0) {
      level += textureLoad(pressureIn, s, 0);
      count += 1.0;
    }
  }
  if (count > 0.0) { level /= count; }
  return clamp((U.g.y - signs * (pc - level)) * U.g.z, vec4f(0.0), vec4f(1.0));
}
//#if TERRITORY

// What the sinks of strain s take together while its front takes flux: S = U.take.x · I0 for each covered port, at
// least one (ADR 0100; ADR 0093, `feed=flux`), the covered ports P from the state.
fn frontTotal(s: u32) -> f32 { return U.take.x * U.a.x * max(1.0, states[s * 2u].w); }

// What the sink of the tube cell c takes in this step while the front of the strain takes flux (ADR 0070): the share
// S · r / R of S (frontTotal()), with its rate r as R counted it, in steps of 2^-16 rounded to the nearest (ADR 0067,
// decision 3), and R from the state.
fn taken(c: i32) -> f32 {
  let s = u32(U.f.z);
  let total = frontTotal(s);
  let steps = u32(abs(rates[s * W() * H() + u32(c)]) * 16777216.0);
  let r = f32((steps + 128u) >> 8u) * (1.0 / 65536.0);
  return total * r / states[s * 2u].x;
}

// What the sinks of the strain take and what its sources give at the cell p, whose conductivity is g, in this step
// (ADR 0070): nothing while its front takes no flux (sinks.wgsl `state`). Else the sinks take S together, each tube
// cell its share (taken()). The covered ports give S in equal shares, and without one every tube cell gives S / C, C
// the tube cells. So the sources give what the sinks take, up to the rounding of the floats.
fn sinksAndSources(p: vec2i, g: f32) -> f32 {
  let s = u32(U.f.z);
  if (states[s * 2u + 1u].x == 0.0) { return 0.0; }
  // R, C, N and the covered ports P.
  let sums = states[s * 2u];
  let total = frontTotal(s);
  let c = p.y * i32(W()) + p.x;
  var q = 0.0;
  if (g > 0.0) {
    q -= taken(c);
    if (sums.w == 0.0) { q += total / sums.y; }
  }
  // Only a cell with food is the port of a site.
  if (sums.w > 0.0 && envOf(env[c]).y > 0.0) {
    for (var i = 0; i < i32(U.d.w); i++) {
      if (port(i) == c) { q += total / sums.w; }
    }
  }
  return q;
}
//#endif

// The cell whose pressure the first two iterations of a step take off (RECENTRE): the port of the first site that
// gives or takes, so a cell of the network. A cell of a site without a role can lie outside the network or under a
// wall, and a closed cell holds no pressure: with its pressure nothing would be taken off, and the field would move
// away from zero. Without a site that gives or takes, no flux runs: then the cell of the uniform block, the first cell
// of the first site.
fn referenceCell() -> vec2i {
  let n = i32(U.d.w);
  for (var i = 0; i < n; i++) {
    let c = port(i);
    if (c < 0) { continue; }
    let s = cellCoord(u32(c));
    if (textureLoad(memory, s, 0).w > 0.0) { return s; }
  }
  return vec2i(U.f.xy);
}

// The port of every site for every strain (ADR 0029, decision 17) is the first entry of the site's list whose cell is
// open and holds food and a tube of the strain in the memory before the step, so the covered cell nearest the centre
// of the stroke; −1 if the strain covers no cell of the site. Food painted over a wall stays under it: such a cell is
// closed, holds no tube after a step, and takes no role in `update`. Both passes run with the block of the first
// strain: every strain has the same sites and the same level of the tube body. One invocation alone would look at the
// cells of a large site that no tube covers one after the other, in every step; so the list is cut into blocks.
//
// `blocks`: one invocation per block of SITE_BLOCK entries and strain, the strain in gid.y. It finds the first entry of
// the block that covers its site. With the joined rules a row more runs after the strains, here and in `sites`, which asks for
// no tube: it finds the open food nearest the centre, where a food smells (sourceOf(), ADR 0143).
@compute @workgroup_size(64)
fn blocks(@builtin(global_invocation_id) gid: vec3u) {
  let b = gid.x;
  let n = u32(U.f.w);
  if (b >= n) { return; }
  let bare = gid.y == textureNumLayers(memories);
  var hit = -1;
  for (var o = 0u; o < SITE_BLOCK; o++) {
    let c = siteCells[b * SITE_BLOCK + o];
    if (c == NO_CELL) { break; }
    let e = env[c];
    if (!isWall(e) && envOf(e).y > 0.0 && (bare || textureLoad(memories, cellCoord(c), gid.y, 0).y >= U.c.z)) {
      hit = i32(o);
      break;
    }
  }
  blockHits[gid.y * n + b] = hit;
}

// The first entry of the site of the workgroup that covers it: its index in the list, or NO_CELL.
var<workgroup> least: atomic<u32>;

// `sites`: one workgroup of 64 invocations per site and strain, the site in the workgroup's x and the strain in its y.
// Each invocation looks at every 64th block of the site, from its own, up to the first block with a hit; the least
// entry of these hits is the port. The port of the step before moves to y: `fed` reads the roles there.
@compute @workgroup_size(64)
fn sites(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) lane: u32) {
  if (lane == 0u) { atomicStore(&least, NO_CELL); }
  workgroupBarrier();
  let i = wg.x;
  let n = u32(U.f.w);
  if (i < u32(U.d.w)) {
    let first = u32(U.sites[i].z) / SITE_BLOCK;
    let end = (u32(U.sites[i].z) + u32(U.sites[i].w) + SITE_BLOCK - 1u) / SITE_BLOCK;
    for (var b = first + lane; b < end; b += 64u) {
      let hit = blockHits[wg.y * n + b];
      if (hit >= 0) {
        atomicMin(&least, b * SITE_BLOCK + u32(hit));
        break;
      }
    }
  }
  workgroupBarrier();
  if (lane == 0u) {
    let k = wg.y * u32(SITES) + i;
    let j = atomicLoad(&least);
    var found = -1;
    if (j != NO_CELL) { found = i32(siteCells[j]); }
    ports[k] = vec2i(found, ports[k].x);
  }
}

//#if SUPPLY
// The supply from the foods (ADR 0132), a rule of this app. The lines between `//#if SUPPLY` and `//#endif` are part of
// the source only while Supply reach is above 0 (variant.ts). One hop goes 3 cells far in a step.
const HOP = 3;
// The part of the full supply that a hop over thin trail costs, in place of P.electrode.z.
const THIN_LOSS = 0.37;
// Below this part of the low level of a tube a cell holds no plasm, and below this part of the full level it is thin.
const NO_PLASM = 0.45;
const THIN = 0.4;

// The cell at c if the supply can pass it: open, and with Light shuts the way not lit. Else (−1, −1).
fn passXY(c: vec2i) -> vec2i {
  let q = openXY(c);
//#if SHUT
  if (q.x >= 0 && isShut(env[q.y * i32(W()) + q.x])) { return vec2i(-1); }
//#endif
  return q;
}

// The part of the reach that is left at the open cell p, whose trail of the strain is t, after this step: all of it on
// a covered food (`fed`), and on all plasm while the strain covers no food. Else the most that one of the 8 cells at a
// distance of a hop had in the step before, less the loss of the hop, if the cells between are open. Nothing where no
// plasm lies.
fn supply(p: vec2i, t: f32, fed: bool) -> f32 {
  if (fed) { return 1.0; }
  if (t < NO_PLASM * U.d.y || passXY(p).x < 0) { return 0.0; }
//#if JOINED
  let covers = ports[smellOfFood(0)].y > 0;
//#else
  var covers = false;
  for (var i = 0; i < i32(U.d.w) && !covers; i++) { covers = covered(i); }
//#endif
  if (!covers) { return 1.0; }
  var left = 0.0;
  for (var k = 0; k < 9; k++) {
    let o = vec2i(k % 3 - 1, k / 3 - 1);
    let q = passXY(p + HOP * o);
    if (k == 4 || q.x < 0) { continue; }
    var way = true;
    for (var j = 1; j < HOP; j++) { way = way && passXY(p + j * o).x >= 0; }
//#if JOINED
    if (way) { left = max(left, supplyIn(textureLoad(memory, q, 0).w)); }
//#else
    if (way) { left = max(left, supplyOf(textureLoad(memory, q, 0).w)); }
//#endif
  }
  let thin = t < THIN * (U.d.y + 1.0 / U.d.z);
//#if JOINED
  return max(0.0, exactly(left - select(P.electrode.z, THIN_LOSS, thin)));
//#else
  return max(0.0, left - select(P.electrode.z, THIN_LOSS, thin));
//#endif
}
//#if JOINED

// Whether the cell q holds a tube before the step.
fn tubeOn(q: vec2i) -> bool { return q.x >= 0 && textureLoad(memory, q, 0).y >= U.c.z; }

// Where the food of site i smells: its open cell with food nearest the centre of the stroke, with a tube or without one, or −1. So
// a food that lost its middle, or has a wall over it, smells from what is left of it.
fn sourceOf(i: i32) -> i32 { return ports[i32(arrayLength(&ports)) - 2 * SITES + i].x; }

// Where entry i of the list of the foods that smell lies (`smelling`): x the cell of the food number i that smells, −1 behind the last one.
// y of entry 0: how many foods the strain covers.
fn smellOfFood(i: i32) -> i32 { return i32(arrayLength(&ports)) - SITES + i; }

// Whether the open cell p is a source of the smell of the food whose cell sourceOf() is at c. The hops of the smell are 3 cells long, so
// the 3 x 3 cells around c start it, and the hops reach every cell. Where a wall or the border closes one of them, the cells at a
// distance of 2 start it too, each if the cell between is open: else a third of the rows beside a wall would never smell.
fn startsAt(p: vec2i, c: vec2i) -> bool {
  var o = p - c;
  let n = vec2i(P.grid.xy);
  if (P.cfg.z == 0u) { o = (o + n + n / 2) % n - n / 2; }
  let far = max(abs(o.x), abs(o.y));
  if (far != 2) { return far < 2; }
  if (openXY(c + select(o, o / 2, abs(o) == vec2i(2))).x < 0) { return false; }
  for (var k = 0; k < 9; k++) {
    if (openXY(c + vec2i(k % 3 - 1, k / 3 - 1)).x < 0) { return true; }
  }
  return false;
}

// The smell of new food and its signal at the open cell p after this step (ADR 0143). m: the memory of p, `food`: p holds food.
//
// A food smells while the strain does not hold it: no tube covers it, or its tube is not joined to the other foods, so its pressure
// lies at its limit. The smell spreads through the open ground of the arena, one hop of HOP cells per step, and loses SMELL_LOSS with each
// hop in every direction (the upwind step of |grad S| = loss, Rouy and Tourin 1992). At the food it grows by SMELL_GROW per step.
// Plasm that smells it passes the news on through its tubes: the signal falls with the loss of the supply. Where living plasm smells
// the food stronger than all news around it, it is a front: it takes flux (`pushed`), so a new arm grows there and nowhere else.
fn smells(p: vec2i, m: vec4f, food: bool) -> vec2f {
  if (ports[smellOfFood(0)].x < 0) { return vec2f(0.0); }
  let held = ports[smellOfFood(0)].y;
  var source = false;
  for (var i = 0; i < SITES && !source; i++) {
    let c = ports[smellOfFood(i)].x;
    if (c < 0) { break; }
    source = startsAt(p, cellCoord(u32(c)));
  }
  let tube = tubeOn(p);
  var ns = 0.0;
  var ew = 0.0;
  var near = 0.0;
  for (var k = 0; k < 9; k++) {
    if (k == 4) { continue; }
    let o = vec2i(k % 3 - 1, k / 3 - 1);
    let n = openXY(p + o);
    if (tubeOn(n)) { near = max(near, abs(textureLoad(smellIn, n, 0).y)); }
    let q = openXY(p + HOP * o);
    if (q.x < 0) { continue; }
    var way = true;
    var full = true;
    for (var j = 1; j < HOP; j++) {
      let b = openXY(p + j * o);
      way = way && b.x >= 0;
      full = full && tubeOn(b);
    }
    if (!way) { continue; }
    let far = textureLoad(smellIn, q, 0).xy;
    if (o.x == 0) { ns = max(ns, far.x); }
    if (o.y == 0) { ew = max(ew, far.x); }
    // A hop of the signal stays in the tube. Only ground without a tube hears it from every tube.
    if ((full || !tube) && tubeOn(q)) { near = max(near, abs(far.y)); }
  }
  let was = textureLoad(smellIn, p, 0).x;
  let gap = exactly(abs(ns - ew));
  var s = max(ns, ew) - SMELL_LOSS;
  if (gap < SMELL_LOSS) {
    let root = exactly(sqrt(exactly(2.0 * SMELL_LOSS * SMELL_LOSS - exactly(gap * gap))));
    s = exactly(0.5 * exactly(exactly(ns + ew) - root));
  }
  s = max(s, 0.0);
  if (source) { s = max(s, min(exactly(was + SMELL_GROW), SMELL)); }
  var signal = max(0.0, exactly(near - exactly(SMELL * P.electrode.z)));
  let lives = tube && m.x >= CLOSED_BELOW;
  if (lives) { signal = max(signal, s); }
  let front = lives && !food && held >= 2 && was > near && signal > 0.0;
  return vec2f(s, select(signal, -signal, front));
}

// `smelling`: the foods that smell for the strain of the pass in this step, once for all cells, since each cell needs them (ADR 0152).
// The strains run one after the other, so one list serves them all.
@compute @workgroup_size(1)
fn smelling() {
  let sites = i32(U.d.w);
  var level = vec4f(0.0);
  var held = 0.0;
  for (var i = 0; i < sites; i++) {
    if (covered(i)) {
      level = exact(level + presIn[port(i)]);
      held += 1.0;
    }
  }
  level = exact(level / max(1.0, held));
  var n = 0;
  for (var i = 0; i < sites; i++) {
    if (covered(i)) {
      if (held < 2.0) { continue; }
      let off = abs(exact(presIn[port(i)] - level));
      if (max(max(off.x, off.y), max(off.z, off.w)) < U.g.y - 1.0 / U.g.z) { continue; }
    }
    // A food of which no open cell is left has no smell.
    let cell = sourceOf(i);
    if (cell < 0) { continue; }
    ports[smellOfFood(n)] = vec2i(cell, i32(held));
    n++;
  }
  if (n < SITES) { ports[smellOfFood(n)] = vec2i(-1, i32(held)); }
}
//#endif

//#endif
@compute @workgroup_size(8, 8)
fn update(@builtin(global_invocation_id) gid: vec3u) {
  let p = vec2i(gid.xy);
  if (p.x >= i32(W()) || p.y >= i32(H())) { return; }
  if (openXY(p).x < 0) {
//#if SUPPLY
    // A closed cell has no supply, also not in the step after its wall is erased.
    textureStore(memoryOut, p, vec4f(U.c.w, 0.0, 0.0, -1.0));
//#if JOINED
    // And no smell.
    textureStore(smellOut, p, vec4f(0.0));
//#endif
//#else
    textureStore(memoryOut, p, vec4f(U.c.w, 0.0, 0.0, 0.0));
//#endif
    return;
  }
  let m = textureLoad(memory, p, 0);
  let qe = openXY(p + vec2i(1, 0));
  let qw = openXY(p + vec2i(-1, 0));
  let qs = openXY(p + vec2i(0, 1));
  let qn = openXY(p + vec2i(0, -1));
  // The flux through the cell per lane: half the sum of the absolute fluxes over its edges.
//#if JOINED
  var flux = carried(p, m.z, qe, qw, qs, qn);
//#else
  let pc = textureLoad(pressureIn, p, 0);
  var flux = vec4f(0.0);
  let ge = edge(m.z, conductivity(qe));
  let gw = edge(m.z, conductivity(qw));
  let gs = edge(m.z, conductivity(qs));
  let gn = edge(m.z, conductivity(qn));
  if (ge > 0.0) { flux += abs(ge * (pc - textureLoad(pressureIn, qe, 0))); }
  if (gw > 0.0) { flux += abs(gw * (pc - textureLoad(pressureIn, qw, 0))); }
  if (gs > 0.0) { flux += abs(gs * (pc - textureLoad(pressureIn, qs, 0))); }
  if (gn > 0.0) { flux += abs(gn * (pc - textureLoad(pressureIn, qn, 0))); }
//#if EIGHT
  // Over 8 edges (ADR 0086): the 4 axis edges with the weight AXIS, the 4 diagonal edges with DIAG.
  let across = diagonalFlux(m.z, pc, diagonalXY(p, vec2i(1, 1), qe, qs))
    + diagonalFlux(m.z, pc, diagonalXY(p, vec2i(-1, -1), qw, qn))
    + diagonalFlux(m.z, pc, diagonalXY(p, vec2i(-1, 1), qw, qs))
    + diagonalFlux(m.z, pc, diagonalXY(p, vec2i(1, -1), qe, qn));
  flux = AXIS * flux + DIAG * across;
//#endif
//#endif
  flux *= 0.5;
//#if JOINED
  // The wall grows with the square of the shear of the flow: what D goes to is the mean of Q² over two lanes, over SHEAR² √D
  // (ADR 0143). exact() marks each step, for the bits of WebGL2. When the roles of a lane change, a wave runs through the net
  // for about 150 steps, and its flux is wrong. So the wall reads the two lanes whose roles are older (ADR 0152; settledLanes()
  // in ../flow.ts). This is the flux of the step before: hence the one step less.
  let hold = u32(U.g.x);
  let age = (vec4u(P.grid.w + hold - 1u) + vec4u(0u, 1u, 2u, 3u) * hold / 4u) % hold;
  let settled = select(vec4f(0.0), vec4f(1.0), age >= vec4u(hold / 2u));
  let power = exact(flux * flux) * settled;
  let root = exactly(sqrt(max(m.x, U.d.x)));
  let most = exactly(sumOf(power.xxxx, power.yyyy, power.zzzz, power.wwww).x * (0.5 / (SHEAR * SHEAR)));
  let mean = min(SHEAR_MOST, exactly(most * exactly(1.0 / root)));
//#else
  // f(Q) per lane and its mean. pow(0, gamma) is 0 by hand: not every GPU gives it.
  let qg = select(pow(flux, vec4f(U.a.y)), vec4f(0.0), flux <= vec4f(0.0));
  let f = qg / (1.0 + qg);
  let mean = (f.x + f.y + f.z + f.w) * 0.25;
//#endif
  // A cell that held a tube adapts while a flux runs between foods (Tero 2007, Eq. 5). Ground without a tube has at
  // most the memory of fresh ground: a larger memory falls to it at once. A smaller one stays, so starved ground stays
  // marked; the mark fades slowly, up to the memory of fresh ground. A starved tube that vanishes leaves its ground at
  // the floor of the memory (below, ADR 0054), so every such cell holds the same mark for the same time.
  var d = m.x;
  if (m.y >= U.c.z) {
    if (fed()) { d = max(U.d.x, d + U.a.z * (mean - d)); }
    // With the joined rules (ADR 0133) a tube takes back the memory of fresh ground while no flux runs between foods.
    else if (P.electrode.w > 0.0) { d = max(d, d + U.a.z * (U.c.w - d)); }
  } else {
    d = min(U.c.w, max(d, U.d.x) * (1.0 + U.a.w));
  }
  // The tube body follows the plasmodium of the strain, which the trail of the strain shows (ADR 0031).
  let t = textureLoad(trail, p, 0)[u32(U.f.z)];
  let presence = clamp((t - U.d.y) * U.d.z, 0.0, 1.0);
//#if JOINED
  let old = bodyOf(m.y);
  let next = old + U.c.y * (presence - old);
  let tube = next >= U.c.z;
  // Each tube that goes leaves the mark, not only a starved one (ADR 0143).
  if (m.y >= U.c.z && !tube) { d = U.d.x; }
  // An arm that grows to new food takes marked ground as fresh ground (ADR 0143).
  let led = smellOf(m.w) > 0.0;
  if (m.y < U.c.z && tube && led) { d = max(d, U.c.w); }
  // The wall of a tube gets a tick older every WALL_EVERY steps, up to WALL_TICKS. The tube of a new arm counts from WALL_TICKS + 1
  // on, up to twice as far: so its wall is old at once, and agents.wgsl stopped() knows the arm.
  var ticks = 0.0;
  if (tube) {
    let was = floor(m.y * 0.5);
    let tick = select(0.0, 1.0, P.grid.w % WALL_EVERY == 0u);
    if (led && was <= WALL_TICKS) { ticks = WALL_TICKS + 1.0; }
    else { ticks = min(select(WALL_TICKS, 2.0 * WALL_TICKS + 1.0, was > WALL_TICKS), was + tick); }
  }
  let held = exactly(min(next, 1.0) + 2.0 * ticks);
  // The body as the next step will read it, for the thickness below. `tube` tells whether a tube is here: the sum can round the
  // body to just below the level.
  let body = bodyOf(held);
//#else
  let body = m.y + U.c.y * (presence - m.y);
  if (m.y >= U.c.z && body < U.c.z && d * d < U.e.y) { d = U.d.x; }
//#endif
  // Only a cell with a tube conducts: food that the plasmodium does not cover is open ground, as any other. Else it
  // would hold a pressure of its own beside the network (ADR 0029, decision 6).
  let food = envOf(env[p.y * i32(W()) + p.x]).y > 0.0;
  var g = 0.0;
//#if JOINED
  if (tube) {
    // The thickness h of the tube, from the plasm that it holds. A tube stands in g with its old h, and it follows slowly. A new
    // tube starts with the h of its trail.
    let share = min(1.0, exactly(t * (1.0 / THICK_TRAIL)));
    let aim = max(THICK_LEAST, exactly(share * share));
    var h = aim;
    if (!food && m.y >= U.c.z && m.z > 0.0) {
      let full = exactly(old * exactly(U.b.x + m.x));
      h = clamp(exactly(m.z * exactly(1.0 / full)), 0.0, 1.0);
      h = exactly(h + exactly(THICK_LAG * exactly(aim - h)));
    }
    g = body * select(exactly(exactly(U.b.x + d) * h), U.b.y, food);
  }
//#else
  if (body >= U.c.z) { g = body * select(U.b.x + d, U.b.y, food); }
//#endif
  // The roles, if this cell is the port of a food site that the plasmodium covers (roleCode()).
  var code = 0.0;
//#if JOINED
  // A port whose tube vanishes in this step has no role. Its block can stop, and `links` clears only the copy of the
  // pressure that the first pass of `solve` reads: the next pass would read an old pressure there (meanLevel()).
  if (food && m.y >= U.c.z && g > 0.0) { code = roleCode(p); }
//#else
  if (food && m.y >= U.c.z) { code = roleCode(p); }
//#endif
//#if SUPPLY
//#if JOINED
  let smell = smells(p, m, food);
  // S counts only where the smell itself is as strong as the signal: on the way of the new arm, not in the whole net.
  let nose = select(0.0, floor(smell.x), smell.x >= abs(smell.y));
  if (code == 0.0) { code = exactly(exactly(-1.0 - supply(p, t, food && m.y >= U.c.z)) - 2.0 * nose); }
  textureStore(smellOut, p, vec4f(smell, 0.0, 0.0));
//#else
  if (code == 0.0) { code = -1.0 - supply(p, t, food && m.y >= U.c.z); }
//#endif
//#endif
//#if JOINED
  textureStore(memoryOut, p, vec4f(d, held, g, code));
//#else
  textureStore(memoryOut, p, vec4f(d, body, g, code));
//#endif
}

//#if JOINED
// The solver of the joined rules (ADR 0143). The flux of every edge is a state of its own. It follows the drop of the
// pressure slowly, and at rest it is g times the drop, as in `pressure` below. So the flux
// carries the momentum, and the pressure needs none. Four passes run in place of `pressure`, for each strain:
// - `reset`, `find` and `gather`: the blocks of 8 × 8 cells that work, as two lists. A block at rest costs nothing.
// - `links`: the roots of the conductances of the edges, which stay the same for all iterations of a step.
// - `solve`: two iterations, JOINED.iterations / 2 times. A group loads its block and a border of 2 cells.
// A cell without an edge, and a block at rest, hold no pressure and no flux.

// flow.ts and joined.ts hold these numbers (JOINED.carry, JOINED.damp and JOINED.relax, joined.test.ts).
const CARRY = 0.001;
const DAMP = 1.0;
const RELAX = 0.56;
const WEIGHTS = vec4f(AXIS, AXIS, DIAG, DIAG);
const SPEEDS = CARRY * WEIGHTS;

// What a drop of the pressure adds to the flux of an edge with the root s, over CARRY, and the share of its flux that the edge
// keeps in an iteration (ADR 0151). At rest the flux is s² times the drop with every CARRY and DAMP.
fn gainOf(s: vec4f) -> vec4f { return exact(s + exact(DAMP * exact(s * s))); }
fn keepOf(s: vec4f) -> vec4f { return s / exact(s + exact(CARRY * exact(1.0 + exact(DAMP * s)))); }

// The value v as it is. The compiler of a graphics card may join a product and a sum into one operation, it may take the
// factors of a product and the terms of a sum in another order, and it may divide through a product with the inverse. That
// moves the last bits, and in WGSL in another way than in GLSL, and after some hundred steps the agents of the two backends
// part. It cannot see through P.slime.w, which is always 0. So the solver and the wall of a tube mark each step of their sums,
// and flow.frag gives the same bits.
fn exact(v: vec4f) -> vec4f { return bitcast<vec4f>(bitcast<vec4u>(v) ^ vec4u(P.slime.w)); }
fn exactly(v: f32) -> f32 { return bitcast<f32>(bitcast<u32>(v) ^ P.slime.w); }
fn sumOf(a: vec4f, b: vec4f, c: vec4f, d: vec4f) -> vec4f { return exact(exact(exact(a + b) + c) + d); }
// The sum of 4 roots with the weights of their edges.
fn weighted(v: vec4f) -> f32 {
  let w = exact(v * WEIGHTS);
  return sumOf(w.xxxx, w.yyyy, w.zzzz, w.wwww).x;
}
// The words of `make` before the lists, and the groups in a row of an indirect dispatch. One dimension may have 65,535
// groups at most, and a grid of 2048 × 2048 cells has 65,536 blocks.
const LISTS = 8u;
const ROW = 256u;

fn blocksWide() -> vec2i { return vec2i((P.grid.xy + 7u) / 8u); }

@compute @workgroup_size(1)
fn reset() {
  // Two sizes of ROW × 0 × 1 groups, then the two counts.
  for (var i = 0u; i < LISTS; i++) { atomicStore(&make[i], array<u32, 8>(ROW, 0u, 1u, ROW, 0u, 1u, 0u, 0u)[i]); }
}

var<workgroup> quarters: atomic<u32>;

// The quarters of each block in which a cell conducts, as 4 bits: north-west, north-east, south-west, south-east.
@compute @workgroup_size(8, 8)
fn find(@builtin(global_invocation_id) gid: vec3u, @builtin(workgroup_id) wg: vec3u,
        @builtin(local_invocation_index) lane: u32) {
  let p = vec2i(gid.xy);
  if (p.x < i32(W()) && p.y < i32(H()) && textureLoad(memory, p, 0).z > 0.0) {
    atomicOr(&quarters, 1u << ((lane & 4u) / 4u + (lane & 32u) / 16u));
  }
  workgroupBarrier();
  if (lane == 0u) { marks[wg.y * u32(blocksWide().x) + wg.x] = atomicLoad(&quarters); }
}

// The block at b, wrapped on the periodic grid, or −1.
fn blockAt(b: vec2i) -> i32 {
  let n = blocksWide();
  var q = b;
  if (P.cfg.z == 0u) { q = (b + n) % n; }
  if (any(q < vec2i(0)) || any(q >= n)) { return -1; }
  return q.y * n.x + q.x;
}

// Where `marks` holds whether the block works for the strain of the pass.
fn workMark(block: i32) -> i32 {
  let n = blocksWide();
  return n.x * n.y * (1 + i32(U.f.z)) + block;
}

// One invocation per block. A block works while a cell conducts in it, or in the quarter of a block beside it that lies next
// to it: so at least 4 cells of ground around each tube are in. On the periodic grid a whole block beside it counts: the
// last block of a side that is no multiple of 8 is not full, so its quarters do not tell the distance. The second list also
// holds the blocks that stop in this step: `links` clears them.
@compute @workgroup_size(8, 8)
fn gather(@builtin(global_invocation_id) gid: vec3u) {
  let n = blocksWide();
  let b = vec2i(gid.xy);
  if (any(b >= n)) { return; }
  // The quarters that lie next to the block, for the 3 × 3 blocks around it.
  var near = array<u32, 9>(8u, 12u, 4u, 10u, 15u, 5u, 2u, 3u, 1u);
  var on = false;
  for (var k = 0; k < 9; k++) {
    let q = blockAt(b + vec2i(k % 3 - 1, k / 3 - 1));
    if (q >= 0) { on = on || (marks[q] & select(near[k], 15u, P.cfg.z == 0u)) != 0u; }
  }
  let me = workMark(b.y * n.x + b.x);
  let was = marks[me] == 1u;
  marks[me] = select(0u, 1u, on);
  let word = u32(b.x) | (u32(b.y) << 16u);
  if (on) {
    let slot = atomicAdd(&make[6], 1u);
    atomicStore(&make[LISTS + slot], word);
    atomicMax(&make[1], slot / ROW + 1u);
  }
  if (on || was) {
    let slot = atomicAdd(&make[7], 1u);
    atomicStore(&make[LISTS + u32(n.x * n.y) + slot], word);
    atomicMax(&make[4], slot / ROW + 1u);
  }
}

fn working(q: vec2i) -> bool {
  return marks[workMark((q.y / 8) * blocksWide().x + q.x / 8)] == 1u;
}

// The 4 roots as half floats. The rounding is by hand, to the nearest and to the even one of two: WGSL lets pack2x16float()
// round either way. The roots are 0 or in the range of the normal half floats.
fn packRoots(v: vec4f) -> vec2u {
  let b = bitcast<vec4u>(v);
  let r = bitcast<vec4f>((b + vec4u(0xfffu) + ((b >> vec4u(13u)) & vec4u(1u))) & vec4u(0xffffe000u));
  return vec2u(pack2x16float(r.xy), pack2x16float(r.zw));
}
// The sign bit of the first half says that the cell gives or takes (GIVES): the port of a food, or a front.
const GIVES = 0x8000u;
fn rootsAt(w: vec2u) -> vec4f { return vec4f(unpack2x16float(w.x & ~GIVES), unpack2x16float(w.y)); }

@compute @workgroup_size(8, 8)
fn links(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_id) lid: vec3u) {
  let slot = wg.y * ROW + wg.x;
  if (slot >= order[7]) { return; }
  let n = blocksWide();
  let b = order[LISTS + u32(n.x * n.y) + slot];
  let p = vec2i(vec2u(b & 0xffffu, b >> 16u) * 8u + lid.xy);
  if (p.x >= i32(W()) || p.y >= i32(H())) { return; }
  let c = indexOf(p);
  if (!working(p)) {
    roots[c] = vec2u(0u);
    presOut[c] = vec4f(0.0);
    fluxOut[c] = Edges();
    return;
  }
  var s = vec4f(0.0);
  let m = textureLoad(memory, p, 0);
  if (openXY(p).x >= 0) {
    let qe = openXY(p + vec2i(1, 0));
    let qw = openXY(p + vec2i(-1, 0));
    let qs = openXY(p + vec2i(0, 1));
    var to = array<vec2i, 4>(qe, qs, diagonalXY(p, vec2i(1, 1), qe, qs), diagonalXY(p, vec2i(-1, 1), qw, qs));
    for (var k = 0; k < 4; k++) {
      if (to[k].x >= 0 && working(to[k])) { s[k] = sqrt(ghostEdge(m.z, to[k])); }
    }
  }
  var word = packRoots(s);
  if (m.w > 0.0 || textureLoad(smellIn, p, 0).y < 0.0) { word.x |= GIVES; }
  roots[c] = word;
}

// The pressure of the reference cell at the start of the step. The first pass takes it off when it loads, off every
// pressure that it reads.
fn startLevel() -> vec4f {
  if (RECENTRE == 1u) { return presIn[indexOf(referenceCell())]; }
  return vec4f(0.0);
}

// The mean pressure of the sites that give or take, at the start of the pass: both iterations hold a food against it.
fn meanLevel() -> vec4f {
  var level = vec4f(0.0);
  var count = 0.0;
  for (var i = 0; i < i32(U.d.w); i++) {
    let c = port(i);
    if (c >= 0 && textureLoad(memory, cellCoord(u32(c)), 0).w > 0.0) {
      level = exact(level + exact(presIn[c] - startLevel()));
      count += 1.0;
    }
  }
  return exact(level / max(1.0, count));
}

// The flux that a food gives, solved together with the pressure x of its cell: x = (acc + given(x)) / sum, and given(x) is
// `much` times the share that its limit leaves at x, as headroom() has it. `inv`: 1 / sum.
fn limitAt(level: vec4f, acc: vec4f, sum: f32, inv: f32, signs: vec4f, much: f32) -> vec4f {
  let rest = signs * exact(exact(acc * inv) - level);
  let most = exact(vec4f(much * inv));
  let full = exact(rest + most);
  let part = exact(rest + exact(exact(most * U.g.y) * U.g.z)) / exact(1.0 + exact(most * U.g.z));
  let there = select(select(full, part, full > vec4f(U.g.y - 1.0 / U.g.z)), rest, rest >= vec4f(U.g.y));
  return exact(signs * exact(there - rest) * sum);
}

// The new pressure of the cell p that gives or takes: pc before, `off` what leaves over its edges, `inv` 1 / r. A cell without a
// role is a front of an arm to new food: it takes FRONT_TAKES of the flux of a food in every lane.
fn pushed(p: vec2i, pc: vec4f, off: vec4f, r: f32, inv: f32) -> vec4f {
  let acc = exact(exact(r * pc) - off);
  let role = textureLoad(memory, p, 0).w;
  var signs = vec4f(-1.0);
  var much = exactly(FRONT_TAKES * U.a.x);
  if (role > 0.0) {
    signs = roleSigns(role);
    much = U.a.x;
  }
  return exact(acc + limitAt(meanLevel(), acc, r, inv, signs, much)) * inv;
}

// The tile of a group: its block and a border of 2 cells on each side. 12,672 bytes of the 16,384 that every device has.
const TILE = 12;
var<workgroup> tilePressure: array<vec4f, 144>;
var<workgroup> tileFlux: array<array<vec4f, 4>, 144>;
var<workgroup> tileRoots: array<vec2u, 144>;

// The cell at q on the periodic grid. On another grid no edge goes over the border, so it does not matter what lies there.
fn inside(q: vec2i) -> vec2i {
  let n = vec2i(P.grid.xy);
  let a = select(q, q + n, q < vec2i(0));
  return select(a, a - n, a >= n);
}

fn storedFlux(c: i32) -> array<vec4f, 4> {
  let q = fluxIn[c];
  return array<vec4f, 4>(unpackF(q.e[0]), unpackF(q.e[1]), unpackF(q.e[2]), unpackF(q.e[3]));
}

@compute @workgroup_size(8, 8)
fn solve(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) lane: u32) {
  let slot = wg.y * ROW + wg.x;
  if (slot >= order[6]) { return; }
  let b = order[LISTS + slot];
  let corner = vec2i(vec2u(b & 0xffffu, b >> 16u) * 8u) - 2;
  let start = startLevel();
  for (var i = i32(lane); i < TILE * TILE; i += 64) {
    let c = indexOf(inside(corner + vec2i(i % TILE, i / TILE)));
    tileRoots[i] = roots[c];
    tilePressure[i] = presIn[c] - start;
  }
  // Each iteration needs one ring of cells less.
  for (var turn = 0; turn < 2; turn++) {
    workgroupBarrier();
    // The flux of the own edges. The last column needs only the edge to the south-west, and the first one all others.
    let span = TILE - 1 - 2 * turn;
    for (var j = i32(lane); j < (span + 1) * span; j += 64) {
      let x = turn + j % (span + 1);
      let y = turn + j / (span + 1);
      let i = y * TILE + x;
      let s = rootsAt(tileRoots[i]);
      if (all(s == vec4f(0.0))) {
        if (turn == 0) { tileFlux[i] = array<vec4f, 4>(); }
        continue;
      }
      // Every iteration starts from the flux as it is stored, also the second one of a pass.
      var was: array<vec4f, 4>;
      if (turn == 0) { was = storedFlux(indexOf(inside(corner + vec2i(x, y)))); } else {
        for (var k = 0; k < 4; k++) { was[k] = unpackF(packF(tileFlux[i][k])); }
      }
      let a = keepOf(s);
      let g = exact(exact(a * gainOf(s)) * SPEEDS);
      let pc = tilePressure[i];
      var q: array<vec4f, 4>;
      if (x < turn + span) {
        q[0] = exact(a.x * was[0]) + exact(g.x * (pc - tilePressure[i + 1]));
        q[1] = exact(a.y * was[1]) + exact(g.y * (pc - tilePressure[i + TILE]));
        q[2] = exact(a.z * was[2]) + exact(g.z * (pc - tilePressure[i + TILE + 1]));
      }
      if (x > 0) { q[3] = exact(a.w * was[3]) + exact(g.w * (pc - tilePressure[i + TILE - 1])); }
      tileFlux[i] = q;
    }
    workgroupBarrier();
    // The pressure moves by what leaves the cell, before the flux is stored.
    let side = TILE - 2 - 2 * turn;
    for (var j = i32(lane); j < side * side; j += 64) {
      let x = turn + 1 + j % side;
      let y = turn + 1 + j / side;
      let i = y * TILE + x;
      let near = vec4f(rootsAt(tileRoots[i - 1]).x, rootsAt(tileRoots[i - TILE]).y, rootsAt(tileRoots[i - TILE - 1]).z,
                       rootsAt(tileRoots[i - TILE + 1]).w);
      let sum = weighted(gainOf(rootsAt(tileRoots[i]))) + weighted(gainOf(near));
      if (sum == 0.0) {
        tilePressure[i] = vec4f(0.0);
        continue;
      }
      let r = exact(vec4f(RELAX * CARRY * sum)).x;
      let inv = exact(vec4f(1.0 / r)).x;
      let off = exact(sumOf(tileFlux[i][0], tileFlux[i][1], tileFlux[i][2], tileFlux[i][3])
        - sumOf(tileFlux[i - 1][0], tileFlux[i - TILE][1], tileFlux[i - TILE - 1][2], tileFlux[i - TILE + 1][3]));
      if ((tileRoots[i].x & GIVES) != 0u) {
        tilePressure[i] = pushed(inside(corner + vec2i(x, y)), tilePressure[i], off, r, inv);
      } else {
        tilePressure[i] -= exact(off * inv);
      }
    }
  }
  workgroupBarrier();
  let l = vec2i(vec2u(lane % 8u, lane / 8u)) + 2;
  if (any(corner + l >= vec2i(P.grid.xy))) { return; }
  let i = l.y * TILE + l.x;
  let c = indexOf(corner + l);
  presOut[c] = tilePressure[i];
  fluxOut[c] = Edges(array(packF(tileFlux[i][0]), packF(tileFlux[i][1]), packF(tileFlux[i][2]), packF(tileFlux[i][3])));
}
//#else
@compute @workgroup_size(8, 8)
fn pressure(@builtin(global_invocation_id) gid: vec3u) {
  let p = vec2i(gid.xy);
  if (p.x >= i32(W()) || p.y >= i32(H())) { return; }
  if (openXY(p).x < 0) {
    textureStore(pressureOut, p, vec4f(0.0));
    return;
  }
  let m = textureLoad(memory, p, 0);
  let qe = openXY(p + vec2i(1, 0));
  let qw = openXY(p + vec2i(-1, 0));
  let qs = openXY(p + vec2i(0, 1));
  let qn = openXY(p + vec2i(0, -1));
  let ee = ghostEdge(m.z, qe);
  let ew = ghostEdge(m.z, qw);
  let es = ghostEdge(m.z, qs);
  let en = ghostEdge(m.z, qn);
//#if EIGHT
  // Over 8 edges (ADR 0086): the 4 axis edges with the weight AXIS, the 4 diagonal edges with DIAG, each with the ghost
  // conductivity on both cells. A diagonal edge needs both cells beside it open, so their axis edges conduct: `sum` is
  // above 0 exactly where it is with 4 edges.
  let qse = diagonalXY(p, vec2i(1, 1), qe, qs);
  let qnw = diagonalXY(p, vec2i(-1, -1), qw, qn);
  let qsw = diagonalXY(p, vec2i(-1, 1), qw, qs);
  let qne = diagonalXY(p, vec2i(1, -1), qe, qn);
  let ese = ghostEdge(m.z, qse);
  let enw = ghostEdge(m.z, qnw);
  let esw = ghostEdge(m.z, qsw);
  let ene = ghostEdge(m.z, qne);
  let sum = AXIS * (ee + ew + es + en) + DIAG * (ese + enw + esw + ene);
//#else
  let sum = ee + ew + es + en;
//#endif
  let pc = textureLoad(pressureIn, p, 0);
  var before = textureLoad(pressureBefore, p, 0);
  var next = pc;
  if (sum > 0.0) {
    var acc = vec4f(0.0);
    if (ee > 0.0) { acc += ee * textureLoad(pressureIn, qe, 0); }
    if (ew > 0.0) { acc += ew * textureLoad(pressureIn, qw, 0); }
    if (es > 0.0) { acc += es * textureLoad(pressureIn, qs, 0); }
    if (en > 0.0) { acc += en * textureLoad(pressureIn, qn, 0); }
//#if EIGHT
    var across = vec4f(0.0);
    if (ese > 0.0) { across += ese * textureLoad(pressureIn, qse, 0); }
    if (enw > 0.0) { across += enw * textureLoad(pressureIn, qnw, 0); }
    if (esw > 0.0) { across += esw * textureLoad(pressureIn, qsw, 0); }
    if (ene > 0.0) { across += ene * textureLoad(pressureIn, qne, 0); }
    acc = AXIS * acc + DIAG * across;
//#endif
    // Kirchhoff's law of the cell, with the flux that a site gives or takes.
    var given = vec4f(0.0);
    if (m.w > 0.0) {
      let signs = roleSigns(m.w);
      given = signs * U.a.x * headroom(pc, signs);
    }
//#if TERRITORY
    // The same in every lane: what the sinks take and the sources give (ADR 0070).
    given += vec4f(sinksAndSources(p, m.z));
//#endif
    let balanced = (acc + given) / sum;
    let jacobi = pc + U.c.x * (balanced - pc);
    if (RECENTRE == 2u) { before -= textureLoad(pressureBefore, referenceCell(), 0); }
    // Only a cell that conducts takes the momentum of the iteration. With the momentum a pressure swings for hundreds
    // of iterations. A cell without a tube would swing by itself beside the network; when the trail gives it a tube, its
    // swing would pass into the network and come back larger at the next such cell (ADR 0029, decision 6).
    let omega = select(1.0, U.b.w, m.z > 0.0);
    next = omega * jacobi + (1.0 - omega) * before;
  }
  if (RECENTRE == 1u) { next -= textureLoad(pressureIn, referenceCell(), 0); }
  textureStore(pressureOut, p, next);
}
//#endif
//#if TERRITORY

// `takes`: what the sink of each cell takes over the conductivity G of the cell, take / G, for the sensors of the agent
// passes (agents.wgsl driftOf(), ADR 0075): 0 at a cell without a tube of the strain and while its front takes no
// flux. sim.ts runs it at the start of a step, before the agent passes, with the memory, the rates and the state as the
// flow of the step before left them: so it gives what that flow took.
@compute @workgroup_size(8, 8)
fn takes(@builtin(global_invocation_id) gid: vec3u) {
  let p = vec2i(gid.xy);
  if (p.x >= i32(W()) || p.y >= i32(H())) { return; }
  let g = textureLoad(memory, p, 0).z;
  var t = 0.0;
  if (g > 0.0 && states[u32(U.f.z) * 2u + 1u].x != 0.0) { t = taken(p.y * i32(W()) + p.x) / g; }
  textureStore(takeOut, p, vec4f(t, 0.0, 0.0, 0.0));
}
//#endif
