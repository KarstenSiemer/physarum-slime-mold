// More than four strains on the CPU: a small copy of the rules where agents share cells, to look at pictures.
// Usage: node --import ./research/flow/register.mjs research/strains/more-strains-cpu.ts <output folder>
//   [runs, by default all: own-4,own-8,own-16,weak-8,weak-16,mix-8,mix-16] [steps, by default 400]
//
// It answers three questions of MORE-STRAINS.md:
// 1. What do 4, 8 and 16 strains look like, each with a trail of its own (`own`)?
// 2. Can four scents hold more strains (`mix`)? A strain lays a mix of the four scents and weighs all four. The table
//    of weights between the strains then has at most rank 4. The script finds such a table in which every strain
//    follows its own trail and flees all others, and runs it.
// 3. How far apart are the colours of 4, 8, 12 and 16 strains at best?
// It is no copy of the engine to the bit: no walls, no food, one step order (sense first), periodic grid.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { PRESETS } from '../../src/model/presets.ts';

type Vec = number[];
interface Colour {
  rgb: Vec;
  lab: Vec;
}

const out = process.argv[2] ?? '.';
const scene = PRESETS.find((p) => p.id === 'three-strains')!.settings();
const base = scene.strains[0]!;

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Colours: the greatest smallest distance in OKLab, by a greedy choice from the sRGB cube.
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function oklab(rgb: Vec): Vec {
  const [r, g, b] = rgb.map(lin) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const candidates: Colour[] = [];
for (let r = 0; r <= 12; r++)
  for (let g = 0; g <= 12; g++)
    for (let b = 0; b <= 12; b++) {
      const rgb = [r / 12, g / 12, b / 12];
      const lab = oklab(rgb);
      if (lab[0]! > 0.55 && lab[0]! < 0.92) candidates.push({ rgb, lab }); // light enough on the dark ground
    }
const apart = (a: Colour, b: Colour) => Math.hypot(...a.lab.map((v, k) => v - b.lab[k]!));
function palette(n: number) {
  let best: { min: number; set: Colour[] } = { min: 0, set: [] };
  for (let start = 0; start < candidates.length; start += 7) {
    const first = candidates[start]!;
    const set = [first];
    let min = Infinity;
    const near = candidates.map((c) => apart(c, first));
    while (set.length < n) {
      let k = 0;
      for (let i = 1; i < near.length; i++) if (near[i]! > near[k]!) k = i;
      const next = candidates[k]!;
      min = Math.min(min, near[k]!);
      set.push(next);
      candidates.forEach((c, i) => (near[i] = Math.min(near[i]!, apart(c, next))));
    }
    if (min > best.min) best = { min, set };
  }
  return best;
}

// ---- Four scents: a point on the sphere for each strain, far from the others. A strain lays (1, u) and weighs with
// (-c, u) / (1 - c), so strain s weighs the trail of t with (u_s · u_t - c) / (1 - c): 1 for itself, below 0 for all
// others if c lies above the largest product. `c` puts the nearest other strain at -r.
const dot = (a: Vec, b: Vec) => a.reduce((sum, v, k) => sum + v * b[k]!, 0);
function sphere(n: number, rand: () => number) {
  let best = { top: Infinity, p: [] as Vec[] };
  for (let run = 0; run < 40; run++) {
    const p = Array.from({ length: n }, () => {
      const v = [rand() - 0.5, rand() - 0.5, rand() - 0.5];
      const l = Math.hypot(...v);
      return v.map((x) => x / l);
    });
    for (let k = 0; k < 3000; k++) {
      const power = 2 + k / 100;
      const force = p.map((a, i) => {
        const f: Vec = [0, 0, 0];
        p.forEach((b, j) => {
          if (i === j) return;
          const d = a.map((x, m) => x - b[m]!);
          const w = Math.hypot(...d) ** -(power + 1);
          d.forEach((x, m) => (f[m]! += x * w));
        });
        const l = Math.hypot(...f) || 1;
        return f.map((x) => x / l);
      });
      const step = 0.1 * 0.998 ** k;
      p.forEach((a, i) => {
        a.forEach((_, m) => (a[m]! += step * force[i]![m]!));
        const l = Math.hypot(...a);
        a.forEach((_, m) => (a[m]! /= l));
      });
    }
    let top = -1;
    p.forEach((a, i) => {
      for (const b of p.slice(i + 1)) top = Math.max(top, dot(a, b));
    });
    if (top < best.top) best = { top, p };
  }
  return best;
}

// ---- The simulation: `lay[t]` the scents that strain t lays, `weigh[s]` how strain s weighs them.
interface Run {
  n: number;
  lay: Vec[];
  weigh: Vec[];
  size: number;
  steps: number;
  density: number;
}
function simulate({ n, lay, weigh, size, steps, density }: Run) {
  const channels = lay[0]!.length;
  const cells = size * size;
  const agents = Math.round(cells * density);
  const rand = random(7);
  const [x, y, h] = [new Float32Array(agents), new Float32Array(agents), new Float32Array(agents)];
  const strain = new Uint8Array(agents);
  for (let i = 0; i < agents; i++) {
    x[i] = rand() * size;
    y[i] = rand() * size;
    h[i] = rand() * 2 * Math.PI;
    strain[i] = i % n;
  }
  const scent = Array.from({ length: channels }, () => new Float32Array(cells));
  const next = scent.map(() => new Float32Array(cells));
  const own = Array.from({ length: n }, () => new Float32Array(cells)); // the agents of the last step, for the picture
  const [sa, ra] = [(base.sensorAngle * Math.PI) / 180, (base.rotationAngle * Math.PI) / 180];
  const cell = (px: number, py: number) =>
    (((Math.floor(py) % size) + size) % size) * size + (((Math.floor(px) % size) + size) % size);
  for (let step = 0; step < steps; step++) {
    const read = (i: number, a: number) => {
      const c = cell(x[i]! + base.sensorOffset * Math.cos(a), y[i]! + base.sensorOffset * Math.sin(a));
      const w = weigh[strain[i]!]!;
      let sum = 0;
      for (let k = 0; k < channels; k++) sum += scent[k]![c]! * w[k]!;
      return sum;
    };
    const laid = scent.map(() => new Float32Array(cells));
    if (step === steps - 1) own.forEach((o) => o.fill(0));
    for (let i = 0; i < agents; i++) {
      const [f, l, r] = [read(i, h[i]!), read(i, h[i]! - sa), read(i, h[i]! + sa)];
      if (f > l && f > r) {
        // keeps its heading
      } else if (f < l && f < r) h[i]! += rand() < 0.5 ? ra : -ra;
      else if (l < r) h[i]! += ra;
      else if (r < l) h[i]! -= ra;
      x[i] = (x[i]! + base.stepSize * Math.cos(h[i]!) + size) % size;
      y[i] = (y[i]! + base.stepSize * Math.sin(h[i]!) + size) % size;
      const c = cell(x[i]!, y[i]!);
      const d = lay[strain[i]!]!;
      for (let k = 0; k < channels; k++) laid[k]![c]! += d[k]! * base.deposit;
      if (step === steps - 1) own[strain[i]!]![c]!++;
    }
    for (let k = 0; k < channels; k++) {
      let map = scent[k]!;
      for (let c = 0; c < cells; c++) map[c]! += laid[k]![c]!;
      for (let pass = 0; pass < scene.diffusion; pass++) {
        const to = next[k]!;
        for (let j = 0; j < size; j++) {
          const [up, mid, down] = [((j + size - 1) % size) * size, j * size, ((j + 1) % size) * size] as const;
          for (let i = 0; i < size; i++) {
            const [a, b] = [(i + size - 1) % size, (i + 1) % size];
            to[mid + i] =
              (map[up + a]! +
                map[up + i]! +
                map[up + b]! +
                map[mid + a]! +
                map[mid + i]! +
                map[mid + b]! +
                map[down + a]! +
                map[down + i]! +
                map[down + b]!) /
              9;
          }
        }
        [next[k], map] = [map, to];
      }
      for (let c = 0; c < cells; c++) map[c]! *= 1 - base.decay;
      scent[k] = map;
    }
  }
  return own;
}

function png(path: string, size: number, zoom: number, own: Float32Array[], colors: Colour[]) {
  const side = size * zoom;
  const raw = Buffer.alloc(side * (side * 3 + 1));
  const rgb = colors.map((c) => c.rgb.map(lin));
  const enc = (v: number) => Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const c = Math.floor(j / zoom) * size + Math.floor(i / zoom);
      for (let k = 0; k < 3; k++) {
        let v = 0;
        own.forEach((o, s) => (v += o[c]! * rgb[s]![k]!));
        raw[j * (side * 3 + 1) + 1 + i * 3 + k] = enc(0.12 * v);
      }
    }
  const crc = (b: Uint8Array) => {
    let c = ~0;
    for (const v of b) {
      c ^= v;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [len, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    len.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

const rand = random(1);
const r = -base.attraction[1]!; // how strongly a strain of the scene flees the others: 0.7
const run = { size: 384, steps: Number(process.argv[4] ?? 400), density: scene.density };
if (!process.argv[3])
  for (const n of [3, 4, 6, 8, 12, 16])
    console.log(`colours ${n}: smallest distance in OKLab ${palette(n).min.toFixed(3)}`);

// own-<n>: every strain flees each other one with 0.7. weak-<n>: with 0.7 · 3 / (n - 1), so that all others together
// weigh what the other three of four strains weigh. mix-<n>: four scents.
for (const name of (process.argv[3] ?? 'own-4,own-8,own-16,weak-8,weak-16,mix-8,mix-16').split(',')) {
  const [kind, count] = name.split('-');
  const n = Number(count);
  let lay: Vec[] = Array.from({ length: n }, (_, t) => Array.from({ length: n }, (_, k) => (k === t ? 1 : 0)));
  const flee = kind === 'weak' ? (r * 3) / (n - 1) : r;
  let weigh = lay.map((row) => row.map((v) => (v ? 1 : -flee)));
  if (kind === 'mix') {
    const { top, p } = sphere(n, rand);
    const c = (top + r) / (1 + r);
    lay = p.map((u) => [1, ...u]);
    weigh = p.map((u) => [-c / (1 - c), ...u.map((v) => v / (1 - c))]);
    const table = p.map((_, s) => p.map((_, t) => dot(weigh[s]!, lay[t]!)));
    const others = table.flatMap((row, s) => row.filter((_, t) => t !== s));
    const [high, low] = [Math.max(...others).toFixed(2), Math.min(...others).toFixed(2)];
    console.log(`${name}: own ${table[0]![0]!.toFixed(3)}, others from ${high} to ${low}`);
  }
  const own = simulate({ ...run, n, lay, weigh });
  // How far the strains lie apart: the mean share of the largest strain in squares of 8 x 8 cells. 1 / n is a full mix.
  let [sum, all] = [0, 0];
  for (let j = 0; j < run.size; j += 8)
    for (let i = 0; i < run.size; i += 8) {
      const held = own.map((o) => {
        let a = 0;
        for (let y = j; y < j + 8; y++) for (let x = i; x < i + 8; x++) a += o[y * run.size + x]!;
        return a;
      });
      sum += Math.max(...held);
      all += held.reduce((a, b) => a + b, 0);
    }
  console.log(
    `${name}, step ${run.steps}: share of the largest strain ${(sum / all).toFixed(2)}, full mix ${(1 / n).toFixed(2)}`,
  );
  png(`${out}/${name}-${run.steps}.png`, run.size, 2, own, palette(n).set);
}
