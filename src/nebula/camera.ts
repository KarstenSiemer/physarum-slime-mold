/**
 * How near and how far the camera may go, in sides of the box. Nearer, a thread is wide and shows its agents as sand;
 * farther, the edge of the web shows all around.
 */
const NEAREST = 0.3;
const FARTHEST = 1;

/**
 * A camera that circles the middle of the box. It turns slowly by itself; a drag turns it, the wheel or a pinch
 * zooms. Every value runs after its target, so nothing jumps.
 */
export class OrbitCamera {
  yaw = 0.6;
  pitch = 0.22;
  /** Distance to the middle, in sides of the box. */
  distance = 0.82;
  /** Factor of the distance. An opening sets it below 1; it then grows back to 1. */
  near = 1;
  /** Seconds of that way back. */
  opening = 8;
  /** Own turn, radians per second. */
  turn = 0.035;
  /** Vertical field of view, radians. */
  readonly fov = (46 * Math.PI) / 180;
  /** The limits of `distance`. */
  nearest = NEAREST;
  farthest = FARTHEST;
  /** Runs before every zoom by a hand. */
  onzoom: (() => void) | undefined;

  private toYaw = this.yaw;
  private toPitch = this.pitch;
  private toDistance = this.distance;
  /** Where the middle of the box shows: shares of the picture to the right and up, seen from its middle. */
  private middle: [number, number] = [0, 0];
  private toMiddle: [number, number] = [0, 0];
  /** 0 while a hand holds the picture, back to 1 a while later. */
  private free = 1;
  private readonly fingers = new Map<number, { x: number; y: number }>();

  /** Sets the view at once, without the smooth way there. */
  set(yaw: number, pitch: number, distance: number): void {
    this.yaw = this.toYaw = yaw;
    this.pitch = this.toPitch = pitch;
    this.distance = this.toDistance = distance;
  }

  /** Goes softly to a view; the limits of the distance hold for its end only. */
  glide(yaw: number, pitch: number, distance: number): void {
    this.toYaw = yaw;
    this.toPitch = pitch;
    this.toDistance = Math.min(this.farthest, Math.max(this.nearest, distance));
  }

  /** Begins close to the middle and moves back while the web grows. */
  open(near: number, seconds: number): void {
    this.near = near;
    this.opening = seconds;
  }

  /** Moves the middle of the box to another place of the picture, softly or at once: a text covers a part of it. */
  aim(right: number, up: number, atOnce = false): void {
    this.toMiddle = [right, up];
    if (atOnce) this.middle = [right, up];
  }

  /** How far the eye goes to the right and up for that, in the unit of `distance`, which is the way to the middle. */
  aside(width: number, height: number, focal: number, distance: number): [number, number] {
    const [right, up] = this.middle;
    return [(-right * width * distance) / focal, (-up * height * distance) / focal];
  }

  /** Turns the target by these angles. */
  rotate(yaw: number, pitch: number): void {
    this.toYaw += yaw;
    this.toPitch = Math.min(1.35, Math.max(-1.35, this.toPitch + pitch));
  }

  /** Multiplies the distance of the target. */
  zoom(factor: number): void {
    this.onzoom?.();
    this.toDistance = Math.min(this.farthest, Math.max(this.nearest, this.toDistance * factor));
  }

  /** Turns or zooms by a key. Returns whether the key does so. */
  key(name: string): boolean {
    const step = 0.14;
    if (name === 'ArrowLeft') this.rotate(-step, 0);
    else if (name === 'ArrowRight') this.rotate(step, 0);
    else if (name === 'ArrowUp') this.rotate(0, step);
    else if (name === 'ArrowDown') this.rotate(0, -step);
    else if (name === '+' || name === '=') this.zoom(0.86);
    else if (name === '-') this.zoom(1 / 0.86);
    else return false;
    return true;
  }

  /** Moves on by dt seconds. With `own` false the camera does not turn by itself. */
  update(dt: number, own = true): void {
    this.free +=
      ((this.fingers.size > 0 ? 0 : 1) - this.free) * (1 - Math.exp(-dt * (this.fingers.size > 0 ? 12 : 0.8)));
    if (own) this.toYaw += this.turn * this.free * dt;
    this.near += (1 - this.near) * (1 - Math.exp((-dt * 2.5) / this.opening));
    const k = 1 - Math.exp(-dt * 7);
    this.yaw += (this.toYaw - this.yaw) * k;
    this.pitch += (this.toPitch - this.pitch) * k;
    this.distance += (this.toDistance - this.distance) * (1 - Math.exp(-dt * 5));
    const [[x, y], [toX, toY]] = [this.middle, this.toMiddle];
    this.middle = [x + (toX - x) * (1 - Math.exp(-dt * 4)), y + (toY - y) * (1 - Math.exp(-dt * 4))];
  }

  /** Whether the camera is still on its way to its target, or a hand holds it. */
  get moving(): boolean {
    const [[x, y], [toX, toY]] = [this.middle, this.toMiddle];
    const way =
      Math.abs(this.toYaw - this.yaw) + Math.abs(this.toPitch - this.pitch) + Math.abs(toX - x) + Math.abs(toY - y);
    return this.fingers.size > 0 || way + Math.abs(this.toDistance - this.distance) + Math.abs(1 - this.near) > 1e-4;
  }

  /** Pixels per unit of x / depth. A tall picture sees a wider angle: else it shows a narrow, coarse slice of the web. */
  focal(width: number, height: number): number {
    return ((0.5 * height) / Math.tan(this.fov / 2)) * Math.min(1, (1.5 * width) / height);
  }

  /** Distance to the middle now, in sides of the box. */
  get reach(): number {
    return this.distance * this.near;
  }

  /** The place in sides of the box, seen from the middle, and the three axes of the picture. */
  frame(): { eye: number[]; right: number[]; up: number[]; forward: number[] } {
    const [cy, sy, cp, sp] = [Math.cos(this.yaw), Math.sin(this.yaw), Math.cos(this.pitch), Math.sin(this.pitch)];
    const back = [cp * sy, sp, cp * cy];
    return {
      eye: back.map((v) => v * this.reach),
      right: [cy, 0, -sy],
      up: [-sp * sy, cp, -sp * cy],
      forward: back.map((v) => -v),
    };
  }

  /** Listens to the pointer and the wheel of an element. Returns the function that stops it. */
  attach(element: HTMLElement): () => void {
    const stop = new AbortController();
    const { signal } = stop;
    const span = () => {
      const [a, b] = [...this.fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    element.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return; // a right click opens a menu, which may take the pointerup
        element.setPointerCapture(e.pointerId);
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      },
      { signal },
    );
    element.addEventListener(
      'pointermove',
      (e) => {
        const old = this.fingers.get(e.pointerId);
        if (!old) return;
        if (e.buttons === 0) return void this.fingers.delete(e.pointerId); // the button went up elsewhere
        const before = span();
        const count = this.fingers.size;
        this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        // Near the web the same drag turns less, so that the picture follows the finger at every zoom.
        const speed = (3.2 / element.clientHeight / count) * Math.min(1, 0.35 + this.distance * 0.8);
        this.rotate(-(e.clientX - old.x) * speed, (e.clientY - old.y) * speed);
        if (count === 2 && before > 0) this.zoom(before / Math.max(1, span()));
      },
      { signal },
    );
    const lift = (e: PointerEvent) => void this.fingers.delete(e.pointerId);
    element.addEventListener('pointerup', lift, { signal });
    element.addEventListener('pointercancel', lift, { signal });
    element.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        this.zoom(Math.exp(Math.min(60, Math.max(-60, pixels)) * (e.ctrlKey ? 0.01 : 0.0018)));
      },
      { signal, passive: false },
    );
    return () => {
      stop.abort();
      this.fingers.clear();
    };
  }
}
