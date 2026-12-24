// The light over a slime circuit (ADR 0122): the joined tube glows, what is cut off lies in the dark, a patch of light
// shows as a cool bar, faint over slime and full over a gap, and a pulse runs along the tube to a lamp that goes on. The
// flood fill of the lamps (model/wire.ts) gives all of it. The maps are blurred over some cells and faded over time: no
// cell and no jump shows.
import { distances, type Ground } from '../model/wire';

/** The time in ms in which a change of the joined tube fades to about a third. */
export const FADE = 220;
/** The most cells that keep a pixel of their own. A larger grid is averaged down, or the page would stall. */
export const MOST = 150_000;

/** A blur of a map in place: `rounds` box blurs of 2 r + 1 cells along both axes. */
export function blur(map: Float32Array, w: number, h: number, r: number, rounds: number) {
  const line = new Float32Array(Math.max(w, h));
  const share = 1 / (2 * r + 1);
  const pass = (start: number, stride: number, n: number) => {
    const end = n - 1;
    let sum = 0;
    // The edge cell stands for the cells beyond it.
    for (let k = -r; k <= r; k++) sum += map[start + Math.min(end, Math.max(0, k)) * stride] ?? 0;
    for (let i = 0; i < n; i++) {
      line[i] = sum * share;
      const last = i + r + 1 < end ? i + r + 1 : end;
      const first = i > r ? i - r : 0;
      sum += (map[start + last * stride] ?? 0) - (map[start + first * stride] ?? 0);
    }
    for (let i = 0; i < n; i++) map[start + i * stride] = line[i] ?? 0;
  };
  for (let round = 0; round < rounds; round++) {
    for (let y = 0; y < h; y++) pass(y * w, 1, w);
    for (let x = 0; x < w; x++) pass(x, w, h);
  }
}

/** `map` with every cell split into `up` × `up` cells. */
export function enlarge(map: ArrayLike<number>, w: number, h: number, up: number): Float32Array {
  const out = new Float32Array(w * h * up * up);
  for (let y = 0; y < h * up; y++) {
    const row = Math.floor(y / up) * w;
    for (let x = 0; x < w * up; x++) out[y * w * up + x] = map[row + Math.floor(x / up)] ?? 0;
  }
  return out;
}

/** `map` with the mean of every block of `down` × `down` cells. A block at the far edges may reach over the map. */
export function shrink(map: ArrayLike<number>, w: number, h: number, down: number): Float32Array {
  const [wide, high] = [Math.ceil(w / down), Math.ceil(h / down)];
  const out = new Float32Array(wide * high);
  for (let y = 0; y < h; y++) {
    const [from, to] = [y * w, Math.floor(y / down) * wide];
    for (let i = 0; i < wide; i++) {
      const [x, end] = [i * down, Math.min(w, (i + 1) * down)];
      let sum = 0;
      for (let k = x; k < end; k++) sum += map[from + k] ?? 0;
      if (sum > 0) out[to + i] = (out[to + i] ?? 0) + sum;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) / (down * down);
  return out;
}

/** From 0 to 1 without a kink, and 1 above 1. */
const ease = (v: number) => (v >= 1 ? 1 : v <= 0 ? 0 : v * v * (3 - 2 * v));

/** Colors of the layer, sRGB: the dark of a tube that is cut off, a bar of light at its rim and in its middle, the glow. */
const NIGHT = [9, 11, 18] as const;
const RIM = [52, 112, 214] as const;
const BEAM = [226, 240, 255] as const;
const GLOW = [255, 196, 84] as const;
/** The pulse that runs to a lamp. */
const SPARK = [255, 252, 236] as const;

/** Cells of the pulse before its front and behind it, and by how many cells a way may be longer than the shortest one. */
const PULSE = { ahead: 12, behind: 40, slack: 26 } as const;

/** The way of a pulse from the battery to a lamp, one value per pixel. */
interface Way {
  /** The way of the pulse so far at a pixel, in cells; the pulse lights it by `share`. */
  far: Float32Array;
  share: Float32Array;
  length: number;
  /** How far it is, and how strong: it fades out when it has arrived or when its tube broke. */
  at: number;
  strength: number;
  /** The share of its way that it has to reach; undefined when it ends. */
  goal: number | undefined;
}

/** The layer of one ground. Small grids are large on screen, so they have `up` pixels per cell; large ones are shrunk. */
export class TubeLight {
  readonly up: number;
  readonly down: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Maps from 0 to 1: the channels, and what is shown now and next of the light, the joined tube and its glow. */
  private channel: Float32Array;
  private readonly now: [Float32Array, Float32Array, Float32Array];
  private next: [Float32Array, Float32Array, Float32Array];
  /** The light of the bars at their full strength: a bar fades as a whole, with its rim and its middle in place. */
  private bars: Float32Array;
  /** The pixels that can show anything: those near a channel. */
  private live = new Uint32Array(0);
  private readonly ways = new Map<number, Way>();
  private joined: Uint8Array | undefined;
  private calm = false;

  constructor(private ground: Ground) {
    const { width: w, height: h } = ground;
    this.up = w * h <= 60_000 ? 2 : 1;
    this.down = Math.ceil(Math.sqrt((w * h) / MOST));
    [this.width, this.height] = [Math.ceil(w / this.down) * this.up, Math.ceil(h / this.down) * this.up];
    const size = this.width * this.height;
    this.pixels = new Uint8ClampedArray(size * 4);
    const empty = () => new Float32Array(size);
    this.now = [empty(), empty(), empty()];
    this.next = [empty(), empty(), empty()];
    [this.channel, this.bars] = [empty(), empty()];
    this.lay(ground);
    // The light is there from the start; the tube fades in.
    this.now[0].set(this.next[0]);
  }

  /** The width and the height of the picture in grids: a shrunk grid can reach over the edge by a part of a pixel. */
  get span(): [number, number] {
    const cells = this.down / this.up;
    return [(this.width * cells) / this.ground.width, (this.height * cells) / this.ground.height];
  }

  /** One value for each block of `down` cells. */
  private small(map: ArrayLike<number>): ArrayLike<number> {
    return this.down > 1 ? shrink(map, this.ground.width, this.ground.height, this.down) : map;
  }
  private soft(map: ArrayLike<number>, r: number): Float32Array {
    const out = enlarge(this.small(map), this.width / this.up, this.height / this.up, this.up);
    blur(out, this.width, this.height, r, 3);
    return out;
  }

  /** Another ground on the same grid: the switches moved their light. */
  lay(ground: Ground) {
    this.ground = ground;
    this.channel = this.soft(ground.channel, this.up);
    this.next[0] = this.soft(
      Float32Array.from(ground.light, (v) => v / 255),
      2 * this.up,
    );
    const [now, next] = [this.now[0], this.next[0]];
    this.bars = now.map((v, i) => Math.max(v, next[i] ?? 0));
    // The glow reaches 12 cells: three rounds of its blur.
    const near = this.soft(ground.channel, 4 * this.up);
    // Pixels that held something stay in the list: when a wall comes back, what lay beyond it must fade too.
    for (const i of this.live) near[i] = 1;
    const live: number[] = [];
    for (let i = 0; i < near.length; i++) if ((near[i] ?? 0) > 1e-4) live.push(i);
    this.live = Uint32Array.from(live);
    this.calm = false;
  }

  /** The joined tube of a new reading. */
  join(joined: Uint8Array) {
    this.joined = joined;
    this.next[1] = this.soft(joined, this.up);
    this.next[2] = this.soft(joined, 4 * this.up);
    this.calm = false;
  }

  /**
   * Sends a pulse from the battery to the lamp `lamp`, or moves its goal: a share of the way from 0 to 1. Undefined: the
   * lamp is on, or its tube broke, and the pulse fades out.
   */
  pulse(lamp: number, goal: number | undefined) {
    let way = this.ways.get(lamp);
    if (goal !== undefined && way?.goal === undefined) {
      way = this.wayTo(lamp);
      if (way) this.ways.set(lamp, way);
    }
    if (!way) return;
    way.goal = goal;
    this.calm = false;
  }

  /** The way over the joined tube to a lamp: the cells on the shortest way from the battery, and those close to it. */
  private wayTo(lamp: number): Way | undefined {
    const { width, battery, lamps } = this.ground;
    const cells = lamps[lamp];
    if (!this.joined || !cells) return undefined;
    const { down, up } = this;
    const [w, h] = [this.width / up, this.height / up];
    // Notches at the edge of the tube and thin seams are filled: they would bend the front of the pulse.
    const near = Float32Array.from(this.small(this.joined));
    blur(near, w, h, 2, 2);
    const channel = this.small(this.ground.channel);
    const joined = Uint8Array.from(near, (v, i) => (v > 0.15 && (channel[i] ?? 0) >= 0.5 ? 1 : 0));
    const [from, to] = [battery, cells].map((list) => [
      ...new Set(list.map((c) => Math.floor(Math.floor(c / width) / down) * w + Math.floor((c % width) / down))),
    ]) as [number[], number[]];
    const [out, back] = [distances(w, h, joined, from), distances(w, h, joined, to)];
    const length = to.reduce((least, c) => ((out[c] ?? -1) >= 0 ? Math.min(least, out[c] ?? 0) : least), Infinity);
    if (!Number.isFinite(length)) return undefined;
    // Both maps as means over the cells of the tube, which also gives the cells beside it a value: no cell shows.
    const mask = Float32Array.from(out, (v) => (v < 0 ? 0 : 1));
    const far = Float32Array.from(out, (v) => Math.max(0, v));
    const share = Float32Array.from(out, (v, i) => (v < 0 ? 0 : 1 - ease((v + (back[i] ?? 0) - length) / PULSE.slack)));
    for (const map of [far, share, mask]) blur(map, w, h, 2, 2);
    for (const map of [far, share]) map.forEach((v, i) => (map[i] = v / Math.max(1e-3, mask[i] ?? 0)));
    const [wide, part] = [far, share].map((map) => {
      const fine = enlarge(map, w, h, up);
      if (up > 1) blur(fine, this.width, this.height, 1, 1);
      return fine;
    }) as [Float32Array, Float32Array];
    return { far: wide, share: part, length, at: 0, strength: 1, goal: 0 };
  }

  /** Moves the picture `ms` on and paints it into `pixels`. False when nothing changed. */
  tick(ms: number): boolean {
    if (this.calm) return false;
    const share = 1 - Math.exp(-ms / FADE);
    const { live } = this;
    let most = 0;
    for (let k = 0; k < 3; k++) {
      const [now, next] = [this.now[k as 0 | 1 | 2], this.next[k as 0 | 1 | 2]];
      for (const i of live) {
        const d = (next[i] ?? 0) - (now[i] ?? 0);
        if (d > most) most = d;
        else if (-d > most) most = -d;
        now[i] = (now[i] ?? 0) + d * share;
      }
    }
    for (const [lamp, way] of this.ways) {
      if (way.goal === undefined) way.strength -= ms / (1.5 * FADE);
      // The steps come in groups: the pulse follows them without a jump.
      else way.at += (way.goal * way.length - way.at) * (1 - Math.exp(-ms / 60));
      if (way.strength <= 0) this.ways.delete(lamp);
    }
    this.calm = most < 0.004 && this.ways.size === 0;
    this.paint();
    return true;
  }

  private paint() {
    const [light, tube, halo] = this.now;
    const { channel, bars, pixels, live } = this;
    const ways = [...this.ways.values()];
    for (const i of live) {
      // The blur ends within the shape: the gain moves its edge out, so that no dark rim lies on the slime.
      const on = ease(3 * (tube[i] ?? 0));
      const inside = ease(2.4 * (channel[i] ?? 0));
      const lit = bars[i] ?? 0;
      const shines = lit > 0 ? (light[i] ?? 0) / lit : 0;
      const cut = inside * (1 - on);
      // Veils over the picture, one on the other: the dark, the bar of light, the glow of the wire, and the pulse.
      const dark = cut * (0.64 + 0.34 * ease(2 * lit) * shines);
      const shape = ease(1.25 * lit);
      const white = lit * lit * lit * lit * lit;
      // Full in a gap. Over slime only a veil, strong at its rim: one sees at once that light falls on the tube.
      const over = 0.9 * (1 - on) + on * (0.8 - 0.42 * white);
      const beam = inside * shape * shape * shape * over * shines;
      const glow = (halo[i] ?? 0) * (0.1 * on + 0.55 * (1 - inside));
      let spark = 0;
      for (const { far, share, at, strength } of ways) {
        const d = (far[i] ?? 0) - at;
        const t = d > 0 ? d / PULSE.ahead : -d / PULSE.behind;
        if (t < 1) spark = Math.max(spark, (1 - ease(t)) * (share[i] ?? 0) * strength);
      }
      spark *= 0.9 * on;
      const alpha = 1 - (1 - dark) * (1 - beam) * (1 - glow) * (1 - spark);
      const p = i * 4;
      pixels[p + 3] = 255 * alpha;
      if (alpha <= 0) continue;
      for (let k = 0; k < 3; k++) {
        const bar = (RIM[k] ?? 0) + ((BEAM[k] ?? 0) - (RIM[k] ?? 0)) * white;
        const under = (NIGHT[k] ?? 0) * dark * (1 - beam) + bar * beam;
        const warm = under * (1 - glow) + (GLOW[k] ?? 0) * glow;
        pixels[p + k] = (warm * (1 - spark) + (SPARK[k] ?? 0) * spark) / alpha;
      }
    }
  }
}
