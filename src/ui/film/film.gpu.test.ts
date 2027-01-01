// The loop of an export on both backends (ADR 0123): the steps between its pictures, the state after it, and its ends.
// The encoder here is made up, so the tests run in a browser without H.264 too. One test runs the real encoder where
// there is one, and says which way it ran.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Engine } from '../../engine/engine';
import { WebGl2Backend } from '../../engine/gl/backend';
import type { Backend } from '../../engine/types';
import { WebGpuBackend } from '../../engine/webgpu';
import { defaultSettings } from '../../model/params';
import { canEncode, canEncodeSound, engineSource, lightOf, loudOf, makeFilm, SIZES, type FilmJob } from './film';
import type { Sink } from './mp4';
import { Composer, RATE, type Music } from './music';

const BACKENDS = {
  webgpu: (c: HTMLCanvasElement): Promise<Backend> => WebGpuBackend.create(c),
  webgl2: (c: HTMLCanvasElement): Promise<Backend> => Promise.resolve(WebGl2Backend.create(c)),
};

/** A file in memory. `failAt`: the write that fails, as on a full disk. */
class Memory implements Sink {
  parts: { position: number; data: Uint8Array<ArrayBuffer> }[] = [];
  state: 'open' | 'closed' | 'dropped' = 'open';
  constructor(private readonly failAt = Infinity) {}
  write(part: { position: number; data: Uint8Array<ArrayBuffer> }) {
    if (this.parts.length + 1 >= this.failAt) return Promise.reject(new DOMException('full', 'QuotaExceededError'));
    this.parts.push(part);
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  abort() {
    this.state = 'dropped';
    return Promise.resolve();
  }
  file(): Blob {
    const out = new Uint8Array(Math.max(...this.parts.map((p) => p.position + p.data.length)));
    for (const { position, data } of this.parts) out.set(data, position);
    return new Blob([out], { type: 'video/mp4' });
  }
}

/** An encoder that keeps the times of the pictures and gives four bytes for each. `failAt`: the picture that fails. */
function madeUp(failAt = Infinity) {
  const seen: { time: number; width: number; height: number; key: boolean }[] = [];
  class Encoder extends EventTarget {
    state = 'unconfigured';
    encodeQueueSize = 0;
    constructor(private readonly init: VideoEncoderInit) {
      super();
    }
    configure() {
      this.state = 'configured';
    }
    encode(picture: VideoFrame, options?: VideoEncoderEncodeOptions) {
      const { timestamp, displayWidth: width, displayHeight: height } = picture;
      if (seen.length + 1 >= failAt) {
        this.state = 'closed';
        this.init.error(new DOMException('made up', 'EncodingError'));
        return;
      }
      const type = options?.keyFrame ? 'key' : 'delta';
      const chunk = { type, timestamp, byteLength: 4, copyTo: (to: Uint8Array) => to.fill(seen.length) };
      const config = { codec: 'avc1.640034', description: Uint8Array.of(1, 100, 0, 52).buffer };
      seen.push({ time: timestamp, width, height, key: type === 'key' });
      this.init.output(chunk as unknown as EncodedVideoChunk, seen.length === 1 ? { decoderConfig: config } : {});
    }
    flush() {
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
    }
  }
  return { seen, Encoder: Encoder as unknown as typeof VideoEncoder };
}

/** An encoder of sound that keeps the samples. `failAt`: the part that fails. */
function madeUpSound(failAt = Infinity) {
  const parts: { time: number; left: Float32Array; right: Float32Array }[] = [];
  class Encoder {
    state = 'unconfigured';
    constructor(private readonly init: AudioEncoderInit) {}
    configure() {
      this.state = 'configured';
    }
    encode(part: AudioData) {
      if (parts.length + 1 >= failAt) {
        this.state = 'closed';
        this.init.error(new DOMException('made up', 'EncodingError'));
        return;
      }
      const [left, right] = [new Float32Array(part.numberOfFrames), new Float32Array(part.numberOfFrames)];
      part.copyTo(left, { planeIndex: 0 });
      part.copyTo(right, { planeIndex: 1 });
      parts.push({ time: part.timestamp, left, right });
      const chunk = { byteLength: 3, copyTo: (to: Uint8Array) => to.fill(9) };
      const config = { codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, description: Uint8Array.of(17, 144) };
      this.init.output(chunk as unknown as EncodedAudioChunk, parts.length === 1 ? { decoderConfig: config } : {});
    }
    flush() {
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
    }
  }
  return { parts, SoundEncoder: Encoder as unknown as typeof AudioEncoder };
}
/** One value at the left side and another at the right one. `failAt`: the picture under which it fails. */
const flat = (failAt = Infinity): Music => {
  let reads = 0;
  return {
    read: (n) =>
      ++reads >= failAt
        ? Promise.reject(new Error('made up'))
        : Promise.resolve([new Float32Array(n).fill(0.5), new Float32Array(n).fill(-0.25)]),
  };
};

const settings = () => ({ ...defaultSettings(), seed: 7, resolution: 128, density: 0.2, layout: 'center' as const });

/** An encoder that takes 3 ms for each picture. It counts the pictures that wait at most. */
function slow() {
  const most = { encoding: 0 };
  const { seen, Encoder: Quick } = madeUp();
  class Encoder extends (Quick as unknown as new (init: VideoEncoderInit) => EventTarget & VideoEncoder) {
    override encodeQueueSize = 0;
    private last = Promise.resolve();
    override encode(picture: VideoFrame, options?: VideoEncoderEncodeOptions) {
      most.encoding = Math.max(most.encoding, ++this.encodeQueueSize);
      const copy = picture.clone();
      this.last = this.last.then(async () => {
        await new Promise((done) => setTimeout(done, 3));
        super.encode(copy, options);
        copy.close();
        this.encodeQueueSize--;
        this.dispatchEvent(new Event('dequeue'));
      });
    }
    override flush() {
      return this.last;
    }
  }
  return { most, seen, Encoder: Encoder as unknown as typeof VideoEncoder };
}

describe.each(Object.keys(BACKENDS) as (keyof typeof BACKENDS)[])('a film on %s', (kind) => {
  let backend: Backend;
  let engine: Engine;
  const canvas = document.createElement('canvas');
  beforeAll(async () => {
    [canvas.width, canvas.height] = [400, 250];
    backend = await BACKENDS[kind](canvas);
    engine = await Engine.create(canvas, settings(), undefined, backend);
  }, 360_000);
  afterAll(() => {
    engine.destroy();
  });

  type Patch = Partial<FilmJob> & { engine?: Engine; steps?: number; fresh?: boolean };
  const job = ({ engine: e = engine, steps: each = 2, fresh = true, ...patch }: Patch = {}) => {
    const { seen, Encoder } = madeUp();
    const sink = new Memory();
    const steps: number[] = [];
    const all: FilmJob = {
      source: engineSource(e, each, fresh),
      size: SIZES.tiny,
      pictures: 12,
      sink,
      stopped: () => false,
      onpicture: () => {
        steps.push(engine.sim.step);
      },
      Encoder,
      ...patch,
    };
    return { all, seen, steps, sink };
  };

  it('has the same steps between all pictures, and leaves the run as the steps alone do', async () => {
    engine.frame(0, 9); // a film from the beginning starts the run again
    const { all, seen, steps, sink } = job();
    const film = await makeFilm(all);
    expect(film).toMatchObject({ end: 'whole', error: undefined, pictures: 12 });
    expect(steps).toEqual(Array.from({ length: 12 }, (_, i) => 2 * (i + 1)));
    expect(seen.map((p) => p.time)).toEqual(Array.from({ length: 12 }, (_, i) => Math.round((i * 1e6) / 60)));
    expect(new Set(seen.map((p) => `${p.width}x${p.height}`))).toEqual(new Set(['320x180']));
    expect(seen.map((p) => p.key).lastIndexOf(true)).toBe(0);
    expect(sink.state).toBe('closed');
    expect(sink.file().size).toBe(film.bytes);
    const filmed = await engine.sim.readTrail();

    engine.reset();
    await engine.prepared();
    for (let i = 0; i < 12; i++) engine.frame(i * 16, 2);
    expect(engine.sim.step).toBe(24);
    const alone = await engine.sim.readTrail();
    expect(filmed.some((v) => v > 0)).toBe(true);
    expect(filmed).toEqual(alone);
  });

  it('goes on from now, and gives the canvas and a moved view back', async () => {
    const from = engine.sim.step;
    engine.zoomAt(100, 80, 2);
    const view = structuredClone(engine.view);
    const { all, steps } = job({ fresh: false, pictures: 3, steps: 5 });
    await makeFilm(all);
    expect(steps).toEqual([from, from + 5, from + 10]);
    expect([canvas.width, canvas.height]).toEqual([400, 250]);
    expect(engine.view).toEqual(view);
    engine.fitView();
  });

  it('draws what lies over the simulation, with the time of the film', async () => {
    const times: number[] = [];
    const over = (ctx: OffscreenCanvasRenderingContext2D, ms: number) => {
      times.push(ms);
      expect([ctx.canvas.width, ctx.canvas.height]).toEqual([320, 180]);
      return Promise.resolve();
    };
    await makeFilm(job({ over, pictures: 3 }).all);
    expect(times).toEqual([0, 1000 / 60, 1000 / 60]);
  });

  it('fades in and out of black: each picture is darker by its share, with what lies over the simulation', async () => {
    const [before, after]: [ImageData[], ImageData[]] = [[], []];
    const { Encoder: Quick } = madeUp();
    class Encoder extends (Quick as unknown as new (init: VideoEncoderInit) => VideoEncoder) {
      override encode(picture: VideoFrame, options?: VideoEncoderEncodeOptions) {
        const ctx = new OffscreenCanvas(320, 180).getContext('2d');
        ctx?.drawImage(picture, 0, 0);
        if (ctx) after.push(ctx.getImageData(0, 0, 320, 180));
        super.encode(picture, options);
      }
    }
    const over = (ctx: OffscreenCanvasRenderingContext2D) => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(10, 10, 20, 20);
      before.push(ctx.getImageData(0, 0, 320, 180));
      return Promise.resolve();
    };
    const { all } = job({ fade: 'both', pictures: 9, over, Encoder: Encoder as typeof VideoEncoder });
    expect(await makeFilm(all)).toMatchObject({ end: 'whole', pictures: 9 });
    expect([before.length, after.length]).toEqual([9, 9]);
    for (const [i, { data }] of before.entries()) {
      const share = lightOf(i, 9, 'both');
      let worst = 0;
      for (const [k, v] of data.entries())
        if (k % 4 < 3) worst = Math.max(worst, Math.abs((after[i]?.data[k] ?? 0) - v * share));
      expect(worst, `picture ${i}`).toBeLessThanOrEqual(1.5);
    }
    expect(after[0]?.data.every((v, k) => v === (k % 4 === 3 ? 255 : 0))).toBe(true);
    expect(after[4]?.data[4 * (320 * 15 + 15)]).toBe(255);
  });

  it('puts as much music under each picture as it lasts, and lets it go out at the end', async () => {
    const { parts, SoundEncoder } = madeUpSound();
    const { all, seen, sink } = job({ music: flat(), SoundEncoder });
    const film = await makeFilm(all);
    expect(film).toMatchObject({ end: 'whole', error: undefined, pictures: 12 });
    expect(parts.map((p) => p.time)).toEqual(seen.map((p) => p.time));
    for (const [i, { left, right }] of parts.entries()) {
      expect([left.length, right.length]).toEqual([RATE / 60, RATE / 60]);
      expect(left[0], `picture ${i}`).toBeCloseTo(0.5 * loudOf(i, 12, 'none'), 5);
      expect(right[0], `picture ${i}`).toBeCloseTo(-0.25 * loudOf(i, 12, 'none'), 5);
      // No step from one picture to the next.
      const next = parts[i + 1]?.left[0] ?? 0;
      expect(Math.abs((left.at(-1) ?? 0) - next)).toBeLessThan(0.001);
    }
    expect(parts[0]?.left[0]).toBe(0.5);
    expect(parts.at(-1)?.left.at(-1)).toBeCloseTo(0, 5);
    expect(await sink.file().text()).toContain('mp4a');
    expect(sink.file().size).toBe(film.bytes);
  });

  it('keeps the film so far when the music or its encoder fails', async () => {
    const quiet = job({ music: flat(5), SoundEncoder: madeUpSound().SoundEncoder });
    expect(await makeFilm(quiet.all)).toMatchObject({ end: 'sound', pictures: 5 });
    expect(quiet.sink.state).toBe('closed');
    const broken = job({ music: flat(), SoundEncoder: madeUpSound(4).SoundEncoder });
    expect(await makeFilm(broken.all)).toMatchObject({ end: 'sound', pictures: 4 });
    expect(broken.sink.state).toBe('closed');
  });

  it('has a key picture every half second, and waits for a slow encoder', async () => {
    const { most, seen, Encoder } = slow();
    const { all } = job({ pictures: 65, steps: 1, Encoder });
    expect(await makeFilm(all)).toMatchObject({ end: 'whole', pictures: 65 });
    expect(seen.flatMap((p, i) => (p.key ? [i] : []))).toEqual([0, 30, 60]);
    // Four may wait, and one more comes before the loop looks.
    expect(most.encoding).toBeLessThanOrEqual(5);
  });

  it('waits for a slow disk', async () => {
    let [written, most] = [0, 0];
    const { seen, Encoder } = madeUp();
    class Disk extends Memory {
      override async write(part: Parameters<Memory['write']>[0]) {
        await new Promise((done) => setTimeout(done, 20));
        await super.write(part);
        written++;
      }
    }
    const onpicture = () => {
      most = Math.max(most, seen.length - written);
    };
    const { all } = job({ pictures: 24, steps: 1, Encoder, sink: new Disk(), onpicture });
    expect(await makeFilm(all)).toMatchObject({ end: 'whole', pictures: 24 });
    expect(most).toBeLessThanOrEqual(4);
  });

  it('puts no picture into the film before all of its parts are built', async () => {
    const draw = backend.draw.bind(backend);
    const since = performance.now();
    let missed = 0;
    // A driver that builds a program for 600 ms.
    backend.draw = (...args) => (performance.now() - since < 600 ? (missed++, 'none') : draw(...args));
    const whole: boolean[] = [];
    const over = () => {
      whole.push(engine.whole);
      return Promise.resolve();
    };
    try {
      expect(await makeFilm(job({ over, pictures: 3 }).all)).toMatchObject({ end: 'whole', pictures: 3 });
      expect(missed).toBeGreaterThan(1);
      expect(whole).toEqual([true, true, true]);

      backend.draw = () => 'none';
      const never = job({ patience: 50 });
      expect(await makeFilm(never.all)).toMatchObject({ end: 'picture', pictures: 0 });
      expect(never.sink.state).toBe('dropped');
    } finally {
      backend.draw = draw;
    }
  });

  it('waits while the tab is hidden, and goes on without a lost picture', async () => {
    let hidden = false;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    try {
      const { all, steps } = job({ pictures: 4 });
      const film = makeFilm({
        ...all,
        onpicture: (n, bytes) => {
          all.onpicture?.(n, bytes);
          if (n === 2) hidden = true;
        },
      });
      await expect.poll(() => steps.length, { timeout: 30_000 }).toBe(2);
      await new Promise((done) => setTimeout(done, 100));
      expect(steps).toEqual([2, 4]);
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(await film).toMatchObject({ end: 'whole', pictures: 4 });
      expect(steps).toEqual([2, 4, 6, 8]);
    } finally {
      Reflect.deleteProperty(document, 'hidden');
    }
  });

  it('keeps the film so far when the graphics device is lost', async () => {
    let lose: (message: string) => void = () => undefined;
    const { lost } = backend;
    Object.defineProperty(backend, 'lost', {
      configurable: true,
      value: new Promise<string>((done) => (lose = done)),
    });
    try {
      const { all, sink } = job({
        onpicture: (n) => {
          if (n === 5) lose('made up');
        },
      });
      const film = await makeFilm(all);
      expect(film.end).toBe('device');
      expect(film.pictures).toBeGreaterThanOrEqual(5);
      expect(film.pictures).toBeLessThan(12);
      expect(sink.state).toBe('closed');
    } finally {
      Object.defineProperty(backend, 'lost', { configurable: true, value: lost });
    }
  });

  it.each(['from the beginning', 'from now'])(
    'ends when the memory runs out before the first picture, %s',
    async (start) => {
      const small = document.createElement('canvas');
      [small.width, small.height] = [400, 250];
      const own = await BACKENDS[kind](small);
      const e = await Engine.create(small, { ...settings(), resolution: 256 }, undefined, own);
      try {
        e.frame(0, 9);
        const settle = e.settle.bind(e);
        const fails = () => {
          own.onOutOfMemory?.('made up');
          return settle();
        };
        e.settle = fails;
        const { all, seen, sink } = job({ engine: e, fresh: start === 'from the beginning' });
        // The engine goes on with a smaller grid: that is another run, and it is in no film.
        expect(await makeFilm(all)).toMatchObject({ end: 'memory', pictures: 0 });
        await e.prepared();
        expect([seen.length, sink.state]).toEqual([0, 'dropped']);
        // 256 × 160 before: the next smaller grid in the shape of the film.
        expect([e.sim.width, e.sim.height]).toEqual([256, 144]);

        // Without a smaller grid the engine starts no new run, and tells its caller.
        const told: unknown[] = [];
        const onError = (err: unknown) => {
          told.push(err);
        };
        e.onError = onError;
        expect(await makeFilm(job({ engine: e, fresh: start === 'from the beginning' }).all)).toMatchObject({
          end: 'memory',
          pictures: 0,
        });
        expect(told).toHaveLength(1);
        expect(e.onError).toBe(onError);
      } finally {
        e.destroy();
      }
    },
    120_000,
  );

  it('keeps the film so far after a stop and after an error of the encoder, and drops it after one of the disk', async () => {
    // By the pictures, not by the calls: while a part of a picture is still being built, the export asks more often.
    const stopped = job({ stopped: () => stopped.steps.length === 4 });
    expect(await makeFilm(stopped.all)).toMatchObject({ end: 'stopped', pictures: 4 });
    expect(stopped.sink.state).toBe('closed');

    const broken = job({ Encoder: madeUp(6).Encoder });
    expect(await makeFilm(broken.all)).toMatchObject({ end: 'encoder', pictures: 5 });
    expect(broken.sink.state).toBe('closed');

    const sink = new Memory(3);
    expect(await makeFilm(job({ sink }).all)).toMatchObject({ end: 'disk', pictures: 0, bytes: 0 });
    expect(sink.state).toBe('dropped');
    expect([canvas.width, canvas.height]).toEqual([400, 250]);
  });

  it('makes a file whose music the browser plays, where it has both encoders', async () => {
    const real = (await canEncode(SIZES.tiny)) && (await canEncodeSound());
    console.info(`music on ${kind}: ${real ? 'the real encoders ran' : 'no AAC encoder here'}`);
    if (!real) return;
    const { all, sink } = job({ Encoder: undefined, pictures: 120, steps: 1, music: new Composer('calm', 1) });
    expect(await makeFilm(all)).toMatchObject({ end: 'whole', pictures: 120 });
    const heard = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await sink.file().arrayBuffer());
    expect(heard.numberOfChannels).toBe(2);
    expect(heard.duration).toBeGreaterThan(1.95);
    expect(heard.duration).toBeLessThan(2.15);
    expect(heard.getChannelData(0).reduce((most, v) => Math.max(most, Math.abs(v)), 0)).toBeGreaterThan(0.02);
  });

  it('makes a file that the browser plays, where it has an encoder', async () => {
    const real = await canEncode(SIZES.tiny);
    console.info(
      `film on ${kind}: ${real ? 'the real encoder ran' : 'no H.264 encoder here, only the made-up one ran'}`,
    );
    if (!real) return;
    const { all, sink } = job({ Encoder: undefined });
    expect(await makeFilm(all)).toMatchObject({ end: 'whole', pictures: 12 });
    const video = document.createElement('video');
    video.muted = true;
    video.src = URL.createObjectURL(sink.file());
    await new Promise((done, fail) => {
      video.onloadeddata = done;
      video.onerror = () => {
        fail(new Error(video.error?.message));
      };
    });
    expect([video.videoWidth, video.videoHeight]).toEqual([320, 180]);
    expect(video.duration).toBeCloseTo(12 / 60, 3);
    // The first picture shows the slime already, not the empty ground of step 0. The seek waits until it is there.
    video.currentTime = 0.5 / 60;
    await new Promise((done) => {
      video.onseeked = done;
    });
    // The end of the seek can come before the decoder hands the picture over, and the canvas then stays empty (a slow runner of CI).
    const ctx = new OffscreenCanvas(320, 180).getContext('2d');
    await vi.waitFor(
      () => {
        ctx?.drawImage(video, 0, 0);
        const light = ctx
          ?.getImageData(0, 0, 320, 180)
          .data.reduce((most, v, i) => (i % 4 === 0 ? Math.max(most, v) : most), 0);
        expect(light).toBeGreaterThan(100);
      },
      { timeout: 5_000 },
    );
    URL.revokeObjectURL(video.src);
  });
});
