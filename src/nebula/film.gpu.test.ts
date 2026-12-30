// The pictures of the film of a nebula (ADR 0129), through the loop of the export with a made-up encoder.
import { expect, it, describe } from 'vitest';
import { at } from '../engine/at';
import { makeFilm, SIZES, type FilmJob } from '../ui/film/film';
import { nebulaSource, probe, samplesOf } from './film';
import { KINDS } from './kinds';
import { readable } from './rim/test-device';

const SMALL = { ...SIZES.tiny, width: 96, height: 64 };
const plan = KINDS.growing.plans({ budget: 2 ** 30, touch: false, fullPower: false, tiny: true }).own;

/** The pixels of a canvas or of a picture of a film. */
function pixels(from: CanvasImageSource) {
  const ctx = new OffscreenCanvas(SMALL.width, SMALL.height).getContext('2d');
  ctx?.drawImage(from, 0, 0);
  return Array.from(ctx?.getImageData(0, 0, SMALL.width, SMALL.height).data ?? []);
}

// 23 s with software graphics on a fast computer; a slow runner of CI needs eight times that.
// Without the name of the backend: that part of CI is full (ADR 0061, ADR 0129).
describe('the film of a nebula', { timeout: 300_000 }, () => {
  it('has the pictures of its seed, of a new colony and from now, and ends when the memory is too small', async () => {
    const { device, errors, live } = await readable();
    const format = navigator.gpu.getPreferredCanvasFormat();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgpu');
    if (!context) throw new Error('no canvas');
    context.configure({ device, format, alphaMode: 'opaque' });

    const film = async (o: Partial<Parameters<typeof nebulaSource>[0]>, times: number[]) => {
      const seen: number[][] = [];
      let dropped = false;
      class Encoder extends EventTarget {
        state = 'unconfigured';
        encodeQueueSize = 0;
        constructor(private readonly init: VideoEncoderInit) {
          super();
        }
        configure() {
          this.state = 'configured';
        }
        encode(picture: VideoFrame) {
          seen.push(pixels(picture));
          const chunk = { type: 'key', timestamp: picture.timestamp, byteLength: 4, copyTo: () => undefined };
          const description = Uint8Array.of(1, 100, 0, 52).buffer;
          this.init.output(chunk as unknown as EncodedVideoChunk, {
            decoderConfig: { codec: 'avc1.640034', description },
          });
        }
        flush = () => Promise.resolve();
        close() {
          this.state = 'closed';
        }
      }
      const job: FilmJob = {
        source: nebulaSource({ device, canvas, context, plan, seed: 3, palette: 'moss', speed: 1, times, ...o }),
        size: SMALL,
        pictures: times.length,
        sink: {
          write: () => Promise.resolve(),
          close: () => Promise.resolve(),
          abort: () => {
            dropped = true;
            return Promise.resolve();
          },
        },
        stopped: () => false,
        Encoder: Encoder as unknown as typeof VideoEncoder,
      };
      const { end, pictures } = await makeFilm(job);
      return { end, pictures, dropped, seen, size: [canvas.width, canvas.height] };
    };

    // The same steps without the loop, on the same canvas.
    const page = await plan.create(device, format, 3);
    page.setPalette?.('moss');
    [canvas.width, canvas.height] = [SMALL.width, SMALL.height];
    const draw = (on: number) => {
      const [w, h] = [SMALL.width, SMALL.height];
      page.picture(context.getCurrentTexture().createView(), w, h, samplesOf('growing', SMALL), on);
      return pixels(canvas);
    };
    const steps = [6, 6.5, 9, 11.5];
    const alone = steps.map((step, i) => draw(i === 0 ? 0 : step - at(steps, i - 1)));
    expect(new Set(alone.map((p) => p.join())).size).toBe(4);
    // Then a hand turns the nebula of the page: that has no part in the film of a new colony.
    page.camera.key('ArrowLeft');
    page.resize(SMALL.width, SMALL.height);
    page.frame(0.1, context.getCurrentTexture().createView(), true);
    const turned = draw(0);
    expect(turned).not.toEqual(alone[3]);
    page.endFilm();
    const before = live.size;

    // The card measures this computer. Too little memory for that is no error of the view.
    expect(await probe(device, page, SMALL)).toBeGreaterThan(0);
    expect(await probe(device, page, { width: 1e5, height: 1e5 })).toBeUndefined();
    expect(live.size).toBe(before);

    // The film goes on in a hidden tab.
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try {
      const fresh = await film({}, steps);
      expect({ ...fresh, seen: 0 }).toEqual({ end: 'whole', pictures: 4, dropped: false, seen: 0, size: [96, 64] });
      for (const [i, picture] of fresh.seen.entries()) expect(picture, `picture ${i}`).toEqual(alone[i]);
    } finally {
      Reflect.deleteProperty(document, 'hidden');
    }
    // It gave its memory back, and the page keeps its own.
    expect(live.size).toBe(before);

    // From now: at the step of the page, as the hand turned it.
    const now = await film({ running: page }, [11.5, 12.5]);
    expect([now.end, now.pictures, page.clock]).toEqual(['whole', 2, 12.5]);
    expect(now.seen[0]).toEqual(turned);
    expect(live.size).toBe(before);

    // Too little memory for the pictures: the colony is there, and the second question about errors is that of the pictures.
    const pop = device.popErrorScope.bind(device);
    let asked = 0;
    device.popErrorScope = async () => {
      const error = await pop();
      return ++asked === 2 ? new GPUOutOfMemoryError('made up') : error;
    };
    const full = await film({}, steps);
    expect({ ...full, size: 0 }).toEqual({ end: 'memory', pictures: 0, dropped: true, seen: [], size: 0 });

    expect(live.size).toBe(before);
    page.destroy();

    // The star web goes the same way, and also gives nearly the same film twice.
    device.popErrorScope = pop;
    const web = KINDS.stars.plans({ budget: 2 ** 30, touch: false, fullPower: false, tiny: true }).own;
    const [once, again] = [
      await film({ plan: web }, [0, 1 / 60, 2 / 60]),
      await film({ plan: web }, [0, 1 / 60, 2 / 60]),
    ];
    expect([once.end, new Set(once.seen.map((p) => p.join())).size]).toEqual(['whole', 3]);
    // Its threads add up light in an order that the graphics card chooses: the last digit can differ.
    const apart = (other: number[][]) =>
      once.seen.flatMap((p, i) => p.map((v, k) => Math.abs(v - at(at(other, i), k)))).reduce((a, b) => Math.max(a, b));
    expect(apart(again.seen)).toBeLessThanOrEqual(3);
    // Twice the speed shows another film.
    const quick = await film({ plan: web, speed: 2 }, [0, 1 / 60, 2 / 60]);
    expect(apart(quick.seen)).toBeGreaterThan(10);
    // Its clock goes on once for each picture, not for each of the samples.
    const stars = await web.create(device, format, 3);
    await film({ plan: web, running: stars }, [0, 1 / 60, 2 / 60]);
    expect(stars.clock).toBeCloseTo(2 / 60);
    stars.destroy();
    expect(errors).toEqual([]);
    device.destroy();
  });
});
