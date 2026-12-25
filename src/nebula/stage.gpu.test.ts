// The growing net in the show without end (ADR 0130), without the page around it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstTurn, REST, type Softness } from './late';
import { OutOfMemoryError } from '../engine/gpu';
import { KINDS, type KindPlan } from './kinds';
import type { RimNebula } from './rim/rim';
import { Stage, type StageOrder } from './stage';

const tiny = KINDS.growing.plans({ budget: 2 ** 30, touch: false, fullPower: false, tiny: true }).own;
const plan = (agents: number): KindPlan => ({ ...tiny, agents });

/** The devices of a test, and whether each one lives. */
const devices: { device: GPUDevice; lives: boolean }[] = [];
const ask = Reflect.get(GPUAdapter.prototype, 'requestDevice');
GPUAdapter.prototype.requestDevice = async function (o) {
  const entry = { device: await ask.call(this, o), lives: true };
  void entry.device.lost.then(() => (entry.lives = false));
  devices.push(entry);
  return entry.device;
};

function order(more: Partial<StageOrder> = {}) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { width: '96px', height: '64px' });
  document.body.append(canvas);
  const said: string[] = [];
  const o: StageOrder = {
    canvas,
    seed: 9,
    palette: 'ember',
    fullPower: false,
    still: false,
    tiny: true,
    learned: undefined,
    onfail: (err) => said.push(`fail ${err.message}`),
    onlost: (err) => said.push(`lost ${err.message}`),
    ...more,
  };
  return { o, canvas, said };
}
/** A colony of 64 cells per side begins with so many steps for one of the show: it is small, and it starts slowly. */
const SLOW = (0.45 * 64) / 224;
const picture = () => new Promise(requestAnimationFrame);
const core = () => globalThis.nebula?.core as RimNebula;
/** Draws until `ok`, some hundred pictures at most. */
async function draw(stage: Stage, ms: number, rests: boolean, ok: () => boolean) {
  for (let k = 0; !ok(); k++) {
    if (k > 400) throw new Error('It never comes.');
    stage.frame(ms, rests);
    await picture();
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  devices.length = 0;
  document.body.replaceChildren();
});

// Without the name of the backend, as film.gpu.test.ts.
describe('the net in the show', { timeout: 300_000 }, () => {
  it('stands still until its first pictures are done, grows slowly at first, and frees its device', async () => {
    vi.spyOn(KINDS.growing, 'plans').mockReturnValue({ own: tiny, choices: [], all: [tiny] });
    const { o, canvas, said } = order({ tiny: false });
    const stage = new Stage(o);
    expect([stage.ready, stage.step]).toEqual([false, 0]);
    await stage.open();
    const [first, { runs }] = [core().now, core()];
    await draw(stage, 100, true, () => stage.ready);
    expect([stage.step, core().now]).toEqual([0, first]);
    expect(runs).toBe(1);
    // The colors, and the size of the live view.
    expect(core().settings.look.colors[0]).toEqual([0.2, 0.015, 0.1]);
    expect([canvas.width, canvas.height]).toEqual([96, 64].map((v) => v * devicePixelRatio));
    // A picture brings at most one and a half steps of the net, however late it is.
    let step = 0;
    while (stage.step < 30) {
      stage.frame(1000, false);
      expect(stage.step - step).toBeLessThan(1.5 / SLOW + 0.1);
      ({ step } = stage);
      await picture();
    }
    expect((core().now - first) / stage.step).toBeCloseTo(SLOW, 2);
    // The window changes.
    canvas.style.width = '48px';
    await draw(stage, 0, false, () => canvas.width === 48 * devicePixelRatio);
    expect(said).toEqual([]);
    stage.close();
    await expect.poll(() => devices.map((d) => d.lives)).toEqual([false]);
    expect(globalThis.nebula).toBeUndefined();
    stage.frame(100, false); // the last picture of the page can come late
    expect(said).toEqual([]);
  });

  it('closes while it opens, and without a word', async () => {
    const { o, said } = order();
    const early = new Stage(o);
    const opened = early.open();
    early.close();
    await opened;
    // The second one has begun to build.
    let builds = false;
    const own = {
      ...tiny,
      create: (...args: Parameters<KindPlan['create']>) => ((builds = true), tiny.create(...args)),
    };
    vi.spyOn(KINDS.growing, 'plans').mockReturnValue({ own, choices: [], all: [own] });
    const late = new Stage(order().o);
    const building = late.open();
    await expect.poll(() => builds).toBe(true);
    late.close();
    await building;
    await expect.poll(() => devices.map((d) => d.lives)).toEqual([false, false]);
    expect(globalThis.nebula).toBeUndefined();
    expect(said).toEqual([]);
  });

  it('stays outside with a camera that rests, and takes a smaller colony after a slow turn or a full memory', async () => {
    const all = [plan(3000), plan(2000), plan(1000)];
    const [, middle] = all;
    vi.spyOn(KINDS.growing, 'plans').mockImplementation(() => ({
      // New objects each time, as from the real plans.
      own: plan(3000),
      choices: [],
      all: all.map((p) => ({ ...p })),
    }));
    let news: 'slow' | 'well' = 'slow';
    const soft = { part: 1, begin: () => undefined, picture: () => news } as unknown as Softness;
    const { o, said } = order({ still: true, learned: { ...firstTurn(3000), soft } });
    const stage = new Stage(o);
    await stage.open();
    expect(core().camera.speed).toBe(0);
    expect(stage.learned.agents).toBe(3000);
    await draw(stage, 10, true, () => stage.ready);
    expect(stage.learned.agents).toBe(3000); // no picture counts before the first one that shows
    await draw(stage, 10, false, () => stage.learned.agents === 2000);
    news = 'well';
    await draw(stage, 10, false, () => stage.learned.agents === 3000);
    // The news that the memory is full.
    const full = new GPUUncapturedErrorEvent('uncapturederror', { error: new GPUOutOfMemoryError('full') });
    devices[0]?.device.dispatchEvent(full);
    expect(said).toEqual(['fail full']);
    const { learned } = stage;
    expect(learned).toMatchObject({ agents: 2000, rest: REST });
    expect(stage.tooLarge).toBe(false); // the usual one plays to its end
    stage.close();

    const next = new Stage({ ...order().o, learned });
    expect(next.learned.agents).toBe(2000);
    // This one does not fit any more, so the next smaller one comes. Then the device is lost.
    if (middle) middle.create = () => Promise.reject(new OutOfMemoryError('full'));
    const lost = order({ learned });
    const last = new Stage(lost.o);
    await last.open();
    expect(last.learned).toMatchObject({ agents: 1000, rest: 2 * REST });
    devices.at(-1)?.device.destroy();
    await expect.poll(() => lost.said.length).toBe(1);
    expect(lost.said[0]).toMatch(/^lost The nebula lost the graphics device/);
    last.close();
  });

  it('starts with the usual colony also with full power, and gives a larger one up at once when it is slow', async () => {
    const all = [plan(3000), plan(2000), plan(1000)];
    const plans = vi
      .spyOn(KINDS.growing, 'plans')
      .mockImplementation(({ fullPower }) => ({ own: plan(fullPower ? 3000 : 2000), choices: [], all }));
    let news: 'slow' | 'well' = 'well';
    const soft = { part: 1, room: 5, begin: () => undefined, picture: () => news } as unknown as Softness;
    const first = new Stage(order({ fullPower: true, learned: undefined }).o);
    expect(plans).toHaveBeenCalledTimes(2);
    expect(first.learned.agents).toBe(2000);
    // The quick turn before found room for more.
    const learned = { ...firstTurn(2000), soft };
    /** The colony after a turn that went well. */
    const after = async (fullPower: boolean) => {
      const quick = new Stage(order({ fullPower, learned }).o);
      await quick.open();
      expect(quick.learned).toBe(learned); // no turn yet
      await draw(quick, 10, false, () => quick.step > 0);
      quick.close();
      return quick.learned.agents;
    };
    expect(await after(false)).toBe(2000);
    const agents = await after(true);
    expect(agents).toBe(3000);
    const stage = new Stage(order({ fullPower: true, learned: { ...firstTurn(agents), soft } }).o);
    await stage.open();
    await draw(stage, 10, true, () => stage.ready);
    expect(stage.tooLarge).toBe(false);
    news = 'slow';
    await draw(stage, 10, false, () => stage.tooLarge);
    expect(stage.learned).toMatchObject({ agents: 2000, rest: REST });
    stage.close();
  });

  it('draws no more pictures after a while of rest, until it goes on', async () => {
    const { o } = order();
    const stage = new Stage(o);
    await stage.open();
    let pictures = 0;
    if (globalThis.nebula) globalThis.nebula.frame = () => pictures++;
    for (let k = 0; k < 200; k++) {
      stage.frame(0, true);
      await devices[0]?.device.queue.onSubmittedWorkDone();
    }
    expect(pictures).toBe(90);
    stage.frame(10, false);
    expect(pictures).toBe(91);
    stage.close();
  });
});
