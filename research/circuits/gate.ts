// CPU test of gates G1 and G2 (Jones and Adamatzky 2010, arXiv:1005.2303) with agents. No GPU.
// node research/circuits/gate.ts key=value ...   keys: gate rows seeds steps dep win passes cov absorb anchor n0 food decay ss order
const o = {
  gate: 'G1',
  rows: '01,10,11',
  seeds: 20,
  seed0: 1,
  steps: 5000,
  dep: 5,
  win: 7,
  passes: 1,
  cov: 9,
  absorb: 1,
  anchor: 0,
  n0: 50,
  r0: 5.6,
  food: 5100,
  decay: 1e-4,
  sdecay: -1,
  ss: 1,
  order: 'move',
  show: 0,
  gmin: 1,
  gmax: 10,
  kidh: 0,
  phi: 1e-3,
};
for (const a of process.argv.slice(2)) {
  const [k = '', v = ''] = a.split('=');
  if (!(k in o)) throw Error(k);
  Object.assign(o, { [k]: typeof o[k as keyof typeof o] === 'number' ? +v : v });
}
if (o.sdecay < 0) o.sdecay = o.decay;
interface Plan {
  W: number;
  H: number;
  rects: [number, number, number, number][];
  rooms: [number, number][];
  starts: [number, number][];
  foods: [number, number][];
  want: Record<string, string>;
}
const plans: Record<string, Plan> = {
  G1: {
    W: 79,
    H: 200,
    rects: [
      [13, 19, 27, 148],
      [53, 39, 67, 115],
      [13, 63, 67, 77],
    ],
    rooms: [
      [20, 18],
      [60, 38],
      [20, 148],
      [60, 115],
    ],
    starts: [
      [20, 19],
      [60, 39],
    ],
    foods: [
      [20, 148],
      [60, 115],
    ],
    want: { '00': '00', '01': '01', 10: '01', 11: '11' },
  },
  G2: {
    W: 138,
    H: 168,
    rects: [
      [13, 69, 119, 83],
      [42, 17, 56, 83],
      [88, 47, 102, 83],
      [51, 69, 65, 150],
    ],
    rooms: [
      [13, 76],
      [49, 17],
      [95, 48],
      [119, 76],
      [58, 151],
    ],
    starts: [
      [12, 79],
      [47, 17],
      [95, 48],
    ],
    foods: [
      [58, 152],
      [120, 76],
    ],
    want: { '001': '01', '010': '01', '011': '11', 100: '01', 101: '11', 110: '01', 111: '01' },
  },
};
const G = plans[o.gate]!;
const { W, H } = G,
  N = W * H;
const open = new Uint8Array(N);
const disc = (cx: number, cy: number, r: number, f: (i: number) => void) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) f(y * W + x);
};
for (const [a, b, c, d] of G.rects) for (let y = b; y <= d; y++) for (let x = a; x <= c; x++) open[y * W + x] = 1;
for (const [x, y] of G.rooms)
  disc(x, y, 10.4, (i) => {
    open[i] = 1;
  });
const foods = G.foods.map(([x, y]) => {
  const l: number[] = [];
  disc(x, y, 4.4, (i) => {
    l.push(i);
  });
  return l;
});
function rng(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = (o.win - 1) / 2,
  b1 = new Float64Array(N);
function sepMean(t: Float64Array, u: Float64Array) {
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let b = Math.max(0, x - r); b <= Math.min(W - 1, x + r); b++) s += t[row + b]!;
      b1[row + x] = s;
    }
  }
  const k = 1 / (o.win * o.win);
  for (let y = 0; y < H; y++) {
    const row = y * W,
      a0 = Math.max(0, y - r),
      a1 = Math.min(H - 1, y + r);
    for (let x = 0; x < W; x++) {
      const i = row + x;
      if (o.absorb && !open[i]) {
        u[i] = 0;
        continue;
      }
      let s = 0;
      for (let a = a0; a <= a1; a++) s += b1[a * W + x]!;
      u[i] = s * k;
    }
  }
}
interface Agent {
  x: number;
  y: number;
  h: number;
  m: number;
}
function run(row: string, seed: number) {
  const R = rng(seed * 7919 + parseInt(row, 2) * 104729);
  // Trail and scent apart, so that the app's extended model (two decays) can run too. The sensors read the sum.
  let T = new Float64Array(N),
    C = new Float64Array(N),
    u = new Float64Array(N);
  const occ = new Int32Array(N).fill(-1);
  let ag: Agent[] = [];
  G.starts.forEach(([sx, sy], k) => {
    if (row[k] !== '1') return;
    let n = 0,
      tries = 0;
    while (n < o.n0 && tries++ < 1e4) {
      const q = o.r0 * Math.sqrt(R()),
        a = R() * 6.283185307,
        x = sx + 0.5 + q * Math.cos(a),
        y = sy + 0.5 + q * Math.sin(a),
        i = (y | 0) * W + (x | 0);
      if (!open[i] || occ[i]! >= 0) continue;
      const g = { x, y, h: R() * 6.283185307, m: 0 };
      occ[i] = 1;
      ag.push(g);
      n++;
    }
  });
  const SA = Math.PI / 4,
    RA = Math.PI / 4,
    SO = 5;
  const rd = (x: number, y: number) => {
    const X = Math.floor(x),
      Y = Math.floor(y);
    if (X < 0 || Y < 0 || X >= W || Y >= H) return -1e30;
    const i = Y * W + X;
    return open[i] ? T[i]! + C[i]! : -1e30;
  };
  const sense = (a: Agent) => {
    const F = rd(a.x + SO * Math.cos(a.h), a.y + SO * Math.sin(a.h)),
      L = rd(a.x + SO * Math.cos(a.h - SA), a.y + SO * Math.sin(a.h - SA)),
      Q = rd(a.x + SO * Math.cos(a.h + SA), a.y + SO * Math.sin(a.h + SA));
    if (F > L && F > Q) return;
    if (F < L && F < Q) a.h += R() < 0.5 ? RA : -RA;
    else if (L < Q) a.h += RA;
    else if (Q < L) a.h -= RA;
  };
  const dep = new Float64Array(N);
  const shuffle = () => {
    for (let i = ag.length - 1; i > 0; i--) {
      const j = (R() * (i + 1)) | 0;
      const t = ag[i]!;
      ag[i] = ag[j]!;
      ag[j] = t;
    }
  };
  const count = (X: number, Y: number, w: number) => {
    let n = 0;
    for (let y = Math.max(0, Y - w); y <= Math.min(H - 1, Y + w); y++)
      for (let x = Math.max(0, X - w); x <= Math.min(W - 1, X + w); x++) if (occ[y * W + x]! >= 0) n++;
    return n;
  };
  const cr = (o.cov - 1) / 2,
    first: [number, number] = [-1, -1];
  const out = () => foods.map((l) => (l.some((i) => occ[i]! >= 0) ? 1 : 0)).join('');
  for (let k = 1; k <= o.steps; k++) {
    dep.fill(0);
    shuffle();
    if (o.order === 'sense') for (const a of ag) sense(a);
    for (const a of ag) {
      const x = a.x + o.ss * Math.cos(a.h),
        y = a.y + o.ss * Math.sin(a.h),
        i = Math.floor(y) * W + Math.floor(x),
        j = Math.floor(a.y) * W + Math.floor(a.x);
      if (x >= 0 && y >= 0 && x < W && y < H && open[i] && (i === j || occ[i]! < 0)) {
        occ[j] = -1;
        occ[i] = 1;
        a.x = x;
        a.y = y;
        a.m = 1;
        dep[i]! += o.dep;
      } else {
        a.h = R() * 6.283185307;
        a.m = 0;
      }
    }
    if (o.order === 'move') {
      for (let i = 0; i < N; i++) if (dep[i]) T[i]! += dep[i]!;
      dep.fill(0);
      for (const a of ag) sense(a);
    }
    if (k % 3 === 0) {
      const kids: Agent[] = [],
        keep: Agent[] = [];
      for (const a of ag) {
        const X = Math.floor(a.x),
          Y = Math.floor(a.y);
        if (count(X, Y, 2) > 20) {
          occ[Y * W + X] = -1;
          continue;
        }
        keep.push(a);
        if (!a.m) continue;
        const n = count(X, Y, 4);
        if (n < o.gmin || n > o.gmax) continue;
        const fr: [number, number][] = [];
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const i = (Y + dy) * W + X + dx;
            if (X + dx >= 0 && X + dx < W && Y + dy >= 0 && Y + dy < H && open[i] && occ[i]! < 0)
              fr.push([X + dx, Y + dy]);
          }
        if (!fr.length) continue;
        const [cx, cy] = fr[(R() * fr.length) | 0]!;
        occ[cy * W + cx] = 1;
        kids.push({ x: cx + R(), y: cy + R(), h: o.kidh ? a.h : R() * 6.283185307, m: 0 });
      }
      ag = keep.concat(kids);
    }
    for (let i = 0; i < N; i++) if (dep[i]) T[i]! += dep[i]!;
    for (const l of foods)
      for (const i of l) {
        const X = i % W,
          Y = (i / W) | 0;
        let c = 0;
        for (let y = Y - cr; y <= Y + cr && !c; y++)
          for (let x = X - cr; x <= X + cr; x++)
            if (occ[y * W + x]! >= 0) {
              c = 1;
              break;
            }
        C[i]! += o.food * (c ? o.phi : 1);
      }
    if (o.anchor)
      G.starts.forEach(([x, y], q) => {
        if (row[q] === '1') C[y * W + x]! += o.anchor;
      });
    for (let p = 0; p < o.passes; p++) {
      sepMean(T, u);
      [T, u] = [u, T];
      sepMean(C, u);
      [C, u] = [u, C];
    }
    for (let i = 0; i < N; i++) {
      T[i]! *= 1 - o.decay;
      C[i]! *= 1 - o.sdecay;
    }
    if (k % 50 === 0) {
      const s = out();
      for (const q of [0, 1] as const) if (s[q] === '1' && first[q] < 0) first[q] = k;
    }
    if (!ag.length) break;
  }
  if (o.show) {
    for (let y = 0; y < H; y += 2) {
      let s = '';
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        s += !open[i] ? ' ' : occ[i]! >= 0 || (y + 1 < H && occ[i + W]! >= 0) ? '#' : '.';
      }
      console.log(s);
    }
  }
  return { out: out(), n: ag.length, first };
}
const t0 = Date.now(),
  res: string[] = [];
for (const row of o.rows.split(',')) {
  const all: Record<string, number> = {};
  let ok = 0;
  const pops: number[] = [],
    f: string[] = [];
  for (let s = 0; s < o.seeds; s++) {
    const q = run(row, o.seed0 + s);
    all[q.out] = (all[q.out] ?? 0) + 1;
    if (q.out === G.want[row]) ok++;
    pops.push(q.n);
    f.push(q.first.join('/'));
  }
  pops.sort((a, b) => a - b);
  res.push(
    `${row}->${G.want[row]} ${ok}/${o.seeds} ${JSON.stringify(all)} agents ${pops[pops.length >> 1]} first ${f.slice(0, 3).join(' ')}`,
  );
}
console.log(process.argv.slice(2).join(' ') + ' | ' + res.join(' | ') + ` | ${((Date.now() - t0) / 1000).toFixed(0)}s`);

export {}; // makes this file a module
