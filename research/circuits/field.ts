// Food scent in gate G1 (79 x 200 cells), walls absorb. Compares the paper's map with maps this app can run.
const W = 79,
  H = 200,
  N = W * H;
const open = new Uint8Array(N),
  food = new Uint8Array(N);
const rect = (x0: number, y0: number, x1: number, y1: number) => {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) open[y * W + x] = 1;
};
rect(13, 19, 27, 148);
rect(53, 39, 67, 115);
rect(13, 63, 67, 77);
const disc = (cx: number, cy: number, r: number, a: Uint8Array) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) a[y * W + x] = 1;
};
for (const [x, y] of [
  [20, 19],
  [60, 39],
  [20, 148],
  [60, 115],
] as const)
  disc(x, y, 10, open);
function run(win: number, passes: number, decay: number, src: number, cov: number, steps: number, marks: number[]) {
  disc(0, 0, -1, food);
  food.fill(0);
  disc(20, 148, 4.4, food);
  const D = food.slice();
  food.fill(0);
  disc(60, 115, 4.4, food);
  const Ef = food.slice();
  const t = new Float64Array(N),
    b = new Float64Array(N),
    u = new Float64Array(N);
  const r = (win - 1) / 2,
    out: Record<string, number | string>[] = [];
  for (let k = 1; k <= steps; k++) {
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < H; y++) {
        let s = 0;
        for (let x = 0; x < W + r; x++) {
          if (x < W) s += t[y * W + x]!;
          if (x - win >= 0) s -= t[y * W + x - win]!;
          const c = x - r;
          if (c >= 0 && c < W) b[y * W + c] = s;
        }
      }
      for (let x = 0; x < W; x++) {
        let s = 0;
        for (let y = 0; y < H + r; y++) {
          if (y < H) s += b[y * W + x]!;
          if (y - win >= 0) s -= b[(y - win) * W + x]!;
          const c = y - r;
          if (c >= 0 && c < H) u[c * W + x] = s / (win * win);
        }
      }
      for (let i = 0; i < N; i++) t[i] = open[i] ? Math.max(0, u[i]!) : 0;
    }
    for (let i = 0; i < N; i++) {
      t[i]! *= 1 - decay;
      if (D[i]) t[i]! += src;
      if (Ef[i]) t[i]! += src * cov;
    }
    if (marks.includes(k)) {
      const g = (x: number, y: number) => t[y * W + x]!;
      out.push({
        k,
        x: g(20, 30).toExponential(1),
        y: g(60, 48).toExponential(1),
        left_of_c: g(28, 70).toExponential(2),
        right_of_b: g(40, 70).toExponential(2),
        down_from_b: g(20, 82).toExponential(2),
        up_from_b: g(20, 58).toExponential(2),
      });
    }
  }
  return out;
}
const m = [1000, 3000, 10000];
const base = run(7, 1, 1e-4, 5100, 1, 10000, m);
console.log('paper 7x7, 1e-4, 20x255, both free', base);
console.log('paper, e covered 1e-3', run(7, 1, 1e-4, 5100, 1e-3, 10000, m));
for (const sd of [0.1, 0.01, 0.001])
  console.log(
    'app extended, 4 passes of 3x3, scent decay',
    sd,
    'strength 0.5',
    run(3, 4, sd, (127.5 * sd) / 0.1, 1, 10000, m),
  );

export {}; // makes this file a module
