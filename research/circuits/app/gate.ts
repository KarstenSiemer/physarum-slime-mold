// A gate as data: open rectangles, foods and starts in cells of its lattice. The walls are the outline of the union of
// the rectangles, as strokes of the Wall tool, so that a scene can hold them. Used by run.gpu.test.ts and export.ts.
export interface Geom {
  size: [number, number];
  /** Open rectangles [x0, y0, x1, y1]. */
  open: number[][];
  /** Radius of a wall stroke. */
  wall: number;
  /** Foods [x, y, r]: OR first, then AND (or SUM, CARRY: see the names). */
  foods: number[][];
  names?: string[];
  /** Start spots of the inputs, in the order of the strains. */
  starts: number[][];
  /** Input bits (one per start) → wanted outputs (one per food). */
  want: Record<string, string>;
}

/** The outline of the union of the open rectangles as straight segments [x0, y0, x1, y1]. */
export function outline(open: number[][]): number[][] {
  const xs = [...new Set(open.flatMap((r) => [r[0]!, r[2]!]))].sort((a, b) => a - b);
  const ys = [...new Set(open.flatMap((r) => [r[1]!, r[3]!]))].sort((a, b) => a - b);
  const inside = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const [x, y] = [(xs[i]! + xs[i + 1]!) / 2, (ys[j]! + ys[j + 1]!) / 2];
    return open.some((r) => x > r[0]! && x < r[2]! && y > r[1]! && y < r[3]!);
  };
  const out: number[][] = [];
  for (let i = 0; i < xs.length; i++) {
    let from = -1;
    for (let j = 0; j <= ys.length - 1; j++) {
      const edge = j < ys.length - 1 && inside(i - 1, j) !== inside(i, j);
      if (edge && from < 0) from = j;
      if (!edge && from >= 0) {
        out.push([xs[i]!, ys[from]!, xs[i]!, ys[j]!]);
        from = -1;
      }
    }
  }
  for (let j = 0; j < ys.length; j++) {
    let from = -1;
    for (let i = 0; i <= xs.length - 1; i++) {
      const edge = i < xs.length - 1 && inside(i, j - 1) !== inside(i, j);
      if (edge && from < 0) from = i;
      if (!edge && from >= 0) {
        out.push([xs[from]!, ys[j]!, xs[i]!, ys[j]!]);
        from = -1;
      }
    }
  }
  return out;
}

const dist = (px: number, py: number, [ax, ay, bx, by]: number[]) => {
  const [dx, dy] = [bx! - ax!, by! - ay!];
  const t = Math.min(1, Math.max(0, ((px - ax!) * dx + (py - ay!) * dy) / Math.max(dx * dx + dy * dy, 1e-6)));
  return Math.hypot(px - ax! - t * dx, py - ay! - t * dy);
};

/** The cells of the gate as the paint pass writes them: 1 wall, 2 food k + 2, 0 open or outside. */
export function cellsOf(g: Geom): Uint8Array {
  const [w, h] = g.size.map(Math.ceil) as [number, number];
  const out = new Uint8Array(w * h);
  const lines = outline(g.open);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      g.foods.forEach(([fx, fy, r], k) => {
        if (Math.hypot(x + 0.5 - fx!, y + 0.5 - fy!) <= r!) out[y * w + x] = 2 + k;
      });
      if (lines.some((l) => dist(x + 0.5, y + 0.5, l) <= g.wall)) out[y * w + x] = 1;
    }
  return out;
}
