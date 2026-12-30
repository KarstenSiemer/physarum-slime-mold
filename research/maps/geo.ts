// The pure helpers of the map pipeline (research/maps/SPEC.md): the projection, the simplification and the clipping
// of lines, the choice of places, the move of a place away from a wall, the corridors over the sea and the scale of a
// country. build.ts uses them; geo.test.ts tests each of them on a known case. Every length is in units of the dish
// frame unless a name says km.

/** A point: x and y, or lon and lat in degrees. */
export type Point = readonly [number, number];

/** The radius of the earth: the mean radius of WGS 84, in km. */
export const EARTH_RADIUS_KM = 6371.0088;
/** The radius of the dish in the dish frame (DISH_FILL 0.945 in src/engine/brush.ts, halved). */
export const DISH_RADIUS = 0.4725;
/** The land of a country lies within this distance of the centre: its walls need room inside the dish. */
export const COUNTRY_FIT = 0.455;
/** A place lies within this distance of the centre. */
export const PLACE_LIMIT = 0.44;
/** The least distance of two places. */
export const PLACE_APART = 0.03;
/** The least distance of a place from a hub of seven foods: its dabs reach 0.026 from its centre. */
export const HUB_APART = 0.05;
/**
 * The least distance of a place from a wall: food radius 0.0087 + wall radius 0.0039, rounded up, so that no wall
 * paints over the food. The closest food of the scene Tokyo rail network lies 0.0141 from its coast.
 */
export const WALL_CLEARANCE = 0.013;
/** The tolerance of Douglas–Peucker: half a cell of a 512 grid. */
export const SIMPLIFY_TOLERANCE = 0.001;
/** The least width of a corridor, between the lines of its two walls: about 6 free cells between the walls. */
export const CORRIDOR_MIN_WIDTH = 0.02;

const RAD = Math.PI / 180;

/**
 * The azimuthal equidistant projection around `center` (lon, lat in degrees) on a sphere of EARTH_RADIUS_KM: a point
 * lies at its great-circle distance from the centre, in the direction of its azimuth, north up at the centre. The
 * result is in the dish frame: x to the east, y to the south, `kmPerUnit` km per unit.
 */
export function project([lon, lat]: Point, [lon0, lat0]: Point, kmPerUnit: number): [number, number] {
  const [p, p0, dl] = [lat * RAD, lat0 * RAD, (lon - lon0) * RAD];
  const east = Math.cos(p) * Math.sin(dl);
  const north = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(dl);
  const sin = Math.hypot(east, north);
  if (sin === 0) return [0, 0];
  const c = Math.atan2(sin, Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(dl));
  const d = (EARTH_RADIUS_KM * c) / kmPerUnit;
  return [(d * east) / sin, (-d * north) / sin];
}

/** The inverse of project(): lon and lat in degrees of a point of the dish frame. */
export function unproject([x, y]: Point, [lon0, lat0]: Point, kmPerUnit: number): [number, number] {
  const c = (Math.hypot(x, y) * kmPerUnit) / EARTH_RADIUS_KM;
  if (c === 0) return [lon0, lat0];
  // The azimuth from north, clockwise; y of the frame points south.
  const az = Math.atan2(x, -y);
  const p0 = lat0 * RAD;
  const lat = Math.asin(Math.sin(p0) * Math.cos(c) + Math.cos(p0) * Math.sin(c) * Math.cos(az));
  const dl = Math.atan2(Math.sin(az) * Math.sin(c) * Math.cos(p0), Math.cos(c) - Math.sin(p0) * Math.sin(lat));
  const lon = ((((lon0 + dl / RAD + 180) % 360) + 360) % 360) - 180;
  return [lon, lat / RAD];
}

/** The point of the segment a–b nearest to p. */
export function nearestOnSegment(p: Point, a: Point, b: Point): [number, number] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** The distance of p to the segment a–b. */
export function segmentDistance(p: Point, a: Point, b: Point): number {
  const q = nearestOnSegment(p, a, b);
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}

/**
 * Douglas–Peucker: the points of a line that stay when no left-out point lies farther than `tolerance` from the
 * line between the points kept around it. The ends stay. A loop with a stack instead of recursion: a coast has
 * thousands of points.
 */
export function simplify(line: readonly Point[], tolerance: number): Point[] {
  if (line.length < 3) return [...line];
  const keep = new Uint8Array(line.length);
  keep[0] = 1;
  keep[line.length - 1] = 1;
  const todo: [number, number][] = [[0, line.length - 1]];
  while (todo.length > 0) {
    const [first, last] = todo.pop()!;
    let worst = -1;
    let far = tolerance;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance(line[i]!, line[first]!, line[last]!);
      if (d > far) [far, worst] = [d, i];
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    todo.push([first, worst], [worst, last]);
  }
  return line.filter((_, i) => keep[i] === 1);
}

/** The point at t of the segment a–b; the ends exactly. */
function lerp(a: Point, b: Point, t: number): Point {
  if (t === 0) return a;
  if (t === 1) return b;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

/**
 * The parts of a segment a–b to keep: the cuts `ts` along it (between 0 and 1) split it into pieces, and a piece
 * stays when its middle is kept. Pieces that touch are one.
 */
function keptParts(a: Point, b: Point, ts: number[], kept: (p: Point) => boolean): [number, number][] {
  const cuts = [0, ...ts.filter((t) => t > 1e-12 && t < 1 - 1e-12).sort((u, v) => u - v), 1];
  const parts: [number, number][] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [t0, t1] = [cuts[i]!, cuts[i + 1]!];
    if (t1 - t0 <= 1e-12 || !kept(lerp(a, b, (t0 + t1) / 2))) continue;
    const last = parts[parts.length - 1];
    if (last?.[1] === t0) last[1] = t1;
    else parts.push([t0, t1]);
  }
  return parts;
}

/**
 * The pieces of a line that stay, from the parts of each segment that `parts` keeps. A closed line (its first point
 * is its last) whose start stays is one piece across its start, not two.
 */
function clipLine(line: readonly Point[], parts: (a: Point, b: Point) => [number, number][]): Point[][] {
  const pieces: Point[][] = [];
  let piece: Point[] = [];
  const flush = () => {
    if (piece.length >= 2) pieces.push(piece);
    piece = [];
  };
  // Whether the open piece ends at the start of the next segment.
  let open = false;
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const kept = parts(a, b);
    if (!(open && kept[0]?.[0] === 0)) flush();
    open = false;
    for (const [t0, t1] of kept) {
      if (piece.length === 0) piece.push(lerp(a, b, t0));
      piece.push(lerp(a, b, t1));
      open = t1 === 1;
      if (!open) flush();
    }
  }
  flush();
  const [first, last] = [line[0], line[line.length - 1]];
  const closed = first !== undefined && first[0] === last?.[0] && first[1] === last[1];
  const start = pieces[0]?.[0];
  if (closed && pieces.length > 1 && start === first) {
    const end = pieces.pop()!;
    if (end[end.length - 1] === last) pieces[0] = [...end, ...pieces[0]!.slice(1)];
    else pieces.push(end);
  }
  return pieces;
}

/** Where the segment a–b crosses the circle of `radius` around the origin, as t along it. */
function circleCrossings(a: Point, b: Point, radius: number): number[] {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const qa = dx * dx + dy * dy;
  if (qa === 0) return [];
  const qb = 2 * (a[0] * dx + a[1] * dy);
  const qc = a[0] * a[0] + a[1] * a[1] - radius * radius;
  const disc = qb * qb - 4 * qa * qc;
  if (disc < 0) return [];
  const root = Math.sqrt(disc);
  return [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)];
}

/** The pieces of a line inside the circle of `radius` around the origin, cut at the circle. */
export function clipToCircle(line: readonly Point[], radius = DISH_RADIUS): Point[][] {
  const inside = (p: Point) => Math.hypot(p[0], p[1]) <= radius;
  return clipLine(line, (a, b) => keptParts(a, b, circleCrossings(a, b, radius), inside));
}

/** Where the segment a–b crosses the segment c–d, as t along a–b; undefined if they do not cross or are parallel. */
function crossing(a: Point, b: Point, c: Point, d: Point): number | undefined {
  const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const den = rx * sy - ry * sx;
  if (den === 0) return undefined;
  const [qx, qy] = [c[0] - a[0], c[1] - a[1]];
  const t = (qx * sy - qy * sx) / den;
  const u = (qx * ry - qy * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}

/** Whether p lies inside the rings (even–odd: a hole is a ring inside a ring). */
export function insideRings(p: Point, rings: readonly (readonly Point[])[]): boolean {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = [ring[i]!, ring[j]!];
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0])
        inside = !inside;
    }
  return inside;
}

/** The edges of rings with their bounding boxes, for the search of crossings. */
interface Edge {
  a: Point;
  b: Point;
  box: [number, number, number, number];
}

function edgesOf(rings: readonly (readonly Point[])[]): Edge[] {
  const edges: Edge[] = [];
  for (const ring of rings)
    for (let i = 0; i + 1 < ring.length; i++) {
      const [a, b] = [ring[i]!, ring[i + 1]!];
      edges.push({
        a,
        b,
        box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
      });
    }
  return edges;
}

function crossingsWith(a: Point, b: Point, edges: readonly Edge[]): number[] {
  const [x0, y0, x1, y1] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const ts: number[] = [];
  for (const { a: c, b: d, box } of edges) {
    if (box[0] > x1 || box[2] < x0 || box[1] > y1 || box[3] < y0) continue;
    const t = crossing(a, b, c, d);
    if (t !== undefined) ts.push(t);
  }
  return ts;
}

/**
 * The pieces of a line inside (or with `keep` 'outside', outside) the area of closed rings, cut where it crosses
 * them. Used for the shore of a lake as far as it lies inside the land, and for the walls outside a corridor.
 */
export function clipToRings(
  line: readonly Point[],
  rings: readonly (readonly Point[])[],
  keep: 'inside' | 'outside' = 'inside',
): Point[][] {
  const edges = edgesOf(rings);
  const kept = (p: Point) => insideRings(p, rings) === (keep === 'inside');
  return clipLine(line, (a, b) => keptParts(a, b, crossingsWith(a, b, edges), kept));
}

/** A candidate for a place: its name, its position in the dish frame and its population. */
export interface Candidate {
  name: string;
  at: Point;
  population: number;
}

/** A place that the rule took: where the candidate was and where the place is. */
export interface Taken {
  name: string;
  at: Point;
  from: Point;
  population: number;
}

/**
 * The rule of the places (SPEC.md, "The places"): the candidates by population, largest first, ties by name; one is
 * taken if it lies inside PLACE_LIMIT, at least `hubApart` from the hub and `apart` from every place taken before,
 * until `maxPlaces`. `apart` is PLACE_APART or more on 512 cells; `hubApart` is HUB_APART for a hub of seven foods
 * and `apart` for a hub of one. On 1024 cells the caller halves PLACE_APART and HUB_APART. `settle` moves a candidate away from the walls before the test, or gives the reason why it
 * cannot stay; the distances are those of the place after the move.
 */
export function choosePlaces(
  hub: Point,
  candidates: readonly Candidate[],
  maxPlaces: number,
  settle: (at: Point) => Point | string = (at) => at,
  { apart = PLACE_APART, hubApart = HUB_APART }: { apart?: number; hubApart?: number } = {},
): { taken: Taken[]; skipped: { name: string; reason: string }[] } {
  const order = [...candidates].sort(
    (a, b) => b.population - a.population || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  const taken: Taken[] = [];
  const skipped: { name: string; reason: string }[] = [];
  const f = (v: number) => v.toFixed(4);
  for (const c of order) {
    const skip = (reason: string) => skipped.push({ name: c.name, reason });
    if (taken.length >= maxPlaces) {
      skip(`the list is full (maxPlaces ${String(maxPlaces)})`);
      continue;
    }
    // A candidate beyond the limit is skipped for that reason, before a move could give another one.
    const r0 = Math.hypot(c.at[0], c.at[1]);
    if (r0 > PLACE_LIMIT) {
      skip(`${f(r0)} from the centre, beyond ${String(PLACE_LIMIT)}`);
      continue;
    }
    const at = settle(c.at);
    if (typeof at === 'string') {
      skip(at);
      continue;
    }
    const r = Math.hypot(at[0], at[1]);
    if (r > PLACE_LIMIT) {
      skip(`${f(r)} from the centre, beyond ${String(PLACE_LIMIT)}`);
      continue;
    }
    const fromHub = Math.hypot(at[0] - hub[0], at[1] - hub[1]);
    if (fromHub < hubApart) {
      skip(`${f(fromHub)} from the hub, below ${String(hubApart)}`);
      continue;
    }
    const near = taken
      .map((t) => ({ name: t.name, d: Math.hypot(at[0] - t.at[0], at[1] - t.at[1]) }))
      .filter(({ d }) => d < apart)
      .sort((a, b) => a.d - b.d)[0];
    if (near) {
      skip(`${f(near.d)} from ${near.name}, below ${String(apart)}`);
      continue;
    }
    taken.push({ name: c.name, at, from: c.at, population: c.population });
  }
  return { taken, skipped };
}

/** The nearest point on any of the walls (polylines) to p, and its distance. */
export function nearestWall(p: Point, walls: readonly (readonly Point[])[]): { d: number; at: Point; along: Point } {
  let best = { d: Infinity, at: p, along: [1, 0] as Point };
  for (const wall of walls)
    for (let i = 0; i + 1 < wall.length; i++) {
      const [a, b] = [wall[i]!, wall[i + 1]!];
      const q = nearestOnSegment(p, a, b);
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best.d) best = { d, at: q, along: [b[0] - a[0], b[1] - a[1]] };
    }
  return best;
}

/** Whether the straight way from p to q crosses a wall. */
function crossesWall(p: Point, q: Point, walls: readonly (readonly Point[])[]): boolean {
  for (const wall of walls)
    for (let i = 0; i + 1 < wall.length; i++) if (crossing(p, q, wall[i]!, wall[i + 1]!) !== undefined) return true;
  return false;
}

/**
 * A place closer than `clearance` to a wall, moved along the shortest way to a point `clearance` from every wall,
 * on the side of the wall it is on (the land side, if the place is on land). First the move straight away from the
 * nearest wall, repeated while another wall is too close (a bay, a narrow strip of land). If that does not settle
 * within `steps` moves and `maxMove`, the nearest free point on rings around the place, in steps of 1/32 of the
 * clearance, that a straight way reaches without crossing a wall. Returns the place, or undefined if there is no room
 * within `maxMove`.
 */
export function moveInland(
  p: Point,
  walls: readonly (readonly Point[])[],
  clearance: number,
  { steps = 20, maxMove = 2 * clearance } = {},
): Point | undefined {
  if (nearestWall(p, walls).d >= clearance) return p;
  // Only the walls near the place matter: the pieces within reach of every point that the move may reach.
  const reach = maxMove + clearance;
  const near = walls.flatMap((wall) =>
    wall.slice(0, -1).flatMap((a, i) => {
      const b = wall[i + 1]!;
      return segmentDistance(p, a, b) <= reach ? [[a, b]] : [];
    }),
  );
  const free = (q: Point) => nearestWall(q, near).d >= clearance && !crossesWall(p, q, near);
  let q = p;
  for (let step = 0; step < steps; step++) {
    const wall = nearestWall(q, near);
    if (wall.d >= clearance) break;
    let [ux, uy] = [q[0] - wall.at[0], q[1] - wall.at[1]];
    if (wall.d === 0) {
      // On the wall: the normal of the segment, to its left.
      const len = Math.hypot(wall.along[0], wall.along[1]) || 1;
      [ux, uy] = [-wall.along[1] / len, wall.along[0] / len];
    } else [ux, uy] = [ux / wall.d, uy / wall.d];
    q = [wall.at[0] + ux * clearance, wall.at[1] + uy * clearance];
  }
  if (Math.hypot(q[0] - p[0], q[1] - p[1]) <= maxMove && free(q)) return q;
  const step = clearance / 32;
  for (let r = step; r <= maxMove + 1e-12; r += step) {
    let best: { q: Point; d: number } | undefined;
    for (let k = 0; k < 96; k++) {
      const a = (k / 96) * 2 * Math.PI;
      const c: Point = [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)];
      if (!free(c)) continue;
      const d = nearestWall(c, near).d;
      if (!best || d > best.d) best = { q: c, d };
    }
    if (best) return best.q;
  }
  return undefined;
}

/** A corridor over the sea in the dish frame: the axis from `from` to `to` (points on land) and the full width. */
export interface Corridor {
  name: string;
  from: Point;
  to: Point;
  width: number;
}

/** The rectangle of a corridor: its corners, in order, closed. */
export function corridorRect({ from, to, width }: Corridor): Point[] {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [nx, ny] = [((from[1] - to[1]) / len) * (width / 2), ((to[0] - from[0]) / len) * (width / 2)];
  const a: Point = [from[0] + nx, from[1] + ny];
  return [a, [to[0] + nx, to[1] + ny], [to[0] - nx, to[1] - ny], [from[0] - nx, from[1] - ny], a];
}

/**
 * A corridor through the walls: the parts of the walls inside its rectangle go, and walls close it against the sea.
 * - Without `land` (a city, whose coast is open lines): its two long sides become walls from coast to coast, that is
 *   from the first to the last place where a side crosses a wall. The short sides must lie on land: a wall that
 *   crosses one would leave the sea open to the corridor, and a side that crosses fewer than two walls has an end in
 *   the sea. Both are errors.
 * - With `land` (a country: the rings of its land): both ends must lie on land, and the parts of the rectangle's
 *   sides that lie outside the land become walls. Where both ends lie on land, these are the two long sides from coast to coast, as above; where a
 *   short side crosses a coast (a corridor wider than the land at its end), its part over the sea is a wall too.
 */
export function cutCorridor(
  walls: readonly (readonly Point[])[],
  corridor: Corridor,
  land?: readonly (readonly Point[])[],
): Point[][] {
  const rect = corridorRect(corridor);
  const open = walls.flatMap((w) => clipToRings(w, [rect], 'outside'));
  if (land) {
    for (const [end, at] of [
      ['from', corridor.from],
      ['to', corridor.to],
    ] as const)
      if (!insideRings(at, land)) throw new Error(`corridor ${corridor.name}: its end "${end}" lies in the sea`);
    const sea = clipToRings(rect, land, 'outside');
    if (sea.length === 0) throw new Error(`corridor ${corridor.name}: its rectangle lies on land`);
    return [...open, ...sea];
  }
  const [a, b, c, d] = [rect[0]!, rect[1]!, rect[2]!, rect[3]!];
  const edges = edgesOf(walls);
  for (const [p, q, end] of [
    [b, c, 'to'],
    [d, a, 'from'],
  ] as const)
    if (crossingsWith(p, q, edges).length > 0)
      throw new Error(`corridor ${corridor.name}: a wall crosses its end at "${end}"; put the end farther inland`);
  const sides: Point[][] = [];
  for (const [p, q] of [
    [a, b],
    [d, c],
  ] as const) {
    const ts = crossingsWith(p, q, edges);
    // A side leaves one coast and reaches another: fewer than two crossings means an end lies in the sea.
    if (ts.length < 2) throw new Error(`corridor ${corridor.name}: a long side crosses fewer than two walls`);
    sides.push([lerp(p, q, Math.min(...ts)), lerp(p, q, Math.max(...ts))]);
  }
  return [...open, ...sides];
}

/**
 * The scale of a country: km per unit, so that the farthest point of the land lies COUNTRY_FIT (or `fit`) from the
 * centre. The projection keeps the distance from the centre, so the farthest point is the one at the largest
 * great-circle distance. Rounded up to 4 decimals, so that the land stays within `fit`.
 */
export function countryScale(rings: readonly (readonly Point[])[], center: Point, fit = COUNTRY_FIT): number {
  let far = 0;
  for (const ring of rings)
    for (const p of ring) {
      const [x, y] = project(p, center, 1);
      far = Math.max(far, Math.hypot(x, y));
    }
  return Math.ceil((far / fit) * 1e4) / 1e4;
}

/** A value rounded to 4 decimals, the precision of the generated files (0.1 of a cell on 1024 cells). */
export const round4 = (v: number) => Math.round(v * 1e4) / 1e4 || 0;

/** A line rounded to 4 decimals without the points that rounding made equal to the one before. */
export function roundLine(line: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const [x, y] of line) {
    const p: Point = [round4(x), round4(y)];
    const last = out[out.length - 1];
    if (last?.[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

/**
 * Ways of OpenStreetMap joined into longer lines where exactly two ends meet at a node, in the order of their ids.
 * A way may turn around to join. A rail network becomes fewer and longer lines, and a coast whole stretches.
 */
export function joinWays(ways: readonly { id: number; nodes: readonly number[]; line: readonly Point[] }[]): Point[][] {
  const sorted = [...ways].filter((w) => w.nodes.length >= 2).sort((a, b) => a.id - b.id);
  const ends = new Map<number, number[]>();
  sorted.forEach((w, i) => {
    for (const n of [w.nodes[0]!, w.nodes[w.nodes.length - 1]!]) ends.set(n, [...(ends.get(n) ?? []), i]);
  });
  const used = new Uint8Array(sorted.length);
  const lines: Point[][] = [];
  // The other way whose end is node n, if exactly two ends meet there and it is not used.
  const next = (n: number) => {
    const at = ends.get(n) ?? [];
    if (at.length !== 2) return undefined;
    const i = at.find((k) => used[k] === 0);
    return i;
  };
  sorted.forEach((w, i) => {
    if (used[i]) return;
    used[i] = 1;
    // The line grows at its end (tail) and at its start (head, kept in reverse): no copy of the whole line per way.
    const tail = { nodes: [...w.nodes], line: [...w.line] };
    const head: { nodes: number[]; line: Point[] } = { nodes: [], line: [] };
    for (const forward of [true, false]) {
      const grow = forward ? tail : head;
      for (;;) {
        const end = forward ? tail.nodes[tail.nodes.length - 1]! : (head.nodes[head.nodes.length - 1] ?? w.nodes[0]!);
        const k = next(end);
        if (k === undefined) break;
        used[k] = 1;
        const o = sorted[k]!;
        // The nodes of the other way in the order away from the shared end.
        const away = o.nodes[0] === end;
        for (let j = 1; j < o.nodes.length; j++) {
          const at = away ? j : o.nodes.length - 1 - j;
          grow.nodes.push(o.nodes[at]!);
          grow.line.push(o.line[at]!);
        }
      }
    }
    lines.push([...head.line.reverse(), ...tail.line]);
  });
  return lines;
}
