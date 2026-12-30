// One point per agent into a per-cell target, combined by blending (gl/sim.ts), after tools.glsl:
// kind 0 deposit (moved agents, additive, one lane per strain), 1 claims (MAX of keys) of moves and of tools' spots,
// 2 occupancy (additive), 3 tally of alive agents per strain (additive, see below),
// 4 deposit into one panel per strain (2 × 2 panels of the grid size), for exact counts without
// float blending (gl/sim.ts deposit()), 5 start claims (MAX of keys) of agents that wait for a free cell of
// their own (init.frag).
// Points that follow each other lie close together on the grid. While agents share cells the sort moves the agents
// themselves (`sorted` 1, ADR 0142), and point k draws the agent at place k. With one agent per cell the agents stay
// in the order of their ids, and point k draws the agent that place k of `order` names (order.frag). Each kind sums
// integers or takes a maximum, which no order changes.

uniform sampler2D agents;
uniform sampler2D order;
uniform int agentWidth;
uniform int sorted;
uniform int kind;
uniform int tallySide; // kind 3: side of the square tally target
uniform vec4 unit;     // kind 4: value per agent

flat out vec4 value;

void main() {
  // The id of the agent, for the kinds of one agent per cell. The agents that moved need none: `i` is their place, by
  // which kind 3 spreads them.
  int i = gl_VertexID;
  ivec2 t;
  if (sorted == 1) {
    t = blockTexel(i, textureSize(agents, 0));
  } else {
    i = int(texelFetch(order, ivec2(i % agentWidth, i / agentWidth), 0).y);
    t = ivec2(i % agentWidth, i / agentWidth);
  }
  vec4 a = texelFetch(agents, t, 0);
  uint bits = bitsOf(a);
  int s = int(bits & 3u);
  // A slot past the last agent is never alive (init.frag).
  bool alive = (bits & ALIVE) != 0u;
  // The cell of the point as cellXY() gives it, (−1, −1) for none: cellCoord() of an index would divide.
  ivec2 c = ivec2(-1);
  ivec2 panel = ivec2(0);
  float panels = 1.0;
  value = vec4(0.0);
  gl_PointSize = 1.0;
  if (kind == 5 && (bits & WANTS) != 0u && uint(i) < P.grid.z) {
    ivec2 q = cellXY(ivec2(floor(a.xy)));
    if (habitable(q) && texelFetch(occ, q, 0).r < 0.5) {
      c = q;
      value = vec4(startKey(uint(i)));
    }
  } else if (kind == 1 && (bits & WANTS) != 0u && uint(i) < P.grid.z) {
    // A tool's spot (agents.frag mode 1 marks it with PLACE; the agent may be dead), or the target of a move.
    if ((bits & PLACE) != 0u) {
      int spot = placement(a, uint(i)).cell;
      if (spot >= 0) c = cellCoord(spot);
    } else {
      c = cellXY(ivec2(floor(destination(a))));
    }
    value = vec4(claimKey(uint(i)));
  } else if (alive) {
    if ((kind == 0 || kind == 4) && (bits & MOVED) != 0u) {
      c = cellXY(ivec2(floor(a.xy)));
      if (kind == 0) {
        value[s] = 1.0;
      } else {
        value = unit;
        panel = ivec2(s & 1, s >> 1);
        panels = 2.0;
      }
    } else if (kind == 2) {
      c = cellXY(ivec2(floor(a.xy)));
      value = vec4(1.0);
    } else if (kind == 3) {
      // Agent i adds 1 to its strain's lane of pixel i mod n² (n = tallySide). Spread like this, no
      // pixel sums more than 2^24 / n² agents: 1024 for n = 128, exact even in half floats.
      int n = tallySide;
      int k = i % (n * n);
      value[s] = 1.0;
      gl_Position = vec4((vec2(k % n, k / n) + 0.5) / float(n) * 2.0 - 1.0, 0.0, 1.0);
      return;
    }
  }
  if (c.x < 0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0); // outside the clip volume: dropped
    return;
  }
  vec2 q = vec2(c + panel * ivec2(W(), H())) + 0.5;
  gl_Position = vec4(q / (panels * vec2(W(), H())) * 2.0 - 1.0, 0.0, 1.0);
}
