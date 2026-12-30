// The graph of thick tubes: which foods one net joins, how long it is, and how much plasm lies outside it. It works for tubes of
// 4 cells (one agent per cell) and of 40 cells (agents share cells), on the full grid. net.test.ts checks it on drawn pictures.
//
// 1. The mask is the tube body of the engine (0.05 and more). It never is a fixed level of the trail.
// 2. The main piece is the connected piece that touches the most foods. A food is joined when the main piece touches its disc.
// 3. Holes smaller than one food are closed, and the discs of the joined foods are added. So a food in a thick tube is a part of it.
// 4. The mask is thinned to lines. A food without a line in its disc is tied to the nearest line by a straight link, which counts.
// 5. Lines that end at no food are cut away, again and again. What is left is the net.

export interface Disc {
  x: number;
  y: number;
  r: number;
}
/** A food in cells: its centre, and its discs (Tokyo has seven). */
export interface Food {
  name: string;
  x: number;
  y: number;
  discs: Disc[];
}

export interface Net {
  foods: number;
  joined: number;
  missing: string[];
  /** Total length of the net over the shortest tree without extra junctions (MST), and with them (up to 4 foods). */
  tl: number;
  steiner: number;
  /** Mean way between two foods over that in the MST. */
  md: number;
  /** Share of the links whose loss leaves all joined foods joined. */
  ft: number;
  links: number;
  /**
   * Closed loops of the net, and what it is: a tree, one ring through all foods, or a mix. A mask that covers more than half
   * of the ground is a sheet: its lines mean nothing, and its short length is no pass.
   */
  loops: number;
  shape: 'tree' | 'ring' | 'mix' | 'sheet' | 'none';
  /** Share of the ground around the first food, up to walls and rim, that holds a tube. */
  cover: number;
  /** Length in cells, and the median width of its tubes outside the foods. */
  length: number;
  width: number;
  /** Length of the lines that were cut away, over the length of the net: short branches and dead ends. */
  twigs: number;
  /** Tube cells of the whole grid; the share of them in other pieces; the number of such pieces larger than a food. */
  tube: number;
  loose: number;
  pieces: number;
  /** Share of the tube cells, and of the trail of the whole grid, that lies outside the net. */
  outTube: number;
  outTrail: number;
}

export interface Drawn {
  /** 1 for a cell of the net, 2 for another tube cell. */
  parts: Uint8Array;
  /** 1 for a line of the net, 2 for a line that was cut away. */
  lines: Uint8Array;
}

const SIDES = [1, 0, 0, 1, -1, 0, 0, -1] as const;
const CORNERS = [1, 1, -1, 1, 1, -1, -1, -1] as const;

/** Connected pieces of the cells with `mask` = `on`: over 8 neighbours, or 4 with `four`. Numbers from 1. */
export function pieces(mask: Uint8Array, w: number, h: number, on = 1, four = false) {
  const id = new Int32Array(w * h);
  const sizes = [0];
  const queue = new Int32Array(w * h);
  for (let s = 0; s < mask.length; s++) {
    if (mask[s] !== on || id[s]) continue;
    const k = sizes.length;
    let [head, tail] = [0, 0];
    queue[tail++] = s;
    id[s] = k;
    while (head < tail) {
      const c = queue[head++]!;
      const x = c % w;
      const y = (c - x) / w;
      for (const set of four ? [SIDES] : [SIDES, CORNERS])
        for (let i = 0; i < 8; i += 2) {
          const [u, v] = [x + set[i]!, y + set[i + 1]!];
          if (u < 0 || v < 0 || u >= w || v >= h) continue;
          const o = v * w + u;
          if (mask[o] !== on || id[o]) continue;
          id[o] = k;
          queue[tail++] = o;
        }
    }
    sizes.push(tail);
  }
  return { id, sizes };
}

/** Zhang and Suen's thinning with a table and a list of the cells that are left, so that thick tubes stay fast. In place. */
const TABLE = (() => {
  const t = new Uint8Array(256);
  for (let code = 0; code < 256; code++) {
    const p = Array.from({ length: 8 }, (_, i) => (code >> i) & 1);
    const b = p.reduce((s, v) => s + v, 0);
    let a = 0;
    for (let i = 0; i < 8; i++) if (!p[i] && p[(i + 1) % 8]) a++;
    if (b < 2 || b > 6 || a !== 1) continue;
    const [n, e, s, o] = [p[0]!, p[2]!, p[4]!, p[6]!];
    if (n * e * s === 0 && e * s * o === 0) t[code]! |= 1;
    if (n * e * o === 0 && n * s * o === 0) t[code]! |= 2;
  }
  return t;
})();
export function thin(mask: Uint8Array, w: number, h: number) {
  let left: number[] = [];
  for (let c = 0; c < mask.length; c++) if (mask[c]) left.push(c);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x]!);
  /** The 8 neighbours as bits, from the one above on, clockwise. */
  const around = (c: number) => {
    const x = c % w;
    const y = (c - x) / w;
    return (
      at(x, y - 1) |
      (at(x + 1, y - 1) << 1) |
      (at(x + 1, y) << 2) |
      (at(x + 1, y + 1) << 3) |
      (at(x, y + 1) << 4) |
      (at(x - 1, y + 1) << 5) |
      (at(x - 1, y) << 6) |
      (at(x - 1, y - 1) << 7)
    );
  };
  for (let changed = true; changed;) {
    changed = false;
    for (const phase of [1, 2]) {
      const gone: number[] = [];
      for (const c of left) {
        const code = around(c);
        if (!(TABLE[code]! & phase)) continue;
        // A round sheet shrinks to a square of four cells, and the rule would take all four at once. One stays.
        const square = code === 28 && around(c + 1) === 112 && around(c + w) === 7 && around(c + w + 1) === 193;
        if (!square) gone.push(c);
      }
      for (const c of gone) mask[c] = 0;
      if (gone.length > 0) {
        changed = true;
        left = left.filter((c) => mask[c]);
      }
    }
  }
}

/** The distance of every cell of `mask` to the nearest cell outside it, exact (Felzenszwalb and Huttenlocher 2012). */
export function depth(mask: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e12;
  const line = (f: Float64Array, n: number) => {
    const [v, z, d] = [new Int32Array(n), new Float64Array(n + 1), new Float64Array(n)];
    let k = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s: number;
      for (;;) {
        s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
        if (s > z[k]! || k === 0) break;
        k--;
      }
      if (s > z[k]!) k++;
      v[k] = q;
      z[k] = k === 0 ? -INF : s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1]! < q) k++;
      d[q] = (q - v[k]!) ** 2 + f[v[k]!]!;
    }
    return d;
  };
  // A frame of one cell around the grid counts as outside.
  const [W, H] = [w + 2, h + 2];
  const g = new Float64Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) g[(y + 1) * W + x + 1] = INF;
  for (let x = 0; x < W; x++) {
    const col = new Float64Array(H);
    for (let y = 0; y < H; y++) col[y] = g[y * W + x]!;
    const d = line(col, H);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y]!;
  }
  for (let y = 0; y < H; y++) g.set(line(g.slice(y * W, (y + 1) * W), W), y * W);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(g[(y + 1) * W + x + 1]!);
  return out;
}

type Point = [number, number];

/** Length of a chain of points after Douglas and Peucker with `slack` cells, so that the steps of the cells do not count. */
function chainLength(pts: Point[], slack: number): number {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: Point[] = [[0, pts.length - 1]];
  for (let s = stack.pop(); s; s = stack.pop()) {
    const [a, b] = s;
    const [[ax, ay], [bx, by]] = [pts[a]!, pts[b]!];
    const len = Math.hypot(bx - ax, by - ay);
    let [far, at] = [slack, -1];
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i]!;
      const d =
        len > 1e-9 ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len : Math.hypot(px - ax, py - ay);
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    stack.push([a, at], [at, b]);
  }
  let [total, last] = [0, pts[0]!];
  for (const [i, p] of pts.entries()) {
    if (!keep[i]) continue;
    total += Math.hypot(p[0] - last[0], p[1] - last[1]);
    last = p;
  }
  return total;
}

interface Link {
  a: number;
  b: number;
  length: number;
  cells: number[];
}

/** The links of the thinned mask. Vertices: the foods first, then junctions and ends. */
function graph(skel: Uint8Array, body: Uint8Array, w: number, h: number, foods: (Food | undefined)[], slack: number) {
  const n = w * h;
  const owner = new Int32Array(n).fill(-1);
  const pos: { x: number; y: number }[] = foods.map((f) => ({ x: f?.x ?? 0, y: f?.y ?? 0 }));
  const centre = (c: number): Point => [(c % w) + 0.5, Math.floor(c / w) + 0.5];
  const inDisc = (f: Food, visit: (c: number) => void) => {
    for (const { x, y, r } of f.discs)
      for (let v = Math.max(0, Math.floor(y - r)); v <= Math.min(h - 1, y + r); v++)
        for (let u = Math.max(0, Math.floor(x - r)); u <= Math.min(w - 1, x + r); u++)
          if (Math.hypot(u + 0.5 - x, v + 0.5 - y) <= r) visit(v * w + u);
  };
  const has = foods.map(() => false);
  foods.forEach((f, i) => {
    if (!f) return;
    inDisc(f, (c) => {
      const o = owner[c]!;
      if (!skel[c]) return;
      const [x, y] = centre(c);
      // Two discs that overlap: the nearer centre has the cell.
      if (o >= 0 && Math.hypot(x - pos[o]!.x, y - pos[o]!.y) <= Math.hypot(x - f.x, y - f.y)) return;
      owner[c] = i;
    });
  });
  for (const o of owner) if (o >= 0) has[o] = true;
  // Neighbours on the lines: the 4 sides, and a corner only when no side joins the two cells.
  const near = (c: number): number[] => {
    const x = c % w;
    const y = (c - x) / w;
    const on = (u: number, v: number) => u >= 0 && v >= 0 && u < w && v < h && skel[v * w + u] === 1;
    const out: number[] = [];
    for (let i = 0; i < 8; i += 2)
      if (on(x + SIDES[i]!, y + SIDES[i + 1]!)) out.push((y + SIDES[i + 1]!) * w + x + SIDES[i]!);
    for (let i = 0; i < 8; i += 2) {
      const [dx, dy] = [CORNERS[i]!, CORNERS[i + 1]!];
      if (on(x + dx, y + dy) && !on(x + dx, y) && !on(x, y + dy)) out.push((y + dy) * w + x + dx);
    }
    return out;
  };
  const line: number[] = [];
  for (let c = 0; c < n; c++) if (skel[c]) line.push(c);
  // A food without a line in its disc: the nearest line cell on a way inside the mask becomes a vertex.
  const ties: { food: number; cell: number }[] = [];
  foods.forEach((f, i) => {
    if (!f || has[i]) return;
    const seen = new Set<number>();
    let ring: number[] = [];
    inDisc(f, (c) => {
      if (body[c]) ring.push(c);
      seen.add(c);
    });
    while (ring.length > 0) {
      const hit = ring.filter((c) => skel[c]);
      if (hit.length > 0) {
        const far = (c: number) => Math.hypot(centre(c)[0] - f.x, centre(c)[1] - f.y);
        ties.push({ food: i, cell: hit.reduce((a, b) => (far(b) < far(a) ? b : a)) });
        break;
      }
      const next: number[] = [];
      for (const c of ring)
        for (const o of [c - 1, c + 1, c - w, c + w]) {
          if (o < 0 || o >= n || !body[o] || seen.has(o)) continue;
          seen.add(o);
          next.push(o);
        }
      ring = next;
    }
  });
  const sums = new Map<number, [number, number, number]>();
  const put = (c: number, id: number) => {
    owner[c] = id;
    const s = sums.get(id) ?? [0, 0, 0];
    const [x, y] = centre(c);
    sums.set(id, [s[0] + x, s[1] + y, s[2] + 1]);
  };
  let vertices = foods.length;
  for (const c of line) {
    if (owner[c] !== -1 || near(c).length < 3) continue;
    const id = vertices++;
    const stack = [c];
    put(c, id);
    for (let u = stack.pop(); u !== undefined; u = stack.pop())
      for (const v of near(u))
        if (owner[v] === -1 && near(v).length >= 3) {
          put(v, id);
          stack.push(v);
        }
  }
  for (const c of line) if (owner[c] === -1 && near(c).length <= 1) put(c, vertices++);
  for (const { cell } of ties) if (owner[cell] === -1) put(cell, vertices++);
  for (const [id, [x, y, k]] of sums) pos[id] = { x: x / k, y: y / k };
  const at = (v: number): Point => [pos[v]!.x, pos[v]!.y];

  const links: Link[] = [];
  for (const { food, cell } of ties) {
    const b = owner[cell]!;
    links.push({ a: food, b, length: chainLength([at(food), centre(cell), at(b)], slack), cells: [] });
  }
  const direct = new Map<string, Link>();
  const seen = new Uint8Array(n);
  for (const c of line) {
    const a = owner[c]!;
    if (a === -1) continue;
    for (const first of near(c)) {
      const b = owner[first]!;
      if (b !== -1) {
        // Two vertices side by side: one link, the shortest.
        if (b === a) continue;
        const key = `${String(Math.min(a, b))},${String(Math.max(a, b))}`;
        const length = chainLength([at(a), centre(c), centre(first), at(b)], slack);
        if (length < (direct.get(key)?.length ?? Infinity)) direct.set(key, { a, b, length, cells: [] });
        continue;
      }
      if (seen[first]) continue;
      const cells = [first];
      seen[first] = 1;
      let [prev, cur, end] = [c, first, -1];
      for (;;) {
        const next = near(cur).filter((v) => v !== prev);
        const to = next.find((v) => owner[v] !== -1 && (v !== c || cells.length > 2)) ?? next.find((v) => !seen[v]);
        if (to === undefined) break;
        prev = cur;
        cur = to;
        if (owner[cur] !== -1) {
          end = owner[cur]!;
          break;
        }
        seen[cur] = 1;
        cells.push(cur);
      }
      if (end === -1) continue;
      // A chain that comes back to its own junction after a few cells is the edge of the junction and no loop.
      if (end === a && cells.length < 6) continue;
      const length = chainLength([at(a), centre(c), ...cells.map(centre), centre(cur), at(end)], slack);
      links.push({ a, b: end, length, cells });
    }
  }
  links.push(...direct.values());
  return { vertices, links, owner, pos };
}

/** Links per vertex. A link from a vertex to itself counts twice. */
function degrees(vertices: number, links: Link[]) {
  const d = new Int32Array(vertices);
  for (const l of links) {
    d[l.a]!++;
    d[l.b]!++;
  }
  return d;
}

/** Shortest ways from `s` over the links. */
function ways(adj: [number, number][][], s: number): Float64Array {
  const dist = new Float64Array(adj.length).fill(Infinity);
  dist[s] = 0;
  let queue = [s];
  // Bellman and Ford with a queue: the graphs are small and sparse.
  while (queue.length > 0) {
    const next = new Set<number>();
    for (const u of queue)
      for (const [v, l] of adj[u]!)
        if (dist[u]! + l < dist[v]! - 1e-9) {
          dist[v] = dist[u]! + l;
          next.add(v);
        }
    queue = [...next];
  }
  return dist;
}
const neighbours = (vertices: number, links: { a: number; b: number; length: number }[]) => {
  const adj: [number, number][][] = Array.from({ length: vertices }, () => []);
  for (const l of links) {
    adj[l.a]!.push([l.b, l.length]);
    adj[l.b]!.push([l.a, l.length]);
  }
  return adj;
};

/** The links without which the graph falls apart, each with the foods on its far side (Tarjan 1974, without recursion). */
function bridges(vertices: number, links: Link[], root: number, isFood: (v: number) => boolean) {
  const adj: [number, number][][] = Array.from({ length: vertices }, () => []);
  links.forEach((l, i) => {
    adj[l.a]!.push([l.b, i]);
    if (l.a !== l.b) adj[l.b]!.push([l.a, i]);
  });
  const [num, low, foods] = [new Int32Array(vertices), new Int32Array(vertices), new Int32Array(vertices)];
  const out = new Map<number, number>();
  let time = 1;
  num[root] = low[root] = time++;
  foods[root] = Number(isFood(root));
  const stack = [{ v: root, by: -1, next: 0 }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1]!;
    const step = adj[top.v]![top.next++];
    if (step) {
      const [u, i] = step;
      if (i === top.by) continue;
      if (num[u]) {
        low[top.v] = Math.min(low[top.v]!, num[u]);
        continue;
      }
      num[u] = low[u] = time++;
      foods[u] = Number(isFood(u));
      stack.push({ v: u, by: i, next: 0 });
      continue;
    }
    stack.pop();
    const up = stack[stack.length - 1];
    if (!up) break;
    low[up.v] = Math.min(low[up.v]!, low[top.v]!);
    foods[up.v]! += foods[top.v]!;
    if (low[top.v]! > num[up.v]!) out.set(top.by, foods[top.v]!);
  }
  return { bridges: out, reached: num };
}

/** The shortest tree over the points, by the distances `d`: its links and its length. */
export function tree(n: number, d: (i: number, j: number) => number) {
  const best = Array.from({ length: n }, (_, i) => ({ from: 0, length: i === 0 ? 0 : Infinity, done: false }));
  const links: { a: number; b: number; length: number }[] = [];
  let length = 0;
  for (let k = 0; k < n; k++) {
    let u = -1;
    best.forEach((b, i) => {
      if (!b.done && (u < 0 || b.length < best[u]!.length)) u = i;
    });
    const top = best[u]!;
    top.done = true;
    length += top.length;
    if (k > 0) links.push({ a: top.from, b: u, length: top.length });
    best.forEach((b, i) => {
      if (!b.done && d(u, i) < b.length) [b.from, b.length] = [u, d(u, i)];
    });
  }
  return { links, length };
}

/** The shortest tree with extra junctions (Steiner) for 2 to 4 points on open ground; NaN for more. */
export function steinerLength(p: { x: number; y: number }[]): number {
  const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const plain = tree(p.length, (i, j) => d(p[i]!, p[j]!)).length;
  if (p.length <= 2) return plain;
  // The point with the least sum of distances to three others (Weiszfeld).
  const middle = (list: { x: number; y: number }[]) => {
    let m = { x: list.reduce((s, q) => s + q.x, 0) / list.length, y: list.reduce((s, q) => s + q.y, 0) / list.length };
    for (let i = 0; i < 300; i++) {
      const k = list.map((q) => 1 / Math.max(1e-9, d(m, q)));
      const sum = k.reduce((a, b) => a + b, 0);
      m = {
        x: list.reduce((s, q, j) => s + q.x * k[j]!, 0) / sum,
        y: list.reduce((s, q, j) => s + q.y * k[j]!, 0) / sum,
      };
    }
    return m;
  };
  const three = (a: number, b: number, c: number) => {
    const list = [p[a]!, p[b]!, p[c]!];
    const m = middle(list);
    return list.reduce((s, q) => s + d(m, q), 0);
  };
  if (p.length === 3) return Math.min(plain, three(0, 1, 2));
  if (p.length > 4) return NaN;
  const all = [0, 1, 2, 3];
  let best = plain;
  // Three foods at one junction, and the fourth at the nearest of them.
  for (const out of all) {
    const rest = all.filter((i) => i !== out);
    best = Math.min(best, three(rest[0]!, rest[1]!, rest[2]!) + Math.min(...rest.map((i) => d(p[i]!, p[out]!))));
  }
  for (const [a, b, c, e] of [
    [0, 1, 2, 3],
    [0, 2, 1, 3],
    [0, 3, 1, 2],
  ] as const) {
    let s = { x: (p[a]!.x + p[b]!.x) / 2, y: (p[a]!.y + p[b]!.y) / 2 };
    let t = { x: (p[c]!.x + p[e]!.x) / 2, y: (p[c]!.y + p[e]!.y) / 2 };
    for (let i = 0; i < 60; i++) {
      s = middle([p[a]!, p[b]!, t]);
      t = middle([p[c]!, p[e]!, s]);
    }
    best = Math.min(best, d(p[a]!, s) + d(p[b]!, s) + d(s, t) + d(p[c]!, t) + d(p[e]!, t));
  }
  return best;
}

/** The open ground that hangs together with a cell: the land of a map, the corridors of a maze. */
export function groundCells(open: Uint8Array, w: number, h: number, from: number): Uint8Array {
  const { id } = pieces(open, w, h, 1, true);
  return Uint8Array.from(id, (k) => Number(k > 0 && k === id[from]));
}

const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;

export interface NetInput {
  w: number;
  h: number;
  /** 1 for a cell with a tube. */
  mask: Uint8Array;
  /** 1 for a cell where plasm can be. */
  open: Uint8Array;
  foods: Food[];
  trail?: Float32Array;
  /** The way between two foods in place of the straight line: over open ground in a maze. */
  way?: ((i: number, j: number) => number) | undefined;
}

export function measureNet({ w, h, mask, open, foods, trail, way }: NetInput): Net & Drawn {
  const n = w * h;
  const tubeMask = mask.map((v, c) => (v && open[c] ? 1 : 0));
  const { id, sizes } = pieces(tubeMask, w, h);
  const discCells = foods.map((f) => {
    const out = new Set<number>();
    for (const { x, y, r } of f.discs)
      for (let v = Math.max(0, Math.floor(y - r)); v <= Math.min(h - 1, y + r); v++)
        for (let u = Math.max(0, Math.floor(x - r)); u <= Math.min(w - 1, x + r); u++)
          if (Math.hypot(u + 0.5 - x, v + 0.5 - y) <= r && open[v * w + u]) out.add(v * w + u);
    return [...out];
  });
  const food = Math.max(12, median(foods.flatMap((f) => f.discs.map((d) => Math.PI * d.r ** 2))));
  const touches = new Map<number, number>();
  const own = discCells.map((cells) => new Set(cells.map((c) => id[c]!).filter((p) => p > 0)));
  for (const set of own) for (const p of set) touches.set(p, (touches.get(p) ?? 0) + 1);
  let main = 0;
  for (let p = 1; p < sizes.length; p++) {
    const [a, b] = [touches.get(p) ?? 0, touches.get(main) ?? 0];
    if (main === 0 || a > b || (a === b && sizes[p]! > sizes[main]!)) main = p;
  }
  const tube = sizes.reduce((a, b) => a + b, 0);
  const land = groundCells(open, w, h, discCells.flat()[0] ?? 0);
  let covered = 0;
  for (let c = 0; c < n; c++) covered += tubeMask[c]! & land[c]!;
  const cover =
    covered /
    Math.max(
      1,
      land.reduce((a, b) => a + b, 0),
    );
  const isJoined = own.map((set) => main > 0 && set.has(main));
  const base = {
    foods: foods.length,
    joined: isJoined.filter(Boolean).length,
    missing: foods.filter((_, i) => !isJoined[i]).map((f) => f.name),
    cover,
    tube,
    loose: tube > 0 ? 1 - (sizes[main] ?? 0) / tube : 0,
    pieces: sizes.filter((s, p) => p > 0 && p !== main && s >= food).length,
  };
  const none: Net & Drawn = {
    ...base,
    ...{ tl: NaN, steiner: NaN, md: NaN, ft: NaN, links: 0, loops: 0, shape: 'none', length: 0, width: 0 },
    ...{ twigs: NaN, outTube: 1, outTrail: 1, parts: tubeMask.map((v) => v * 2), lines: new Uint8Array(n) },
  };
  if (base.joined < 2) return none;

  const body = new Uint8Array(n);
  for (let c = 0; c < n; c++) body[c] = Number(id[c] === main);
  discCells.forEach((cells, i) => {
    if (isJoined[i]) for (const c of cells) body[c] = 1;
  });
  // Close the holes smaller than a food. A hole with a wall in it, or at the edge of the grid, stays.
  const holes = pieces(body, w, h, 0, true);
  const stays = new Uint8Array(holes.sizes.length);
  for (let c = 0; c < n; c++) {
    const x = c % w;
    if (holes.id[c] && (!open[c] || x === 0 || x === w - 1 || c < w || c >= n - w)) stays[holes.id[c]!] = 1;
  }
  for (let c = 0; c < n; c++) {
    const k = holes.id[c]!;
    if (k && !stays[k] && holes.sizes[k]! < food) body[c] = 1;
  }

  const deep = depth(body, w, h);
  const skel = body.slice();
  thin(skel, w, h);
  const wide = 2 * median([...deep].filter((_, c) => skel[c]));
  const g = graph(
    skel,
    body,
    w,
    h,
    foods.map((f, i) => (isJoined[i] ? f : undefined)),
    Math.max(1.5, wide / 6),
  );
  const isFood = (v: number) => v < foods.length && isJoined[v]!;
  // Thick tubes that meet at a small food join before they reach its disc. So a junction whose blob touches the disc is the
  // food: the short link between them goes, and only its length counts (`extra`).
  const blob = new Float32Array(g.vertices);
  for (let c = 0; c < n; c++) if (g.owner[c]! >= 0) blob[g.owner[c]!] = Math.max(blob[g.owner[c]!]!, deep[c]!);
  const same = Int32Array.from({ length: g.vertices }, (_, v) => v);
  const near = (l: Link) => {
    const [f, v] = isFood(l.a) ? [l.a, l.b] : [l.b, l.a];
    if (!isFood(f) || isFood(v)) return undefined;
    const d = Math.hypot(g.pos[f]!.x - g.pos[v]!.x, g.pos[f]!.y - g.pos[v]!.y);
    const r = Math.max(...foods[f]!.discs.map((q) => q.r));
    return d <= blob[v]! + r && l.length <= 2 * (blob[v]! + r) ? { l, f, v, d } : undefined;
  };
  const degree = degrees(g.vertices, g.links);
  const extra = new Map<number, number>();
  const joints = new Map<number, number>();
  const dropped = new Set<Link>();
  for (const { l, f, v } of g.links.flatMap((l) => near(l) ?? []).sort((a, b) => a.d - b.d)) {
    // An end of a line is no junction.
    if (same[v] !== v || degree[v]! < 2) continue;
    same[v] = f;
    dropped.add(l);
    extra.set(f, (extra.get(f) ?? 0) + l.length);
    joints.set(f, (joints.get(f) ?? 0) + 1);
  }
  let links = g.links.filter((l) => !dropped.has(l)).map((l) => ({ ...l, a: same[l.a]!, b: same[l.b]! }));
  const ties = [...extra.values()].reduce((a, b) => a + b, 0);
  const whole = links.reduce((s, l) => s + l.length, 0) + ties;
  for (;;) {
    const deg = degrees(g.vertices, links);
    const keep = links.filter((l) => (deg[l.a]! > 1 || isFood(l.a)) && (deg[l.b]! > 1 || isFood(l.b)));
    if (keep.length === links.length) break;
    links = keep;
  }
  const set = foods.map((_, i) => i).filter((i) => isJoined[i]);
  // Only what hangs together with the first food. All joined foods must be there: they lie in one piece.
  const first = bridges(g.vertices, links, set[0]!, isFood);
  links = links.filter((l) => first.reached[l.a]);
  if (!set.every((i) => first.reached[i])) throw new Error('the graph lost a food that the mask joins');
  // Join two links at a vertex that is no food and no junction.
  for (;;) {
    const deg = degrees(g.vertices, links);
    const at = new Map<number, Link>();
    let pair: [Link, Link, number] | undefined;
    for (const l of links) {
      for (const v of [l.a, l.b]) {
        if (deg[v] !== 2 || isFood(v) || l.a === l.b) continue;
        const other = at.get(v);
        if (other && other !== l) pair = [other, l, v];
        at.set(v, l);
      }
      if (pair) break;
    }
    if (!pair) break;
    const [p, q, v] = pair;
    const joined = {
      a: p.a === v ? p.b : p.a,
      b: q.a === v ? q.b : q.a,
      length: p.length + q.length,
      cells: [...p.cells, ...q.cells],
    };
    links = links.filter((l) => l !== p && l !== q);
    links.push(joined);
  }
  const real = links.filter((l) => l.a !== l.b);
  const cut = bridges(g.vertices, real, set[0]!, isFood).bridges;
  const critical = [...cut.values()].filter((far) => far > 0 && far < set.length).length;
  const length = links.reduce((s, l) => s + l.length, 0) + ties;
  const used = new Set(links.flatMap((l) => [l.a, l.b]));
  const loops = links.length - used.size + 1;
  const onLoop = set.filter((i) => real.some((l, k) => (l.a === i || l.b === i) && !cut.has(k))).length;
  const shape = cover > 0.5 ? 'sheet' : loops === 0 ? 'tree' : loops === 1 && onLoop === set.length ? 'ring' : 'mix';

  const straight = (i: number, j: number) => Math.hypot(foods[i]!.x - foods[j]!.x, foods[i]!.y - foods[j]!.y);
  const between = way ?? straight;
  const short = tree(set.length, (i, j) => between(set[i]!, set[j]!));
  const mean = (adj: [number, number][][], list: number[]) => {
    let sum = 0;
    for (const i of list) {
      const d = ways(adj, i);
      for (const j of list) sum += d[j]!;
    }
    return sum;
  };
  // The length of the short links that went (`extra`) lies on every way from or to that food.
  const added =
    set.reduce((s, i) => s + (extra.get(i) ?? 0) / Math.max(1, joints.get(i) ?? 0), 0) * 2 * (set.length - 1);
  const md =
    (mean(neighbours(g.vertices, links), set) + added) / mean(neighbours(set.length, short.links), [...set.keys()]);

  // Every cell of the body belongs to the line that is nearest inside the body: to the net, or to what was cut away.
  const lines = new Uint8Array(n);
  for (let c = 0; c < n; c++) if (skel[c]) lines[c] = g.owner[c]! >= 0 && used.has(same[g.owner[c]!]!) ? 1 : 2;
  for (const l of [...links, ...dropped]) for (const c of l.cells) lines[c] = 1;
  const parts = lines.slice();
  let ring: number[] = [];
  for (let c = 0; c < n; c++) if (parts[c]) ring.push(c);
  while (ring.length > 0) {
    const next: number[] = [];
    for (const c of ring)
      for (const o of [c - 1, c + 1, c - w, c + w])
        if (o >= 0 && o < n && body[o] && !parts[o]) {
          parts[o] = parts[c]!;
          next.push(o);
        }
    ring = next;
  }
  discCells.forEach((cells, i) => {
    if (isJoined[i]) for (const c of cells) parts[c] = 1;
  });
  let [inTube, inTrail, allTrail] = [0, 0, 0];
  for (let c = 0; c < n; c++) {
    if (tubeMask[c] && parts[c] === 1) inTube++;
    if (tubeMask[c] && parts[c] !== 1) parts[c] = 2;
    if (!trail || !open[c]) continue;
    allTrail += trail[c]!;
    if (parts[c] === 1) inTrail += trail[c]!;
  }
  const widths = links.flatMap((l) => l.cells.map((c) => 2 * deep[c]!));
  return {
    ...base,
    tl: length / short.length,
    steiner: way ? NaN : length / steinerLength(set.map((i) => foods[i]!)),
    md,
    ft: real.length > 0 ? 1 - critical / real.length : 0,
    links: real.length,
    loops,
    shape,
    length,
    width: median(widths),
    twigs: (whole - length) / length,
    outTube: 1 - inTube / tube,
    outTrail: trail ? 1 - inTrail / allTrail : NaN,
    parts,
    lines,
  };
}
