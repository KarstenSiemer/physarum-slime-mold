// A second reader of the lamps, written apart from circuit.ts. It asks no threshold: it returns the best path itself.
// `through`: the highest share of deposit / decay for which cells at least that rich still join two discs (the poorest
// cell of the best path). `hop`: how far apart the agents of the best chain between two discs lie.

export const LEVELS = 1000;

export function around(w: number, h: number, [x, y, r]: number[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < w * h; k++) if (Math.hypot((k % w) + 0.5 - x!, ((k / w) | 0) + 0.5 - y!) <= r!) out.push(k);
  return out;
}

/** For each target disc the poorest cell of the best path from `from`, 0 to 1. Buckets in place of a heap. */
export function through(
  field: Float32Array,
  w: number,
  h: number,
  from: number[],
  to: number[][],
  corners: boolean,
): number[] {
  const level = (k: number) => Math.max(0, Math.min(LEVELS, Math.floor(field[k]! * LEVELS)));
  const best = new Int16Array(w * h).fill(-1);
  const buckets: number[][] = Array.from({ length: LEVELS + 1 }, () => []);
  const give = (k: number, v: number) => {
    const q = Math.min(v, level(k));
    if (q > best[k]!) buckets[(best[k] = q)]!.push(k);
  };
  for (const k of from) give(k, LEVELS);
  for (let v = LEVELS; v >= 0; v--) {
    const b = buckets[v]!;
    while (b.length) {
      const k = b.pop()!;
      if (best[k] !== v) continue;
      const [x, y] = [k % w, (k / w) | 0];
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (!corners && dx && dy)) continue;
          const [p, q] = [x + dx, y + dy];
          if (p >= 0 && q >= 0 && p < w && q < h) give(q * w + p, v);
        }
    }
  }
  return to.map((cells) => Math.max(...cells.map((k) => best[k]!)) / LEVELS);
}

/** The field after `n` rounds of the least value in 3 x 3: a path in it is a band 2n + 1 cells wide. */
export function thinned(field: Float32Array, w: number, h: number, n: number): Float32Array {
  let at = field;
  for (let i = 0; i < n; i++) {
    const next = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        let v = Infinity;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v = Math.min(v, at[(y + dy) * w + x + dx]!);
        next[y * w + x] = v;
      }
    at = next;
  }
  return at;
}

/** The hops tried, in cells. The walls are 5.5 thick, so no hop crosses one. */
export const HOPS = [1.5, 2.3, 3.2, 4.3, 5.1];
/** For each target the shortest of HOPS with which a chain of agents joins it to `from`; 9 if none does. */
export function hop(there: Uint8Array, w: number, h: number, from: number[], to: number[][]): number[] {
  const out = to.map(() => 9);
  for (const d of [...HOPS].reverse()) {
    const near: number[][] = [];
    for (let y = -6; y <= 6; y++)
      for (let x = -6; x <= 6; x++) if ((x || y) && Math.hypot(x, y) <= d) near.push([x, y]);
    const seen = new Uint8Array(w * h);
    const todo = from.filter((k) => there[k]);
    for (const k of todo) seen[k] = 1;
    while (todo.length) {
      const k = todo.pop()!;
      const [x, y] = [k % w, (k / w) | 0];
      for (const [dx, dy] of near) {
        const [p, q] = [x + dx!, y + dy!];
        if (p < 0 || q < 0 || p >= w || q >= h) continue;
        const n = q * w + p;
        if (there[n] && !seen[n]) {
          seen[n] = 1;
          todo.push(n);
        }
      }
    }
    to.forEach((cells, i) => {
      if (cells.some((k) => seen[k])) out[i] = d;
    });
  }
  return out;
}
