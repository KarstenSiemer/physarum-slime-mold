// The growing net without the view around it: for the show without end (ADR 0130). It has a graphics device of its own,
// which goes with it, so nothing stays in the memory. The show gives it the canvas and calls it for every picture.
import { initGpu } from '../engine/gpu';
import { paceAt } from './film';
import { KINDS, makeNebula, thisDevice, type KindPlan, type PaletteId, type Running } from './kinds';
import { firstTurn, nextTurn, type Learned } from './late';
import { pictureSize } from './sizes';

/** Pictures that are not finished yet, at most, as in the view. */
const MOST_IN_FLIGHT = 2;
/** Finished pictures before the first one that is seen: the light settles. */
const FIRST_PICTURES = 4;
/** Pictures while the net rests: the light settles, then the graphics card rests too. */
const SETTLE_PICTURES = 90;
/** Steps of the show per second (NetEntry). */
const PACE = 30;

export interface StageOrder {
  canvas: HTMLCanvasElement;
  seed: number;
  palette: PaletteId;
  /** Colonies above the usual one may come, once the smaller ones left room (nextTurn()). */
  fullPower: boolean;
  /** The camera stays outside, and the colony grows before it. */
  still: boolean;
  /** For the tests. */
  tiny: boolean;
  learned: Learned | undefined;
  /** The memory is full, or a pass failed: the net cannot go on. */
  onfail: (err: Error) => void;
  /** The graphics device is lost. */
  onlost: (err: Error) => void;
}

export class Stage {
  private device: GPUDevice | undefined;
  private context: GPUCanvasContext | undefined;
  private net: Running | undefined;
  private plan: KindPlan;
  private readonly all: KindPlan[];
  /** The colony, its sharpness, and when a larger one may come. */
  private turn: Learned;
  /** The agents of the usual colony, with which the show starts. */
  private readonly usual: number;
  /** The agents of all colonies that this computer may have, from the largest. */
  private readonly sizes: number[];
  /** Only a smaller colony would help: the pictures come late, or the memory is full. */
  private slow = false;
  private closed = false;
  private inFlight = 0;
  private finished = 0;
  /** Seconds that the net ran, as on a graphics card that keeps up. */
  private seconds = 0;
  /** Its steps per second at normal speed. */
  private pace = 0;
  /** The time of the pictures that were left out, in ms. */
  private skipped = 0;
  /** Pictures since the net rests. */
  private rested = 0;

  constructor(private readonly order: StageOrder) {
    const { fullPower, tiny, learned } = order;
    const { own, all } = KINDS.growing.plans(thisDevice(fullPower, tiny));
    // In the view a person takes a smaller colony when Full power is too much. Here nobody does.
    const usual = KINDS.growing.plans(thisDevice(false, tiny)).own;
    this.turn = learned ?? firstTurn(usual.agents);
    this.plan = all.find((p) => p.agents === this.turn.agents) ?? usual;
    this.all = all;
    this.usual = usual.agents;
    this.sizes = all.map((p) => p.agents).filter((n) => n <= own.agents);
  }

  /** Builds the net. After close() it stops without a word. Throws when this computer cannot have one. */
  async open(): Promise<void> {
    const { canvas, seed, palette, still, onfail, onlost } = this.order;
    const { device } = await initGpu();
    if (this.isClosed()) {
      device.destroy();
      return;
    }
    this.device = device;
    void device.lost.then(({ message, reason }) => {
      if (!this.isClosed()) onlost(new Error(`The nebula lost the graphics device (${message || reason})`));
    });
    device.addEventListener('uncapturederror', ({ error }) => {
      if (this.isClosed()) return;
      // Then the next net is a smaller one.
      if (error instanceof GPUOutOfMemoryError) this.slow = true;
      onfail(new Error(error.message));
    });
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('The canvas gives no WebGPU');
    this.context = context;
    context.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
    try {
      const { plan, nebula } = await makeNebula(device, this.plan, this.all, seed, (p) => this.size(p));
      if (this.isClosed()) return; // its memory went with the device
      if (plan !== this.plan) this.turn = { ...this.turn, agents: plan.agents, rest: this.turn.again }; // the memory was full
      this.plan = plan;
      this.net = globalThis.nebula = nebula;
      this.pace = nebula.pace;
      nebula.setPalette?.(palette);
      if (still) nebula.holdCamera?.();
      this.turn.soft.begin();
    } catch (err) {
      // A lost device can break the build: then `lost` above says so first, and the show closes this.
      await new Promise((done) => setTimeout(done));
      if (!this.isClosed()) throw err;
    }
  }

  /** It can close while open() waits. */
  private isClosed = () => this.closed;

  private size({ pixels }: KindPlan): [number, number] {
    const { clientWidth, clientHeight } = this.order.canvas;
    return pictureSize(clientWidth, clientHeight, devicePixelRatio, pixels, this.turn.soft.part);
  }

  /** Its time, in steps of the show. A graphics card that is behind has a slower net. */
  get step(): number {
    return PACE * this.seconds;
  }

  /** The first pictures are done. */
  get ready(): boolean {
    return this.finished >= FIRST_PICTURES;
  }

  /** A colony above the usual one that this computer does not carry: the show goes on at once. */
  get tooLarge(): boolean {
    return this.slow && this.plan.agents > this.usual;
  }

  /** What the next turn starts with. */
  get learned(): Learned {
    if (this.seconds === 0 && !this.slow) return this.turn; // nobody saw it
    return nextTurn(this.turn, this.slow, this.sizes, this.usual);
  }

  /** The next picture, `ms` after the last call. `rests`: the net stands still. */
  frame(ms: number, rests: boolean): void {
    const { net, device, context } = this;
    if (!net || !device || !context || this.isClosed()) return;
    if (!rests) this.skipped += ms;
    if (this.inFlight >= MOST_IN_FLIGHT) return;
    const { canvas } = this.order;
    const [w, h] = this.size(this.plan);
    if (canvas.width !== w || canvas.height !== h) {
      [canvas.width, canvas.height] = [w, h];
      net.resize(w, h);
      this.rested = 0;
    }
    this.rested = rests ? this.rested + 1 : 0;
    if (this.rested > SETTLE_PICTURES) return;
    const before = net.clock;
    try {
      // As in a film, the colony grows slowly until the camera flies in: that is the part to see. No step costs more.
      const slow = this.order.tiny ? 1 : paceAt(before, net.cells, 1, true) / this.pace;
      net.setSpeed(Math.min(1, slow));
      net.frame(this.skipped / 1000, context.getCurrentTexture().createView());
    } catch (err) {
      this.order.onfail(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    this.seconds += (net.clock - before) / net.pace;
    this.skipped = 0;
    this.inFlight++;
    const from = performance.now();
    const done = () => {
      this.inFlight--;
      this.finished++;
      if (rests || document.hidden || this.isClosed()) return;
      const now = performance.now();
      const news = this.turn.soft.picture(now, now - from, net.heavy);
      if (news === 'slow') this.slow = true;
      else if (news === 'well') this.slow = false;
    };
    device.queue.onSubmittedWorkDone().then(done, done);
  }

  /** Gives all memory back, also while open() still runs. */
  close(): void {
    this.closed = true;
    this.net?.destroy();
    this.context?.unconfigure();
    this.device?.destroy();
    if (this.net && globalThis.nebula === this.net) globalThis.nebula = undefined;
    this.net = this.context = this.device = undefined;
  }
}
