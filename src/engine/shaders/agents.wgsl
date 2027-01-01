// Agent passes. Prepended with common.wgsl.
// `advance`: one pass, several agents per cell allowed (Jenson, Fogleman).
// `claim` + `settle`: Jones' one agent per cell, deterministic (ADR 0008).
// The buffer is sorted by position now and then (sort.wgsl): `i` is only the slot, `id` names the agent.

@group(0) @binding(1) var<storage, read_write> agents: array<Agent>;
@group(0) @binding(2) var trail: texture_2d<f32>;
@group(0) @binding(3) var scent: texture_2d<f32>;
@group(0) @binding(4) var<storage, read> env: array<u32>;
@group(0) @binding(5) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> stats: array<atomic<u32>>;
@group(0) @binding(7) var<storage, read> occ: array<u32>; // agents per cell at the start of the step (the rule)
@group(0) @binding(8) var<storage, read_write> claims: array<atomic<u32>>;
@group(0) @binding(9) var<storage, read_write> occNext: array<atomic<u32>>;
@group(0) @binding(10) var<uniform> replacement: Agent;
@group(0) @binding(11) var<storage, read> clearance: array<u32>; // per clearance tile (walls.wgsl)

// Sensors check the cells between the agent and the sensor for walls (ADR 0020): sim.ts builds `advance` and `claim`
// with the check for an environment that may hold walls, and without it otherwise. The check alone, never run, changes
// how the compiler rounds the sensor positions, so a pass built with it would not give the agents and trail of the
// code before it, bit for bit, where no wall was painted (sim.gpu.test.ts).
override SENSE_WALLS: bool = false;

// Saturating trail perception of the extended model (ADR 0022): each sensor reads the trail t of each strain as
// t / (1 + t / K), K = P.model.x. sim.ts builds `advance` and `claim` with it only while K > 0, so the passes without
// it keep the agents and trail of the code before it, bit for bit (sim.gpu.test.ts).
override SATURATE: bool = false;
//#if SHUT

// Light shuts the way (ADR 0132). The lines between `//#if SHUT` and `//#endif` are part of the source only while the
// setting is on (variant.ts). A lit cell (isShut()) then works as a wall for every move and for every spot of a tool or
// a respawn. The sensors still read over it. This is true while a move walks its way (openWay()), so that wallIn() and
// clearPath() count the light too.
var<private> moving: bool = false;
//#endif
//#if FLOW

// Flow in the tubes (ADR 0029, flow.wgsl). The lines between `//#if FLOW` and `//#endif` are part of the source only
// while the flow is on (variant.ts); without them the source is the one of the code before, character for character,
// so a simulation without the flow keeps its bytes. An agent on a cell whose flow memory is low starves, and a dead
// agent comes to life on an empty cell whose flow memory is high: the tube that carries flux gets wider. Every strain
// has a flow of its own (ADR 0031): an agent reads the memory of its own strain, a layer of `flowMemory`.
struct FlowRule {
  a: vec4f,
  b: vec4f,
  c: vec4f, // z: the tube body below which a cell holds no tube
  d: vec4f,
  e: vec4f, // death, half², birth, birth from
}
@group(0) @binding(12) var flowMemory: texture_2d_array<f32>; // a layer per strain: x flow memory, y tube body
@group(0) @binding(13) var<uniform> F: FlowRule;
const STARVE = 9u; // streams 4 to 6: growth.wgsl; 7 and every 7 + k · 65536: the start (init.wgsl)
const RESPAWN = 8u;
//#endif
//#if TERRITORY

// The territory of each strain (ADR 0068, territory.wgsl), as the push of the step before left it: one byte per cell,
// 4 cells to a texel, with bit s while the cell lies in the territory of strain s. While the rules of stage 4 run, an
// agent moves and comes to life only onto a cell of the territory of its strain. The lines between `//#if TERRITORY`
// and `//#endif` are part of the source only then (variant.ts), and always with those of the flow; without them the
// source is the one of the code before, character for character.
@group(0) @binding(14) var territory: texture_2d<u32>;

// Whether the cell at q (cellXY()) lies in the territory of strain s; never outside a closed arena.
fn inTerritoryAt(q: vec2i, s: u32) -> bool {
  if (q.x < 0) { return false; }
  let texel = textureLoad(territory, vec2i(q.x >> 2u, q.y), 0).x;
  return ((texel >> (8u * u32(q.x & 3))) & (1u << s)) != 0u;
}

// The same for the index of a cell, or −1.
fn inTerritory(c: i32, s: u32) -> bool { return c >= 0 && inTerritoryAt(cellCoord(u32(c)), s); }

// The pressure of the four lanes of the flow of each strain, a layer per strain, as the flow of the step before left it
// (flow.wgsl). While the rules of stage 4 run, a sensor reads it as a repellent, with the drift of the strain (ADR 0070;
// ADR 0065, decision 6): the plasm streams down the pressure, to the sinks of the growth front.
@group(0) @binding(15) var pressure: texture_2d_array<f32>;
// What the sink of each cell takes over the conductivity of the cell, take / G, a layer per strain, from the flow of
// the step before (flow.wgsl `takes`, ADR 0075): 0 at a cell without a tube and while the front takes no flux.
@group(0) @binding(16) var takes: texture_2d_array<f32>;
// The state of the sinks of every strain (sinks.wgsl `state`), with the budget B of the paid births in y of the second
// vec4 of a strain, then the counts of each strain (paid.ts PAID_COUNTS), which every step clears (ADR 0100). The keys
// of growth follow them; no agent pass reads them. The sensors read the covered foods of each strain (driftOf()).
struct Paid {
  states: array<vec4f, 8>,
  counts: array<atomic<u32>, 40>,
}
@group(0) @binding(17) var<storage, read_write> paid: Paid;
const PAY_RESPAWN = 13u; // the draw of a respawn that waits for the budget (paid.ts PAY_RESPAWN)
//#endif
//#if TRAIL

// Growth on the trail (ADR 0133, joined.ts), where agents share cells and the flow runs. A dead agent comes to life on
// trail of its strain from TRAIL_LEAST to TRAIL_MOST low levels of a tube (P.slimeLow).
const TRAIL_LEAST = 0.45;
const TRAIL_MOST = 18.0;
//#endif
//#if BACK

// The way back (ADR 0133, joined.ts): a dead agent with a heading below 0 is on its way back through its tube to where
// flow passes. Every start and every birth gives a heading of 0 or more, so the mark is free. Only with TRAIL and SUPPLY.
const ON_WAY = -1.0;
const AHEAD = 6.0;   // cells of one step of the way
const WAYS = 8u;     // directions of a step
const ALIVE_FROM = 0.01; // the flow memory from which the agent comes to life
const HOMEWARD = 22u; // the random stream of the first direction
const HOP = 26u;      // the same for the hops of the supply (hopHome(), ADR 0143)
const HOP_CELLS = 3;  // cells of a hop of the supply (supply.ts SUPPLY.hop)

// Empty tubes close (ADR 0143): below this flow memory a tube starves. It lets in less plasm and holds less of it, each with a
// draw of its own.
const CLOSED_BELOW = 0.01;
const LUMEN = 23u;
const LAY = 25u;
// The wall of a tube that is thicker than HOLD_FROM lets plasm into a tube less than HOLD_SHARE as thick with the chance LEAVE.
const HOLD_FROM = 0.1;
const HOLD_SHARE = 0.25;
const LEAVE = 0.05;
const WALL = 24u;
// The wall of a tube is old after this many ticks, and then Extra sensor distance is at most WALL_ADD (ADR 0143, joined.ts).
const WALL_TICKS = 500.0;
const WALL_ADD = 15.0;
// The wall of a new arm (ADR 0143): from more trail than ARM_TRAIL an agent steps into an arm with less than ARM_SHARE of it only
// with the chance LEAVE.
const ARM_TRAIL = 9.5;
const ARM_SHARE = 0.5;
const SMELL = 1000.0; // the smell at a food

// The smell and the supply in the lane w of the flow memory, and whether the ground is cut off from the foods (flow.wgsl).
fn smellOf(w: f32) -> f32 { return select(floor((-1.0 - w) * 0.5), 0.0, w >= 0.0); }
fn supplyIn(w: f32) -> f32 { return select(-1.0 - w - 2.0 * smellOf(w), 1.0, w >= 0.0); }
fn outOf(w: f32) -> bool { return w < 0.0 && supplyIn(w) <= 0.0; }
//#endif
//#if REPEL

// The repellent of slime (ADR 0134, repel.wgsl), as the step before left it.
@group(0) @binding(18) var repellent: texture_2d<f32>;
//#endif

// Separate random streams, so a tool or shrinkage never shifts the steering draws.
const STEER = 0u;
const TOOL = 1u;
const SHRINK = 2u;
const BLOCK = 3u;

var<workgroup> tally: array<atomic<u32>, 4>;

fn index(gid: vec3u, groups: vec3u) -> u32 { return gid.x + gid.y * groups.x * 256u; }

fn habitable(c: i32) -> bool { return c >= 0 && !isWall(env[c]); }

// A wall at w, a cell that a walk enters, wrapped into the periodic grid. A cell outside a closed arena is never a
// wall: cellAt() gives it no index.
fn wallIn(w: vec2i) -> bool {
  let size = vec2i(i32(W()), i32(H()));
  if (any(w < vec2i(0)) || any(w >= size)) { return false; }
//#if SHUT
  let e = env[w.y * size.x + w.x];
  if (!isWall(e) && !(moving && isShut(e))) { return false; }
//#else
  if (!isWall(env[w.y * size.x + w.x])) { return false; }
//#endif
  return P.cfg.z != 2u || distance(vec2f(w) + 0.5, 0.5 * vec2f(size)) <= dishRadius();
}

// The next cell along an axis of n cells: around the periodic grid, or past the edge of a closed arena.
fn stepAxis(v: i32, s: i32, n: i32) -> i32 {
  let u = v + s;
  if (P.cfg.z != 0u) { return u; }
  return select(select(u, u - n, u >= n), u + n, u < 0);
}

// Where a segment passes closer than this to a grid corner (in cells), it touches both cells beside the corner.
const CORNER = 1e-3;

// The most cells a walk enters. A segment with sides dx and dy enters fewer than |dx| + |dy| + 2 cells. A sensor of
// the longest sensor distance (64 cells, src/model/params.ts) enters up to floor(64 · √2) + 2 = 92, a move of the
// longest step (8 cells) up to 13. WALK in agents.frag is the same; pack.test.ts checks both against params.ts.
const WALK = 92;

// The clearance of the tile that holds the cell of p (walls.wgsl): no wall lies closer to that cell. 0 outside a
// closed arena. Read once per agent and pass, and only while the environment may hold walls.
fn clearanceAt(p: vec2f) -> i32 {
  if (P.extra.y == 0u) { return 0; }
  let q = cellXY(vec2i(floor(p)));
  if (q.x < 0) { return 0; }
  let t = q / CLEAR_TILE;
  return i32(clearance[t.y * ((i32(W()) + CLEAR_TILE - 1) / CLEAR_TILE) + t.x]);
}

// False if the segment from p to q passes through a wall: a supercover walk over every cell the segment enters
// between its start cell and its end cell. The caller checks the end cell. Moves and sensors use it (ADR 0019,
// ADR 0020): a step longer than a wall is thick would jump it, and a sensor would read the trail behind it. Every
// cell of the walk lies at most max(|Δx|, |Δy|) cells from the start cell (Chebyshev distance), so below `clear`, the
// start cell's clearance (clearanceAt()), the walk cannot meet a wall. Skipped while the environment holds no walls.
fn clearPath(p: vec2f, q: vec2f, clear: i32) -> bool {
//#if SHUT
  // The clearance counts the walls alone, so a move walks every cell on its way for the light.
  if (P.extra.y == 0u && !moving) { return true; }
//#else
  if (P.extra.y == 0u) { return true; }
//#endif
  var c = vec2i(floor(p));
  let end = vec2i(floor(q));
  let span = abs(end - c);
  // The end cell is the start cell or beside it, so there is no cell in between, or no wall is near enough.
//#if SHUT
  if (span.x + span.y < 2 || (!moving && max(span.x, span.y) < clear)) { return true; }
//#else
  if (span.x + span.y < 2 || max(span.x, span.y) < clear) { return true; }
//#endif
  let d = q - p;
  let s = vec2i(sign(d));
  let len = length(d);
  // t (0 at p, 1 at q) of the next vertical and horizontal grid line, and t from one line to the next.
  let next = vec2f(c) + select(vec2f(0.0), vec2f(1.0), d > vec2f(0.0));
  var t = select(vec2f(2.0), (next - p) / d, s != vec2i(0));
  let dt = select(vec2f(2.0), 1.0 / abs(d), s != vec2i(0));
  // w is c wrapped into the periodic grid, kept step by step, so that the walk does not divide.
  let size = vec2i(i32(W()), i32(H()));
  var w = c;
  if (P.cfg.z == 0u) { w = wrapCell(c, size); }
  // Every iteration enters one cell toward the end, or at a corner checks the two cells beside it and enters the
  // cell past it.
  for (var k = 0; k < WALK; k++) {
    let needX = c.x != end.x;
    let needY = c.y != end.y;
    if (!needX && !needY) { break; }
    if (needX && needY && abs(t.x - t.y) * len < CORNER) {
      let wx = stepAxis(w.x, s.x, size.x);
      let wy = stepAxis(w.y, s.y, size.y);
      if (wallIn(vec2i(wx, w.y)) || wallIn(vec2i(w.x, wy))) { return false; }
      c += s;
      w = vec2i(wx, wy);
      t += dt;
    } else if (needX && (!needY || t.x < t.y)) {
      c.x += s.x;
      w.x = stepAxis(w.x, s.x, size.x);
      t.x += dt.x;
    } else {
      c.y += s.y;
      w.y = stepAxis(w.y, s.y, size.y);
      t.y += dt.y;
    }
    if (any(c != end) && wallIn(w)) { return false; }
  }
  return true;
}
//#if SHUT

// Whether an agent may move from p to q, in the cell c: neither c nor a cell on the way is a wall or shut by light.
fn openWay(p: vec2f, q: vec2f, c: i32, clear: i32) -> bool {
  if (!habitable(c) || isShut(env[c])) { return false; }
  moving = true;
  let clean = clearPath(p, q, clear);
  moving = false;
  return clean;
}
//#endif

// What the sensor at p of an agent at pos reads for strain s. A wall, a cell outside a closed arena and a wall
// between the agent and the sensor read BLOCKED (ADR 0020). `clear` is the agent's clearance (clearPath).
//#if TERRITORY
fn sensed(pos: vec2f, p: vec2f, s: u32, clear: i32) -> f32 {
//#else
fn sense(pos: vec2f, p: vec2f, s: u32, clear: i32) -> f32 {
//#endif
  // The coordinates and the index of the cell from one wrap: cellCoord() of the index would divide.
  let q = cellXY(vec2i(floor(p)));
  let c = indexOf(q);
  if (!habitable(c) || (SENSE_WALLS && !clearPath(pos, p, clear))) { return BLOCKED; }
  let sc = textureLoad(scent, q, 0).xy;
  var t = textureLoad(trail, q, 0);
  if (SATURATE) { t = t / (1.0 + t / P.model.x); }
  return dot(t, P.attraction[s]) + P.food[s] * sc.x - P.light[s] * sc.y;
}
//#if TERRITORY

// The mean pressure of the four lanes of the flow of strain s at the cell q.
fn meanPressure(q: vec2i, s: u32) -> f32 {
  let pr = textureLoad(pressure, q, s, 0);
  return (pr.x + pr.y + pr.z + pr.w) * 0.25;
}

// Whether the cell q holds a tube of strain s: a conductivity above 0, as the update of the flow of the step before
// left it.
fn tubeAt(q: vec2i, s: u32) -> bool { return textureLoad(flowMemory, q, s, 0).z > 0.0; }

// What the cell of an agent of strain s gives its sensors while the rules of stage 4 run (ADR 0075; ADR 0074, the form
// `take`): whether it holds a tube of s, and `ground`, what a sensor on a cell without a tube of s reads: the mean
// pressure of the agent's cell less the sensor offset `so` times take / G there. Fresh ground holds no pressure of its
// own, and the flux that the sink of the cell takes would fall by take / G per cell beyond it. And `weight`, the drift
// of one food (ADR 0100, part B): the drift of the strain over the foods that its last flow pass covered, at least one
// (lane w of the first vec4 of its state, sinks.wgsl `state`), so that the drift reads the pressure of one food.
struct Drift {
  on: bool,
  ground: f32,
  weight: f32,
}

fn driftOf(pos: vec2f, s: u32, so: f32) -> Drift {
  let q = cellXY(vec2i(floor(pos)));
  if (q.x < 0 || !tubeAt(q, s)) { return Drift(false, 0.0, 0.0); }
  let weight = P.drift[s] / max(1.0, paid.states[s * 2u].w);
  return Drift(true, meanPressure(q, s) - so * textureLoad(takes, q, s, 0).x, weight);
}

// What the sensor at p reads while the rules of stage 4 run (ADR 0070; ADR 0075): what it reads without them, minus
// the drift of one food (`d.weight`) times the mean pressure of the four lanes of its flow at the cell of the sensor if that cell
// holds a tube of the strain, else times the ground of the agent's cell `d`. An agent on a cell without a tube of its
// strain reads no drift. A blocked sensor stays blocked, and its cell is not read.
fn sense(pos: vec2f, p: vec2f, s: u32, clear: i32, d: Drift) -> f32 {
  let read = sensed(pos, p, s, clear);
  if (read == BLOCKED || !d.on) { return read; }
  let q = cellXY(vec2i(floor(p)));
  var v = d.ground;
  if (tubeAt(q, s)) { v = meanPressure(q, s); }
  return read - d.weight * v;
}
//#endif

//#if THICK
// Thick trail and uneven steps (ADR 0109), where agents share cells (params.ts thickOn()). The lines between `//#if THICK` and
// `//#endif` are part of the source only while a strain has a rule of them (variant.ts), and never with those of the
// territory. thick-reference.ts is the CPU copy.
// A step is at most this long, the limit of Step size in params.ts (variant.test.ts): clearPath() walks no farther.
const STEP_MAX = 8.0;

// k: the trail of strain s in the cell Look ahead cells from p along the heading h, as a share of Thick trail, at most
// 1. It is 0 outside a closed arena. It takes the trail as it is, without the saturation of the sensors, and walls do
// not block the look: it changes only the reach and the speed of the agent.
fn thickness(p: vec2f, h: f32, s: u32) -> f32 {
  let q = cellXY(vec2i(floor(p + P.lookAhead[s] * dir(h))));
  if (q.x < 0) { return 0.0; }
  return min(textureLoad(trail, q, 0)[s] / P.thickTrail[s], 1.0);
}

//#if BACK
// Extra sensor distance of an agent at p with the joined rules (ADR 0143): it falls to WALL_ADD while the wall of the tube of
// the strain in its cell gets old. The lane y of the flow memory holds the ticks of the wall (flow.wgsl `update`).
fn addedLook(p: vec2f, s: u32) -> f32 {
  let ticks = floor(textureLoad(flowMemory, cellXY(vec2i(floor(p))), s, 0).y * 0.5);
  let age = min(1.0, ticks * (1.0 / WALL_TICKS));
  return P.sensorAdd[s] - age * max(0.0, P.sensorAdd[s] - WALL_ADD);
}
//#endif
//#endif
//#if BACK
// The smell of new food at the sensor at p of an agent at pos, whose sensors lie `so` cells ahead (ADR 0143): as strong at the food as
// the food scent is there. Plasm smells through the soft wall of its own front only: the first cell without a tube on the way from
// the agent to the sensor must smell too, so no agent smells through a wall of old slime or over ground that no arm goes to.
fn smellAt(pos: vec2f, p: vec2f, s: u32, so: f32) -> f32 {
  let there = smellOf(textureLoad(flowMemory, cellXY(vec2i(floor(p))), s, 0).w);
  if (there <= 0.0) { return 0.0; }
  let cells = i32(ceil(so));
  let part = exactly2((p - pos) * exactly(1.0 / f32(max(cells, 1))));
  for (var j = 0; j < cells; j++) {
    let q = cellXY(vec2i(floor(exactly2(pos + exactly2(f32(j) * part)))));
    if (q.x < 0) { return 0.0; }
    let m = textureLoad(flowMemory, q, s, 0);
    if (m.y < F.c.z) {
      if (smellOf(m.w) <= 0.0) { return 0.0; }
      break;
    }
  }
  return exactly(exactly((1.0 / SMELL) * there) * exactly(P.scent.x * exactly(1.0 / exactly(1.0 - P.scent.z))));
}

// What the sensor reads with the smell of new food.
fn smelled(pos: vec2f, p: vec2f, s: u32, clear: i32, so: f32) -> f32 {
  let read = sense(pos, p, s, clear);
  if (read == BLOCKED) { return read; }
  let smell = smellAt(pos, p, s, so);
  if (smell <= 0.0) { return read; }
  return exactly(exactly(read) + exactly(P.food[s] * smell));
}
//#endif
//#if REPEL
// The repellent of slime at the sensor at p that reads `read` (ADR 0134); none at a blocked sensor. Every strain flees it
// alike, with the weight 1: with the weight on light a strain that seeks light would seek slime.
fn slimeAt(p: vec2f, read: f32) -> f32 {
  if (read == BLOCKED) { return 0.0; }
  return textureLoad(repellent, cellXY(vec2i(floor(p))), 0).x;
}

// Whether a sensor that reads a over the repellent ra lies better than one that reads b over rb. The repellent is up to
// thousands of times as strong as the trail beside a colony, and a float32 of both would lose that trail. So the two
// differences are compared, and where the repellent is even, the sensors turn the agent as if there were none.
fn better(a: f32, ra: f32, b: f32, rb: f32) -> bool {
  return select(a - b > ra - rb, a > b, ra == rb);
}

//#endif
// Sense and rotate (Jones 2010, Fig. 3), then the random turn pCD. Returns the new heading.
fn steer(a: Agent, s: u32, rng: ptr<function, u32>, clear: i32) -> f32 {
  let sa = P.sensorAngle[s];
//#if THICK
  // On thick trail the sensors lie farther ahead, by the cube of k at the heading before the turn.
  let k = thickness(a.pos, a.heading, s);
//#if BACK
  let so = P.sensorOffset[s] + addedLook(a.pos, s) * (k * k * k);
//#else
  let so = P.sensorOffset[s] + P.sensorAdd[s] * (k * k * k);
//#endif
//#else
  let so = P.sensorOffset[s];
//#endif
  let ra = P.rotationAngle[s];
//#if TERRITORY
  // The cell of the agent, read once for its three sensors (ADR 0075).
  let d = driftOf(a.pos, s, so);
  let f = sense(a.pos, a.pos + so * dir(a.heading), s, clear, d);
  let l = sense(a.pos, a.pos + so * dir(a.heading - sa), s, clear, d);
  let r = sense(a.pos, a.pos + so * dir(a.heading + sa), s, clear, d);
//#else
//#if BACK
  let f = smelled(a.pos, a.pos + so * dir(a.heading), s, clear, so);
  let l = smelled(a.pos, a.pos + so * dir(a.heading - sa), s, clear, so);
  let r = smelled(a.pos, a.pos + so * dir(a.heading + sa), s, clear, so);
//#else
  let f = sense(a.pos, a.pos + so * dir(a.heading), s, clear);
  let l = sense(a.pos, a.pos + so * dir(a.heading - sa), s, clear);
  let r = sense(a.pos, a.pos + so * dir(a.heading + sa), s, clear);
//#endif
//#endif
  var h = a.heading;
//#if REPEL
  let sf = slimeAt(a.pos + so * dir(a.heading), f);
  let sl = slimeAt(a.pos + so * dir(a.heading - sa), l);
  let sr = slimeAt(a.pos + so * dir(a.heading + sa), r);
  if (better(f, sf, l, sl) && better(f, sf, r, sr)) {
    // keep heading
  } else if (better(l, sl, f, sf) && better(r, sr, f, sf)) {
    h += select(-ra, ra, rand(rng) < 0.5);
  } else if (better(r, sr, l, sl)) {
    h += ra;
  } else if (better(l, sl, r, sr)) {
    h -= ra;
  }
//#else
  if (f > l && f > r) {
    // keep heading
  } else if (f < l && f < r) {
    h += select(-ra, ra, rand(rng) < 0.5);
  } else if (l < r) {
    h += ra;
  } else if (r < l) {
    h -= ra;
  }
//#endif
  if (rand(rng) < P.randomTurn[s]) {
    h = rand(rng) * TAU;
  }
  return h - TAU * floor(h / TAU);
}

// Whether a step senses and turns before its move (ADR 0027). Moving first (Jones 2010, p. 133), every agent moves and
// deposits, then every agent senses and turns, then the map diffuses: a step of these passes senses and turns for the
// moves of the step before, then moves (diffuse.wgsl adds the deposits after the diffusion), so its sensors read the
// map after the last moves and before its diffusion, as Jones' do. The first step after a reset has no moves before
// it: an agent moves with its start heading, as in Jones' first step. Sensing first (P.model.w = 1; Jones 2011,
// p. 1350, Fogleman), every step senses on the map after the last diffusion and then moves.
fn senses() -> bool { return P.grid.w > 0u || P.model.w > 0.0; }

fn randomIn(center: vec2f, radius: f32, rng: ptr<function, u32>) -> vec2f {
  return center + radius * sqrt(rand(rng)) * dir(rand(rng) * TAU);
}

//#if FLOW
// Starvation (ADR 0029): an agent dies with the chance death · half² / (D² + half²), D the flow memory of its cell
// for its strain. On a tube that carries flux D is far above `half`, and the chance is almost 0; on a cell that the
// flux passed by for long it is `death`.
fn starved(a: Agent, id: u32) -> bool {
  let q = cellXY(vec2i(floor(a.pos)));
  if (q.x < 0) { return false; }
  let d = textureLoad(flowMemory, q, a.bits & 3u, 0).x;
  var r = rngSeed(id, STARVE);
//#if SUPPLY
  // Without supply an agent starves with the full chance, whatever the flow memory says (ADR 0132).
//#if BACK
  if (outOf(textureLoad(flowMemory, q, a.bits & 3u, 0).w)) { return rand(&r) < F.e.x; }
//#else
  if (cutOff(textureLoad(flowMemory, q, a.bits & 3u, 0).w)) { return rand(&r) < F.e.x; }
//#endif
//#endif
  return rand(&r) < F.e.x * F.e.y / (d * d + F.e.y);
}

//#endif
//#if BACK
// The direction of WAYS in which the supply of its strain AHEAD cells away is greatest, or −1 where no free way leads to
// more supply than here. The draw picks the first direction, so that equal ways are fair.
fn homeward(a: Agent, id: u32) -> f32 {
  let s = a.bits & 3u;
  let clear = clearanceAt(a.pos);
  var best = supplyIn(textureLoad(flowMemory, cellXY(vec2i(floor(a.pos))), s, 0).w);
  var h = -1.0;
  var r = rngSeed(id, HOMEWARD);
  let first = u32(rand(&r) * f32(WAYS));
  for (var k = 0u; k < WAYS; k++) {
    let t = f32((first + k) % WAYS) * (TAU / f32(WAYS));
    let p = a.pos + AHEAD * dir(t);
    let q = cellXY(vec2i(floor(p)));
    if (q.x < 0) { continue; }
    let there = supplyIn(textureLoad(flowMemory, q, s, 0).w);
//#if SHUT
    if (there > best && openWay(a.pos, p, indexOf(q), clear)) {
//#else
    if (there > best && clearPath(a.pos, p, clear)) {
//#endif
      best = there;
      h = t;
    }
  }
  return h;
}

// Whether a hop of the supply from the cell c along o is open: its cells are, as in flow.wgsl supply(). clearPath() starts at the
// place in the cell. So past the end of a wall it can meet the wall where the supply passes, and plasm would stay there for ever.
fn hopOpen(c: vec2i, o: vec2i) -> bool {
  for (var j = 1; j <= HOP_CELLS; j++) {
    let k = indexOf(cellXY(c + j * o));
    if (!habitable(k)) { return false; }
//#if SHUT
    if (isShut(env[k])) { return false; }
//#endif
  }
  return true;
}

// The hop of the supply that leads to the most supply (ADR 0143), or none where no open hop leads to more than here.
fn hopHome(a: Agent, id: u32) -> vec2f {
  let s = a.bits & 3u;
  let c = vec2i(floor(a.pos));
  var best = supplyIn(textureLoad(flowMemory, cellXY(c), s, 0).w);
  var hop = vec2f(0.0);
  var r = rngSeed(id, HOP);
  let first = u32(rand(&r) * 9.0);
  for (var k = 0u; k < 9u; k++) {
    let n = i32((first + k) % 9u);
    let o = vec2i(n % 3 - 1, n / 3 - 1);
    let q = cellXY(vec2i(floor(a.pos + f32(HOP_CELLS) * vec2f(o))));
    if (n == 4 || q.x < 0) { continue; }
    let there = supplyIn(textureLoad(flowMemory, q, s, 0).w);
    if (there > best && hopOpen(c, o)) {
      best = there;
      hop = f32(HOP_CELLS) * vec2f(o);
    }
  }
  return hop;
}

// One step of a dead agent on its way back. It takes the hops of the supply where no way of AHEAD cells leads to more. Where no
// hop does either, it waits (ADR 0143). Only without supply does it join the reserve.
fn goBack(a: ptr<function, Agent>, id: u32) {
  let q = cellXY(vec2i(floor((*a).pos)));
  if (q.x < 0 || outOf(textureLoad(flowMemory, q, (*a).bits & 3u, 0).w)) {
    (*a).heading = 0.0;
    return;
  }
  let h = homeward(*a, id);
  if (h < 0.0) {
    (*a).pos = wrapPos((*a).pos + hopHome(*a, id));
    return;
  }
  (*a).pos = wrapPos((*a).pos + AHEAD * dir(h));
}

// The number v as it is (flow.wgsl exact(), ADR 0143): the compiler sees no 0 in P.slime.w, so it joins no product with a sum.
fn exactly(v: f32) -> f32 { return bitcast<f32>(bitcast<u32>(v) ^ P.slime.w); }
fn exactly2(v: vec2f) -> vec2f { return bitcast<vec2f>(bitcast<vec2u>(v) ^ vec2u(P.slime.w)); }

// The tube body in the lane y of the flow memory, without the ticks of the wall (flux.wgsl bodyOf()).
fn bodyOf(y: f32) -> f32 { return y - 2.0 * floor(y * 0.5); }

// Whether a step leads to new food: into a cell that smells at least as much as the cell where it starts (ADR 0143).
fn leads(here: f32, there: f32) -> bool { return smellOf(there) > 0.0 && smellOf(there) >= smellOf(here); }

// Empty tubes close (ADR 0143). A tube that starves contracts, so less plasm gets in: a step from ground that is not starved into
// such a tube of its strain passes with the chance D / CLOSED_BELOW, D its flow memory. All plasm goes out. Ground whose
// tube is gone stays free, and so is a step that leads to new food. `here` and `there` are the flow memory of the two cells.
fn letsIn(here: vec4f, there: vec4f, id: u32) -> bool {
  if (there.x >= CLOSED_BELOW || there.y < F.c.z || here.x < CLOSED_BELOW || leads(here.w, there.w)) { return true; }
  var r = rngSeed(id, LUMEN);
  return rand(&r) * CLOSED_BELOW < there.x;
}

// The wall of a thick tube holds its plasm (ADR 0143): a step into a tube less than HOLD_SHARE as thick passes with the chance LEAVE.
// The thickness h stands in the conductivity, g = body (base + D) h (flow.wgsl `update`). No quotient: a graphics card rounds it
// as it likes. A food conducts as food does, so it counts as a thick tube. Ground without a tube is free.
fn holds(here: vec4f, there: vec4f, id: u32) -> bool {
  if (here.y < F.c.z || there.y < F.c.z) { return false; }
  let full = exactly(bodyOf(here.y) * exactly(F.b.x + here.x));
  let less = exactly(bodyOf(there.y) * exactly(F.b.x + there.x));
  let g = min(here.z, full);
  if (g <= exactly(HOLD_FROM * full) || exactly(there.z * full) >= exactly(HOLD_SHARE * exactly(g * less))) { return false; }
  var r = rngSeed(id, WALL);
  return rand(&r) >= LEAVE;
}

// The wall of a new arm (ADR 0143): the same for a step from `start` into an arm with less than ARM_SHARE of the trail, until the wall of the
// arm is old. It is the same draw, so a step meets one wall.
fn armHolds(start: vec2i, end: vec2i, there: vec4f, s: u32, id: u32) -> bool {
  let ticks = floor(there.y * 0.5);
  if (ticks <= WALL_TICKS || ticks > 2.0 * WALL_TICKS) { return false; }
  let t = textureLoad(trail, start, 0)[s];
  if (t <= ARM_TRAIL || textureLoad(trail, end, 0)[s] >= ARM_SHARE * t) { return false; }
  var r = rngSeed(id, WALL);
  return rand(&r) >= LEAVE;
}

// Whether the wall of a tube of the strain s stops the step from `at` to `p`.
fn stopped(at: vec2f, p: vec2f, s: u32, id: u32) -> bool {
  let start = cellXY(vec2i(floor(at)));
  let end = cellXY(vec2i(floor(p)));
  if (start.x < 0 || end.x < 0) { return false; }
  let here = textureLoad(flowMemory, start, s, 0);
  let there = textureLoad(flowMemory, end, s, 0);
  return !letsIn(here, there, id) || holds(here, there, id) || armHolds(start, end, there, s, id);
}

// Whether a step into the cell q lays its trail (ADR 0143): a tube that starves has contracted and holds less plasm, so it takes a
// deposit with the chance D / CLOSED_BELOW. A step that leads to new food lays all of it. `at`: the place where the step starts.
fn laysTrail(at: vec2f, q: vec2i, s: u32, id: u32) -> bool {
  let m = textureLoad(flowMemory, q, s, 0);
  let start = cellXY(vec2i(floor(at)));
  if (m.x >= CLOSED_BELOW || m.y < F.c.z) { return true; }
  if (start.x >= 0 && leads(textureLoad(flowMemory, start, s, 0).w, m.w)) { return true; }
  var r = rngSeed(id, LAY);
  return rand(&r) * CLOSED_BELOW < m.x;
}

//#endif
// While growth runs (P.growth.x: Gf, 0 without growth or without its test), the cut and a painted wall take the plasm
// away (ADR 0039): an alive agent in the wound of a held cut, or under a wall, dies, and the colony grows back from the
// margin. Without growth, placement() puts it elsewhere (ADR 0131). The agent as the step found it.
fn removed(a: Agent) -> bool {
  if (P.growth.x == 0u) { return false; }
  return (P.tool.w == 2.0 && toolDistance(a.pos, P.tool.xy) < P.tool.z) || underWall(a);
}

// Shrinkage: an agent alive at the start of the step dies with the shrink probability, and while growth runs in the
// wound of a cut or under a wall (removed()). Returns false if it is dead.
fn shrinkage(a: ptr<function, Agent>, id: u32) -> bool {
  var alive = ((*a).bits & ALIVE) != 0u;
  if (alive) {
    var r = rngSeed(id, SHRINK);
    alive = rand(&r) >= P.scent.w;
  }
//#if BACK
  if (alive) {
    alive = !starved(*a, id);
    if (!alive) { (*a).heading = ON_WAY; }
  }
//#else
//#if FLOW
  if (alive) { alive = !starved(*a, id); }
//#endif
//#endif
  if (alive) { alive = !removed(*a); }
  (*a).bits = ((*a).bits & ~ALIVE) | select(0u, ALIVE, alive);
  return alive;
}

// Where a tool puts an agent in this step (ADR 0023): a position, its heading and its cell, or cell −1 for none.
struct Spot {
  pos: vec2f,
  heading: f32,
  cell: i32,
}

// A cell a tool may put an agent in: habitable, and with the rule empty at the start of the step (ADR 0008). Only
// the rule reads `occ`, which `advance` binds but never reads.
//#if SHUT
// With Light shuts the way also not lit: no tool and no respawn puts an agent into the light (ADR 0132).
fn openCell(c: i32) -> bool { return habitable(c) && !isShut(env[c]) && (P.cfg.w == 0u || occ[c] == 0u); }
//#else
fn openCell(c: i32) -> bool { return habitable(c) && (P.cfg.w == 0u || occ[c] == 0u); }
//#endif

//#if FLOW
// Where the flow brings a dead agent to life (ADR 0029), or cell −1: the agent draws one random point of the grid. If
// its cell is open (openCell) and holds a tube of the agent's strain, the agent comes to life there with the chance
// birth · (D − from) / (1 − from), D the flow memory of the cell for that strain (ADR 0031: before, any tube gave
// life to the agents of every strain). A pure function of the agent, the parameters, `env`, `occ` and the flow memory,
// as placement() must be; with the rule the agent claims the cell like a move.
// While the cut is held, a point in its wound is no respawn point, with and without growth (ADR 0041): the wound holds
// no plasm, as the placement of the cut skips it (ADR 0038). The test draws no number. It reads the point that the
// agent will hold: wrapPos() changes no point of this draw, which lies inside the grid.
fn respawn(a: Agent, id: u32) -> Spot {
  let none = Spot(a.pos, a.heading, -1);
  if ((a.bits & ALIVE) != 0u) { return none; }
  var rng = rngSeed(id, RESPAWN);
//#if BACK
  // On its way back an agent comes to life where it is, once the cell is open, has supply, and holds a tube through which
  // flow passes (ADR 0133). On food it does so in every tube (ADR 0143). Until then it draws no other cell.
  if (a.heading < 0.0) {
    let at = cellXY(vec2i(floor(a.pos)));
    if (!openCell(indexOf(at)) || (P.tool.w == 2.0 && toolDistance(a.pos, P.tool.xy) < P.tool.z)) { return none; }
    let here = textureLoad(flowMemory, at, a.bits & 3u, 0);
    if (outOf(here.w) || here.y < F.c.z) { return none; }
    if (here.x < ALIVE_FROM && envOf(env[indexOf(at)]).y <= 0.0) { return none; }
    return Spot(a.pos, rand(&rng) * TAU, indexOf(at));
  }
//#endif
  let p = vec2f(rand(&rng) * f32(W()), rand(&rng) * f32(H()));
  if (P.tool.w == 2.0 && toolDistance(p, P.tool.xy) < P.tool.z) { return none; }
  let q = cellXY(vec2i(floor(p)));
  let c = indexOf(q);
  if (!openCell(c)) { return none; }
//#if TERRITORY
  // While the rules of stage 4 run, only onto the territory of the agent's strain (ADR 0068). No draw.
  if (!inTerritoryAt(q, a.bits & 3u)) { return none; }
//#endif
  let m = textureLoad(flowMemory, q, a.bits & 3u, 0);
//#if SUPPLY
  // No dead agent comes to life where the supply is out (ADR 0132). No draw.
//#if BACK
  if (outOf(m.w)) { return none; }
//#else
  if (cutOff(m.w)) { return none; }
//#endif
//#endif
//#if TRAIL
  // Growth on the trail (ADR 0133): on trail of its strain, neither too thin nor too thick, and on ground that is not
  // starved. Light stops growth makes the chance smaller on a lit cell, as for a birth (growth.wgsl lightStops()).
  let near = textureLoad(trail, q, 0)[a.bits & 3u] / P.slimeLow[a.bits & 3u];
  if (m.x * m.x >= F.e.y && near >= TRAIL_LEAST && near <= TRAIL_MOST &&
      rand(&rng) < P.electrode.w * (1.0 - P.electrode.y * envOf(env[c]).z)) {
    return Spot(wrapPos(p), rand(&rng) * TAU, c);
  }
//#endif
  if (m.y < F.c.z || rand(&rng) >= F.e.z * (m.x - F.e.w) / (1.0 - F.e.w)) { return none; }
  return Spot(wrapPos(p), rand(&rng) * TAU, c);
}

//#endif
// An alive agent whose cell is a wall: a wall was painted onto it (ADR 0038). Only while a wall may lie over an alive
// agent (P.extra.w above 0, decision 8): a wall painted, or bytes or an agent written, since the agents were placed on open
// cells (sim.ts reset()). So a scene with its own walls reads nothing more.
// With Light shuts the way an agent in a lit cell counts as one under a wall (ADR 0132). This needs no P.extra.w: the
// light of a scene may lie over the start of the agents.
fn underWall(a: Agent) -> bool {
//#if SHUT
  if ((a.bits & ALIVE) == 0u) { return false; }
  let c = cellOf(a.pos);
  return c >= 0 && ((P.extra.w > 0u && isWall(env[c])) || isShut(env[c]));
//#else
  if (P.extra.w == 0u || (a.bits & ALIVE) == 0u) { return false; }
  let c = cellOf(a.pos);
  return c >= 0 && isWall(env[c]);
//#endif
}

// Whether the cell c of the grid holds plasm of strain s: its trail at the start of the step is at least the low
// level of the strain (ADR 0131).
fn hasPlasm(c: i32, s: u32) -> bool { return textureLoad(trail, cellCoord(u32(c)), 0)[s] >= P.slimeLow[s]; }

// Inoculate takes a dead agent of the tool's strain, with the chance P.tool2.y, to a random point of the brush, and
// never a living one. Cut takes a living agent in the wound to the first point outside it whose cell is open. An agent
// under a wall goes the cut's way, with or without a tool, and outside the wound while the cut is held (ADR 0038).
// - In the extended model it goes back into its colony (ADR 0131): the cell must also hold plasm of its strain,
//   and the points come from a square around the agent. Of the cut: 8 of a square of two radii to each side, then 8 of
//   one twice as large. Under a wall: 8 of one square that reaches P.extra.w cells to each side, and at least as far as
//   the first square of a held cut. It grows with the time since the wall was painted (pack.ts searchReach()).
// - In the Jones model it goes to the first of 8 random points of the grid (Jones 2010, Sec. 4.3).
// While growth runs, such an agent is dead here already (removed(), ADR 0039), and the loops place none.
// After shrinkage, so a pure function of the agent as `claim` leaves it, the parameters, `env`, `occ` and the trail of the
// step before: `claim` and `settle` find the same spot. With the rule the agent claims the cell like a move (`claim`),
// and only the winner goes there (`settle`).
fn placement(a: Agent, id: u32) -> Spot {
  let walled = underWall(a);
//#if FLOW
  if (P.tool.w == 0.0 && !walled) { return respawn(a, id); }
//#else
  if (P.tool.w == 0.0 && !walled) { return Spot(a.pos, a.heading, -1); } // no tool held: the usual step
//#endif
  var rng = rngSeed(id, TOOL);
  let alive = (a.bits & ALIVE) != 0u;
  let cut = P.tool.w == 2.0;
  if (P.tool.w == 1.0 && !alive && f32(a.bits & 3u) == P.tool2.x && rand(&rng) < P.tool2.y) {
    let p = randomIn(P.tool.xy, P.tool.z, &rng);
    let c = cellOf(p);
    if (openCell(c)) { return Spot(wrapPos(p), rand(&rng) * TAU, c); }
  } else if (walled || (cut && alive && toolDistance(a.pos, P.tool.xy) < P.tool.z)) {
    if (P.model.z == 0.0) {
      var reach = 2.0 * select(8.0, max(8.0, P.tool.z), cut);
      if (walled) { reach = max(reach, f32(P.extra.w)); }
      let last = select(2.0 * reach, reach, walled);
      for (; reach <= last; reach *= 2.0) {
        for (var k = 0u; k < 8u; k++) {
          let p = a.pos + reach * vec2f(2.0 * rand(&rng) - 1.0, 2.0 * rand(&rng) - 1.0);
          let c = cellOf(p);
          if (!openCell(c) || (cut && toolDistance(p, P.tool.xy) < P.tool.z)) { continue; }
          if (hasPlasm(c, a.bits & 3u)) { return Spot(wrapPos(p), a.heading, c); }
        }
      }
    } else {
      for (var k = 0u; k < 8u; k++) {
        let p = vec2f(rand(&rng) * f32(W()), rand(&rng) * f32(H()));
        let c = cellOf(p);
        if (openCell(c) && (!cut || toolDistance(p, P.tool.xy) >= P.tool.z)) { return Spot(wrapPos(p), a.heading, c); }
      }
    }
  }
//#if FLOW
  return respawn(a, id);
//#else
  return Spot(a.pos, a.heading, -1);
//#endif
}

fn count(alive: bool, s: u32) {
  if (alive) { atomicAdd(&tally[s], 1u); }
}

fn flushTally(li: u32) {
  workgroupBarrier();
  if (li < 4u) { atomicAdd(&stats[li], atomicLoad(&tally[li])); }
}

@compute @workgroup_size(256)
fn advance(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u,
        @builtin(local_invocation_index) li: u32) {
  let i = index(gid, groups);
  if (i < P.grid.z) {
    var a = agents[i];
    let s = a.bits & 3u;
    let id = agentId(a);
    var alive = shrinkage(&a, id);
    let spot = placement(a, id);
    if (spot.cell >= 0) {
      // A tool puts the agent here instead of its move: it deposits nothing in this step.
      a.pos = spot.pos;
      a.heading = spot.heading;
      a.bits |= ALIVE;
      alive = true;
    } else if (alive) {
      var rng = rngSeed(id, STEER);
      let clear = clearanceAt(a.pos);
      var h = a.heading;
      if (senses()) { h = steer(a, s, &rng, clear); }
//#if THICK
      // On thick trail the step is longer, by k at the heading after the turn. Then a draw of the stream STEER, after
      // those of steer(), makes it shorter or longer.
      let base = P.stepSize[s] + P.stepAdd[s] * thickness(a.pos, h, s);
      let uneven = 1.0 + P.stepNoise[s] * (2.0 * rand(&rng) - 1.0);
      let p = a.pos + min(base * uneven, STEP_MAX) * dir(h);
//#else
      let p = a.pos + P.stepSize[s] * dir(h);
//#endif
//#if BACK
      // The wall of a tube that stops the step is as a wall of the grid: no cell to go to.
      let c = select(cellOf(p), -1, stopped(a.pos, p, s, id));
//#else
      let c = cellOf(p);
//#endif
//#if SHUT
      if (openWay(a.pos, p, c, clear)) {
//#else
      if (habitable(c) && clearPath(a.pos, p, clear)) {
//#endif
//#if BACK
        let at = a.pos;
//#endif
        a.pos = wrapPos(p);
        a.heading = h;
//#if BACK
        if (laysTrail(at, cellXY(vec2i(floor(p))), s, id)) { atomicAdd(&counts[u32(c) * 4u + s], 1u); }
//#else
        atomicAdd(&counts[u32(c) * 4u + s], 1u);
//#endif
      } else {
        var b = rngSeed(id, BLOCK);
        a.heading = rand(&b) * TAU;
      }
    }
//#if BACK
    if (!alive && a.heading < 0.0) { goBack(&a, id); }
//#endif
    agents[i] = a;
    count(alive, s);
  }
  flushTally(li);
}

// Unique per step, so claims never tie (pcg is a bijection on u32 and ids are unique).
fn key(id: u32) -> u32 { return pcg(id ^ pcg(P.grid.w ^ 0x9e3779b9u ^ P.cfg.x)); }

fn destination(a: Agent) -> vec2f { return a.pos + P.stepSize[a.bits & 3u] * dir(a.heading); }

// A move needs a free target: habitable, empty at the start of the step, and no wall on the way.
fn canClaim(a: Agent, c: i32, clear: i32) -> bool {
//#if TERRITORY
  // While the rules of stage 4 run, also a cell of the territory of the agent's strain (ADR 0068).
  if (!inTerritory(c, a.bits & 3u)) { return false; }
//#endif
//#if SHUT
  return c != cellOf(a.pos) && openWay(a.pos, destination(a), c, clear) && occ[c] == 0u;
//#else
  return habitable(c) && c != cellOf(a.pos) && occ[c] == 0u && clearPath(a.pos, destination(a), clear);
//#endif
}

@compute @workgroup_size(256)
fn claim(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let i = index(gid, groups);
  if (i >= P.grid.z) { return; }
  var a = agents[i];
  let id = agentId(a);
//#if TERRITORY
  let found = a;
//#endif
  let alive = shrinkage(&a, id);
//#if TERRITORY
  // While the rules of stage 4 run, a death that the model makes gives its plasm back to the budget (ADR 0100); the cut
  // and a wall take it away (removed()).
  if ((found.bits & ALIVE) != 0u && !alive && !removed(found)) { atomicAdd(&paid.counts[(a.bits & 3u) * 10u + 4u], 1u); }
//#endif
  let spot = placement(a, id);
//#if TERRITORY
  if (spot.cell >= 0 && respawns(a, id)) {
    // A respawn waits for the budget: `pay` draws for it (ADR 0100).
    atomicAdd(&paid.counts[(a.bits & 3u) * 10u + 2u], 1u);
  } else if (spot.cell >= 0) {
//#else
  if (spot.cell >= 0) {
//#endif
    // A tool's spot is claimed like a move; the agent stays as it is until `settle`.
    atomicMax(&claims[spot.cell], key(id));
  } else if (alive) {
    var rng = rngSeed(id, STEER);
    let clear = clearanceAt(a.pos);
    if (senses()) { a.heading = steer(a, a.bits & 3u, &rng, clear); }
    let c = cellOf(destination(a));
    if (canClaim(a, c, clear)) { atomicMax(&claims[c], key(id)); }
  }
  agents[i] = a;
}

@compute @workgroup_size(256)
fn settle(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u,
          @builtin(local_invocation_index) li: u32) {
  let i = index(gid, groups);
  if (i < P.grid.z) {
    var a = agents[i];
    let s = a.bits & 3u;
    let id = agentId(a);
    var alive = (a.bits & ALIVE) != 0u;
    let spot = placement(a, id);
    if (spot.cell >= 0) {
      // The winner of the spot's cell goes there. A loser stays as it is: dead (inoculate), or where it was (cut).
      if (atomicLoad(&claims[spot.cell]) == key(id)) {
        a.pos = spot.pos;
        a.heading = spot.heading;
        a.bits |= ALIVE;
        alive = true;
        atomicAdd(&occNext[spot.cell], 1u);
      } else if (alive) {
        let here = cellOf(a.pos);
        if (here >= 0) { atomicAdd(&occNext[here], 1u); }
      }
      agents[i] = a;
    } else if (alive) {
      let p = destination(a);
      let c = cellOf(p);
      // Moving inside the own cell is always allowed; otherwise the claim must have won.
      var ok = habitable(c) && c == cellOf(a.pos);
//#if SHUT
      // In a lit cell not even that, as under a wall.
      ok = ok && !isShut(env[c]);
//#endif
      if (!ok && canClaim(a, c, clearanceAt(a.pos))) { ok = atomicLoad(&claims[c]) == key(id); }
      if (ok) {
        a.pos = wrapPos(p);
        atomicAdd(&counts[u32(c) * 4u + s], 1u);
        atomicAdd(&occNext[c], 1u);
      } else {
        var b = rngSeed(id, BLOCK);
        a.heading = rand(&b) * TAU;
        let here = cellOf(a.pos);
        if (here >= 0) { atomicAdd(&occNext[here], 1u); }
      }
      agents[i] = a;
    }
    count(alive, s);
  }
  flushTally(li);
}

//#if TERRITORY
// Whether the spot of the dead agent a is a respawn of the flow, and not a dab of the tool Inoculate (placement()):
// the test of the tool with its draws, which placement() makes first.
fn respawns(a: Agent, id: u32) -> bool {
  if ((a.bits & ALIVE) != 0u) { return false; }
  if (P.tool.w != 1.0 || f32(a.bits & 3u) != P.tool2.x) { return true; }
  var rng = rngSeed(id, TOOL);
  if (rand(&rng) >= P.tool2.y) { return true; }
  return !openCell(cellOf(randomIn(P.tool.xy, P.tool.z, &rng)));
}

// The respawns that the budget pays (ADR 0100), after `claim`: while the rules of stage 4 run, each of the n respawns
// of strain s that `claim` counted claims its cell with the chance min(1, max(0, B) / n), B the budget of s before the
// step and a draw of its own. The others stay dead and draw again in the next step.
@compute @workgroup_size(256)
fn pay(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let i = index(gid, groups);
  if (i >= P.grid.z) { return; }
  let a = agents[i];
  let id = agentId(a);
  let spot = placement(a, id);
  if (spot.cell < 0 || !respawns(a, id)) { return; }
  let s = a.bits & 3u;
  let waiting = atomicLoad(&paid.counts[s * 10u + 2u]);
  let chance = min(1.0, max(0.0, paid.states[s * 2u + 1u].y) / f32(waiting));
  var rng = rngSeed(id, PAY_RESPAWN);
  if (rand(&rng) < chance) { atomicMax(&claims[spot.cell], key(id)); }
}

// The respawns that came to life (ADR 0100), after `pay` and before `settle`: a respawn whose key its cell holds. Each
// costs one from the budget. A pass of its own, because `settle` binds as many storage buffers as a pass may.
@compute @workgroup_size(256)
fn reborn(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let i = index(gid, groups);
  if (i >= P.grid.z) { return; }
  let a = agents[i];
  let id = agentId(a);
  let spot = placement(a, id);
  if (spot.cell < 0 || !respawns(a, id) || atomicLoad(&claims[spot.cell]) != key(id)) { return; }
  atomicAdd(&paid.counts[(a.bits & 3u) * 10u + 3u], 1u);
}
//#endif

// Rebuilds occupancy from positions (after init or when collisions are switched on).
@compute @workgroup_size(256)
fn occupy(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let i = index(gid, groups);
  if (i >= P.grid.z) { return; }
  let a = agents[i];
  let c = cellOf(a.pos);
  if ((a.bits & ALIVE) != 0u && c >= 0) { atomicAdd(&occNext[c], 1u); }
}

// Sim.writeAgent: replaces the agent whose id the replacement carries, wherever the sort has put it.
@compute @workgroup_size(256)
fn replace(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) groups: vec3u) {
  let i = index(gid, groups);
  if (i < P.grid.z && agentId(agents[i]) == agentId(replacement)) { agents[i] = replacement; }
}
