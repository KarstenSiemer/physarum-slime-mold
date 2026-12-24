// The trivial rule: shortest ways inside the channels; the nearest pair of start and free food joins first. node research/circuits/near.ts
interface Plan {
  W: number;
  H: number;
  /** Rectangles, rooms, starts and foods. */
  r: [number, number, number, number][];
  o: [number, number][];
  s: [number, number][];
  f: [number, number][];
}
const g: Record<string, Plan> = {
  G1: {
    W: 79,
    H: 200,
    r: [
      [13, 19, 27, 148],
      [53, 39, 67, 115],
      [13, 63, 67, 77],
    ],
    o: [
      [20, 18],
      [60, 38],
      [20, 148],
      [60, 115],
    ],
    s: [
      [20, 19],
      [60, 39],
    ],
    f: [
      [20, 148],
      [60, 115],
    ],
  },
  G2: {
    W: 138,
    H: 168,
    r: [
      [13, 69, 119, 83],
      [42, 17, 56, 83],
      [88, 47, 102, 83],
      [51, 69, 65, 150],
    ],
    o: [
      [13, 76],
      [49, 17],
      [95, 48],
      [119, 76],
      [58, 151],
    ],
    s: [
      [12, 79],
      [47, 17],
      [95, 48],
    ],
    f: [
      [58, 152],
      [120, 76],
    ],
  },
};
for (const [k, { W, H, r, o, s, f }] of Object.entries(g)) {
  const op = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < W &&
    y < H &&
    (r.some(([a, b, c, d]) => x >= a && x <= c && y >= b && y <= d) ||
      o.some(([a, b]) => (x - a) ** 2 + (y - b) ** 2 <= 10.4 ** 2));
  // Dijkstra with moves up to 7 cells (nearly euclidean), line check
  const mv: [number, number, number][] = [];
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  for (let a = -7; a <= 7; a++)
    for (let b = -7; b <= 7; b++)
      if ((a || b) && gcd(Math.abs(a), Math.abs(b)) === 1) mv.push([a, b, Math.hypot(a, b)]);
  const D = s.map(([sx, sy]) => {
    const d = new Float64Array(W * H).fill(1e9),
      done = new Uint8Array(W * H);
    d[sy * W + sx] = 0;
    // The list grows while the loop runs, and it has holes.
    const bk: (number[] | undefined)[] = [[sy * W + sx]];
    for (const near of bk)
      for (const i of near ?? []) {
        if (done[i]) continue;
        done[i] = 1;
        const x = i % W,
          y = (i / W) | 0;
        for (const [a, b, l] of mv) {
          if (!op(x + a, y + b)) continue;
          let ok = true;
          for (let t = 1; t < 8 && ok; t++) ok = op(Math.round(x + (a * t) / 8), Math.round(y + (b * t) / 8));
          const j = (y + b) * W + x + a;
          if (ok && d[i]! + l < d[j]!) {
            d[j] = d[i]! + l;
            (bk[Math.floor(d[j])] ??= []).push(j);
          }
        }
      }
    return f.map(([x, y]) => +d[y * W + x]!.toFixed(0));
  });
  console.log(k, 'distances start->[food1,food2]', JSON.stringify(D));
  for (const row of k === 'G1' ? ['01', '10', '11'] : ['001', '011', '101', '111']) {
    let S = row
        .split('')
        .map((c, i) => (c === '1' ? i : -1))
        .filter((i) => i >= 0),
      F = [0, 1];
    const out = [0, 0];
    while (S.length && F.length) {
      let b: [number, number, number] = [1e9, -1, -1];
      for (const i of S) for (const j of F) if (D[i]![j]! < b[0]) b = [D[i]![j]!, i, j];
      out[b[2]] = 1;
      S = S.filter((i) => i !== b[1]);
      F = F.filter((j) => j !== b[2]);
    }
    console.log('  ', row, out.join(''));
  }
}

export {}; // makes this file a module
