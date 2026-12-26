// Shared by all simulation shaders. Every member is 16 bytes, so the layout is sequential
// and src/engine/pack.ts can write it slot by slot.
struct Params {
  grid: vec4u,           // W, H, agent count, step
  cfg: vec4u,            // seed, strain count, boundary (0 wrap, 1 box, 2 dish), collisions
  sensorAngle: vec4f,    // radians, one lane per strain
  sensorOffset: vec4f,   // cells
  rotationAngle: vec4f,  // radians
  stepSize: vec4f,       // cells
  deposit: vec4f,
  keep: vec4f,           // 1 − decay
  randomTurn: vec4f,     // probability
  food: vec4f,           // weight of food scent
  light: vec4f,          // weight of light repellent
  attraction: array<vec4f, 4>, // row s: weight of each strain's trail for strain s
  scent: vec4f,          // food source, light source, scent keep, shrink probability
  tool: vec4f,           // x, y (cells), radius, kind (0 none, 1 inoculate, 2 cut)
  tool2: vec4f,          // strain, chance per step to place a dead agent (inoculate), 1 if a cut keeps the chemicals, unused
  strainEnd: vec4u,      // exclusive end index of each strain's agents (initial layout)
  extra: vec4u,          // layout, walls (1 if the environment may hold walls), start claim round, 0 or, while a wall may lie over agents, how many cells to each side an agent under it looks for its colony (ADR 0038, 0131)
  model: vec4f,          // trail saturation K (0 off), covered food factor (1 off), 1 in the Jones model (walls diffuse, a cut scatters its agents), 1 if a step senses first (ADR 0022, 0027)
  growth: vec4u,         // growth test every Gf steps (0 off), window Gw, Gmin, Gmax (ADR 0025)
  shrinkage: vec4u,      // shrinkage test every Sf steps (0 off), window Sw, Smin, Smax (ADR 0025)
  startEnd: vec4u,       // exclusive end index of each strain's agents alive at the start (ADR 0025)
  electrode: vec4f,      // the source of a cell of an electrode (ADR 0047); y: Light stops growth (ADR 0050); z: the supply that a hop costs (ADR 0132); w: Growth on the trail (ADR 0133)
  slimeLow: vec4f,       // per strain the trail from which a cell holds plasm (ADR 0055; flow.ts trailLevels())
  slime: vec4u,          // the life time of the slime in steps, 0 for no slime (ADR 0055); y: the repellent of a cell with slime in grains (ADR 0134); z, w unused
  drift: vec4f,          // per strain the weight of the pressure in the sensors, with the rules of stage 4 (ADR 0070)
  // Per strain the rules of agents that share cells; 0 without them (pack.ts, thick-reference.ts).
  sensorAdd: vec4f,      // cells that the sensors lie farther ahead on thick trail
  stepAdd: vec4f,        // cells that a step is longer on thick trail
  thickTrail: vec4f,     // the trail from which both extras act in full
  lookAhead: vec4f,      // cells ahead of the agent where it reads that trail
  stepNoise: vec4f,      // the share by which a step is randomly shorter or longer
  crowdLimit: vec4f,     // the most agents of a cell whose deposit counts, under a root; 0 for no limit and no root
}

struct Agent {
  pos: vec2f,
  heading: f32,
  bits: u32, // bits 0–1 strain, bit 2 alive, bits 3–26 id (ADR 0005)
}

const PI = 3.14159265358979;
const TAU = 6.28318530717959;
const BLOCKED = -1e30; // sensor value for walls and outside; finite on purpose
const ALIVE = 4u;
const ID_SHIFT = 3u; // the id field starts here; up to 2^24 agents (webgpu.ts MAX_AGENTS)

@group(0) @binding(0) var<uniform> P: Params;

fn W() -> u32 { return P.grid.x; }
fn H() -> u32 { return P.grid.y; }

// PCG hash (Jarzynski & Olano 2020). A bijection on u32, also used for collision keys.
fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

// Persistent agent id: its slot at init. The sort (sort.wgsl) moves agents between slots, so random
// streams and collision keys use the id, never the slot.
fn agentId(a: Agent) -> u32 { return a.bits >> ID_SHIFT; }

// Stateless stream: one seed per (agent id, step), advanced per draw.
fn rngSeed(id: u32, salt: u32) -> u32 {
  return pcg(id ^ pcg(P.grid.w ^ pcg(P.cfg.x ^ salt)));
}
fn rand(s: ptr<function, u32>) -> f32 {
  *s = pcg(*s);
  return f32(*s >> 8u) * (1.0 / 16777216.0);
}

// Direction for any angle; reduces to [−π, π) first, where WGSL guarantees sin/cos accuracy.
fn dir(a: f32) -> vec2f {
  let w = a - TAU * floor((a + PI) / TAU);
  return vec2f(cos(w), sin(w));
}

// A cell coordinate wrapped into a periodic grid of n cells, in integers (wrapCell in common.glsl).
// - Less than one period outside the grid, as every move and almost every sensor is: comparisons, then one addition or
//   subtraction of n. That is the cell the remainders give, and an integer remainder is slow on Apple GPUs (ADR 0028).
// - Farther out: the remainders. % keeps the sign of c.
fn wrapCell(c: vec2i, n: vec2i) -> vec2i {
  if (all(c >= -n) && all(c < 2 * n)) {
    return c + select(vec2i(0), n, c < vec2i(0)) - select(vec2i(0), n, c >= n);
  }
  return ((c % n) + n) % n;
}

// A position wrapped into the periodic grid, in the cell of its floor. That cell is the one that cellOf(p) gives on
// the periodic grid, and for every p inside a closed arena: a move or a tool puts an agent in the cell it claimed and
// counted (ADR 0023).
// - The whole periods come from integers. Before, p − size · floor(p / size) took them from a float division, which
//   is not exact on every GPU: on an Apple M3 Pro, x = 479.99997 on a side of 480 wrapped to −0.00003.
// - Then one subtraction of two exact f32 values rounds once, as the old formula did where its division was right.
// - That rounding can reach the next cell: x = −1.000001 lies in cell 510 of a grid 512 cells wide, and wraps to
//   511.0. The largest f32 below the upper edge of the cell keeps it in its cell.
fn wrapPos(p: vec2f) -> vec2f {
  let c = vec2i(floor(p));
  let lo = wrapCell(c, vec2i(i32(W()), i32(H())));
  return min(p - vec2f(c - lo), bitcast<vec2f>(bitcast<vec2u>(vec2f(lo) + 1.0) - 1u));
}

// The dish of Jones' closed arenas (Jones 2010, Fig. 18 and 19, p. 145–146): its diameter is 0.947 and 0.944 of the
// lattice's side there. DISH_FILL in common.glsl, render.wgsl, view.glsl and src/engine/brush.ts is the same (a test
// checks them; ADR 0027).
const DISH_FILL = 0.945;
fn dishRadius() -> f32 { return DISH_FILL * 0.5 * f32(min(W(), H())); }

// The distance from p to the centre q of an agent tool. On the periodic grid it is the distance to the nearest copy
// of q (the minimum image): a tool held on a copy of the grid acts on the cells the copy shows, and one across an edge
// acts on both sides (ADR 0026). Inside a closed arena it is the plain distance.
fn toolDistance(p: vec2f, q: vec2f) -> f32 {
  var d = p - q;
  if (P.cfg.z == 0u) {
    let s = vec2f(f32(W()), f32(H()));
    d -= s * round(d / s);
  }
  return length(d);
}

// The cell at c as coordinates inside the grid: wrapped for the periodic boundary, or (−1, −1) outside a closed arena.
// Agents and diffusion share this rule, so a position is habitable exactly when its cell is. A pass that reads a
// texture at the cell takes the coordinates from here: cellCoord() of the index divides, which is slow (ADR 0028).
fn cellXY(c: vec2i) -> vec2i {
  let size = vec2i(i32(W()), i32(H()));
  if (P.cfg.z == 0u) { return wrapCell(c, size); }
  if (any(c < vec2i(0)) || any(c >= size)) { return vec2i(-1); }
  if (P.cfg.z == 2u && distance(vec2f(c) + 0.5, 0.5 * vec2f(size)) > dishRadius()) { return vec2i(-1); }
  return c;
}

// The index of a cell from its coordinates as cellXY() gives them: −1 outside a closed arena.
fn indexOf(q: vec2i) -> i32 { return select(q.y * i32(W()) + q.x, -1, q.x < 0); }

// Index of a cell, wrapped for the periodic boundary, or −1 outside a closed arena.
fn cellAt(c: vec2i) -> i32 { return indexOf(cellXY(c)); }

fn cellOf(p: vec2f) -> i32 { return cellAt(vec2i(floor(p))); }

fn cellCoord(i: u32) -> vec2i { return vec2i(i32(i % W()), i32(i / W())); }

// Environment bytes: x wall, y food, z light (0…1), w electrode (128 / 255 the anode, 1 the cathode; ADR 0047).
fn envOf(e: u32) -> vec4f { return unpack4x8unorm(e); }
// A cell is a wall when its wall byte is at least 128 (0.5). isWall in common.glsl uses the same threshold.
const WALL_BYTE = 128u;
fn isWall(e: u32) -> bool { return (e & 0xffu) >= WALL_BYTE; }

// With the setting Light shuts the way (ADR 0132) a cell whose light byte is at least 128 is shut: no agent enters it.
// Only the passes with `//#if SHUT` ask this. isShut in common.glsl uses the same threshold.
fn isShut(e: u32) -> bool { return ((e >> 16u) & 0xffu) >= WALL_BYTE; }

// The supply of a cell from the foods (ADR 0132), as the lane w of the flow memory holds it while Supply reach is above
// 0 (`//#if SUPPLY`): −1 − R, R the part of the reach that is left, 0 to 1. A value above 0 is the role of a site at its port, whose supply is
// full. 0 is a cell that no pass of the rule wrote yet: it has full supply, so that nothing starves at the start or
// when the rule comes on in a running scene.
fn supplyOf(w: f32) -> f32 { return select(-1.0 - w, 1.0, w >= 0.0); }
fn cutOff(w: f32) -> bool { return w == -1.0; }

// Cells per side of a clearance tile (walls.wgsl, ADR 0020); CLEAR_TILE in common.glsl and src/engine/pack.ts is the
// same.
const CLEAR_TILE = 8;
