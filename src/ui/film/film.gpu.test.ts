// The loop of an export on both backends (ADR 0123): the steps between its pictures, the state after it, and its ends.
// The encoder here is made up, so the tests run in a browser without H.264 too. One test runs the real encoder where
// there is one, and says which way it ran.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Engine } from '../../engine/engine';
import { WebGl2Backend } from '../../engine/gl/backend';
import type { Backend } from '../../engine/types';
import { WebGpuBackend } from '../../engine/webgpu';
import { defaultSettings } from '../../model/params';
import { canEncode, makeFilm, SIZES, type FilmJob } from './film';
import type { Sink } from './mp4';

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

const settings = () => ({ ...defaultSettings(), seed: 7, resolution: 128, density: 0.2, layout: 'center' as const });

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

  const job = (patch: Partial<FilmJob> = {}) => {
    const { seen, Encoder } = madeUp();
    const sink = new Memory();
    const steps: number[] = [];
    const all: FilmJob = {
      engine,
      size: SIZES.tiny,
      pictures: 12,
      steps: 2,
      fresh: true,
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

  it('keeps the film so far after a stop and after an error of the encoder, and drops it after one of the disk', async () => {
    let n = 0;
    const stopped = job({ stopped: () => n++ === 4 });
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
    const ctx = new OffscreenCanvas(320, 180).getContext('2d');
    ctx?.drawImage(video, 0, 0);
    const light = ctx
      ?.getImageData(0, 0, 320, 180)
      .data.reduce((most, v, i) => (i % 4 === 0 ? Math.max(most, v) : most), 0);
    expect(light).toBeGreaterThan(100);
    URL.revokeObjectURL(video.src);
  });
});
