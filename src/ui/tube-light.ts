// The light over a slime circuit (ADR 0122): the joined tube glows, what is cut off lies in the dark, and a lit gap shows
// as a bar of cool light. The layer comes from the flood fill of the lamps (model/wire.ts), so the picture and a lamp
// cannot tell two stories. One value per cell, blurred over some cells and faded over time: no cell and no jump shows.
import type { Ground } from '../model/wire';

/** The time in ms in which a change of the joined tube fades to about a third. */
export const FADE = 220;

/** A blur of a map in place: `rounds` box blurs of 2 r + 1 cells along both axes. */
export function blur(map: Float32Array, w: number, h: number, r: number, rounds: number) {
  const line = new Float32Array(Math.max(w, h));
  const pass = (start: number, stride: number, n: number) => {
    let sum = 0;
    // The edge cell stands for the cells beyond it.
    for (let k = -r; k <= r; k++) sum += map[start + Math.min(n - 1, Math.max(0, k)) * stride] ?? 0;
    for (let i = 0; i < n; i++) {
      line[i] = sum / (2 * r + 1);
      const [last, first] = [Math.min(n - 1, i + r + 1), Math.max(0, i - r)];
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

/** From 0 to 1 without a kink, and 1 above 1. */
const ease = (v: number) => (v >= 1 ? 1 : v * v * (3 - 2 * v));

/** Colors of the layer, sRGB: the dark of a tube that is cut off, a bar of light at its rim and in its middle, the glow. */
const NIGHT = [9, 11, 18] as const;
const RIM = [52, 112, 214] as const;
const BEAM = [226, 240, 255] as const;
const GLOW = [255, 196, 84] as const;

/** The layer of one ground. It has `up` pixels per cell: small grids are large on screen. */
export class TubeLight {
  readonly up: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  /** Maps from 0 to 1: the channels, and what is shown now and next of the light, the joined tube and its glow. */
  private channel: Float32Array;
  private readonly now: [Float32Array, Float32Array, Float32Array];
  private next: [Float32Array, Float32Array, Float32Array];
  private calm = false;

  constructor(private ground: Ground) {
    const { width: w, height: h } = ground;
    this.up = w * h <= 60_000 ? 2 : 1;
    [this.width, this.height] = [w * this.up, h * this.up];
    const size = this.width * this.height;
    this.pixels = new Uint8ClampedArray(size * 4);
    const empty = () => new Float32Array(size);
    this.now = [empty(), empty(), empty()];
    this.next = [empty(), empty(), empty()];
    this.channel = empty();
    this.lay(ground);
    // The light is there from the start; the tube fades in.
    this.now[0].set(this.next[0]);
  }

  private soft(map: ArrayLike<number>, r: number): Float32Array {
    const out = enlarge(map, this.ground.width, this.ground.height, this.up);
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
    this.calm = false;
  }

  /** The joined tube of a new reading. */
  join(joined: Uint8Array) {
    this.next[1] = this.soft(joined, this.up);
    this.next[2] = this.soft(joined, 4 * this.up);
    this.calm = false;
  }

  /** Moves the picture `ms` on and paints it into `pixels`. False when nothing changed. */
  tick(ms: number): boolean {
    if (this.calm) return false;
    const share = 1 - Math.exp(-ms / FADE);
    let most = 0;
    for (const [k, now] of this.now.entries()) {
      const next = this.next[k as 0 | 1 | 2];
      for (let i = 0; i < now.length; i++) {
        const d = (next[i] ?? 0) - (now[i] ?? 0);
        if (d > most) most = d;
        else if (-d > most) most = -d;
        now[i] = (now[i] ?? 0) + d * share;
      }
    }
    this.calm = most < 0.004;
    this.paint();
    return true;
  }

  private paint() {
    const [light, tube, halo] = this.now;
    const { channel, pixels } = this;
    for (let i = 0; i < channel.length; i++) {
      // The blur ends within the shape: the gain moves its edge out, so that no dark rim lies on the slime.
      const on = ease(3 * (tube[i] ?? 0));
      const inside = ease(2.4 * (channel[i] ?? 0));
      const lit = light[i] ?? 0;
      const cut = inside * (1 - on);
      // Three veils over the picture, one on the other: the dark, the bar of light in a gap, and the glow of the wire.
      const dark = cut * (0.64 + 0.34 * ease(2 * lit));
      const beam = 0.9 * cut * ease(1.25 * lit) ** 3;
      const white = lit ** 5;
      const glow = (halo[i] ?? 0) * (0.1 * on + 0.55 * (1 - inside));
      const alpha = 1 - (1 - dark) * (1 - beam) * (1 - glow);
      pixels[i * 4 + 3] = 255 * alpha;
      if (alpha <= 0) continue;
      for (let k = 0; k < 3; k++) {
        const bar = (RIM[k] ?? 0) + ((BEAM[k] ?? 0) - (RIM[k] ?? 0)) * white;
        const under = (NIGHT[k] ?? 0) * dark * (1 - beam) + bar * beam;
        pixels[i * 4 + k] = (under * (1 - glow) + (GLOW[k] ?? 0) * glow) / alpha;
      }
    }
  }
}
