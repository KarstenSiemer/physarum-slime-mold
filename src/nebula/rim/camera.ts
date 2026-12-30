import { OrbitCamera } from '../camera';

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The view of one moment. Lengths in sides of the box. */
export interface Pose {
  yaw: number;
  pitch: number;
  /** From the eye to the place it looks at. */
  distance: number;
  /** Radius of the round window around the box; 0: no window, the volume repeats without end. */
  ball: number;
  far: number;
  fog: number;
  /** 0 outside of the colony, 1 inside of the net. */
  inside: number;
  /** 0 to 1: how much the camera goes to the side on its way in, out of the thick middle. */
  aside: number;
}

/**
 * The camera. While the colony grows it turns around it. Then it goes in and flies through the net without an end.
 * Without a hand on it, the view hangs on the step only: a film gets the same flight every time. The graphics card adds
 * the way around dense places (shaders/flight.wgsl), which also hangs on the step only.
 *
 * A hand turns and zooms on top of that. It uses the camera of the other nebula.
 */
export class RimCamera {
  /** What the hand did: angles to add, and a distance that becomes a factor. */
  readonly hand = new OrbitCamera();

  private readonly cells: number;
  private seed: number;
  /** The camera has its own clock, in steps: at step `from` it showed `base`, and it goes `pace` per step. */
  private pace = 1;
  private from = 0;
  private base = 0;

  constructor(cells: number, seed: number) {
    this.cells = cells;
    this.seed = seed;
    this.reset();
  }

  /** Takes back what the hand did. */
  reset(): void {
    this.hand.turn = 0;
    this.hand.near = 1;
    this.hand.set(0, 0, REST);
  }

  /** Begins again for the colony of another seed. The listeners and the speed stay: a person chose them. */
  restart(seed: number): void {
    this.seed = seed;
    this.from = this.base = 0;
    this.reset();
  }

  /** Speed of the camera, 1 as planned; 0 holds it still. */
  get speed(): number {
    return this.pace;
  }

  /** Changes the speed from this step on. The clock goes on from where it is, so the view does not jump. */
  setSpeed(speed: number, step: number): void {
    this.base = this.clock(step);
    this.from = step;
    this.pace = speed;
  }

  private clock(step: number): number {
    return this.base + (step - this.from) * this.pace;
  }

  /** The view at a time of its clock, without the hand. */
  plan(step: number): Pose {
    // A larger volume takes longer to fill.
    const s = (step * 224) / this.cells;
    const t = s / 30;
    const inside = smooth(105, 270, s);
    const a = (this.seed * 2.399963) % (2 * Math.PI);
    const wave = (seconds: number, shift: number) => Math.sin((2 * Math.PI * t) / seconds + shift + a);
    return {
      yaw: a + 0.075 * t + inside * (0.55 * wave(47, 0) + 0.3 * wave(29, 1.3)),
      pitch: mix(0.3, 0, inside) + inside * (0.24 * wave(37, 2.1) + 0.14 * wave(61, 4)),
      distance: Math.exp(mix(Math.log(START), Math.log(0.14), smooth(80, 400, s))),
      ball: s > 330 ? 0 : 0.5 + 1.7 * smooth(170, 330, s),
      far: mix(2.6, Math.min(0.85, SIGHT / this.cells), inside),
      fog: mix(1.6, 1.5, inside),
      inside,
      aside: smooth(95, 150, s) * (1 - smooth(230, 300, s)),
    };
  }

  /** The view with what the hand did. */
  pose(step: number): Pose {
    const p = this.plan(this.clock(step));
    const { yaw, pitch, reach } = this.hand;
    return {
      ...p,
      yaw: p.yaw + yaw,
      pitch: Math.min(1.45, Math.max(-1.45, p.pitch + pitch)),
      distance: p.distance * (reach / REST),
    };
  }

  /** The hand moves on by dt seconds: every value runs after its target, so nothing jumps. */
  update(dt: number): void {
    this.hand.update(dt, false);
  }

  attach(element: HTMLElement): () => void {
    return this.hand.attach(element);
  }
  key(name: string): boolean {
    return this.hand.key(name);
  }
  get moving(): boolean {
    return this.hand.moving;
  }

  /** The three axes of the picture. */
  static axes({ yaw, pitch }: Pick<Pose, 'yaw' | 'pitch'>) {
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    return {
      right: [cy, 0, -sy] as const,
      up: [-sp * sy, cp, -sp * cy] as const,
      forward: [-cp * sy, -sp, -cp * cy] as const,
    };
  }
}
/** From the eye to the middle of the colony at the start, in sides of the box: the round window just fits in. */
export const START = 1.02;
/** The distance of the hand that changes nothing: it can go to about half and to twice as far. */
const REST = 0.55;
/** How far one sees inside of the net, cells. Farther threads would only be a blue veil. */
const SIGHT = 165;
