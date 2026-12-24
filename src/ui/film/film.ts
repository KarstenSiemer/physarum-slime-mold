// The export of a film (ADR 0123): picture by picture, each with the same number of steps, however long it takes. Without
// Svelte: the card (VideoCard.svelte) shows it, and tests run it with a made-up encoder.
import type { Engine } from '../../engine/engine';
import { Mp4Writer, type Sink } from './mp4';

export const FPS = 60;
/** H.264 High, level 5.2: the largest pictures at 60 per second that most players take. */
export const CODEC = 'avc1.640034';
/** A picture that needs no other one, every half second, as YouTube asks. */
const KEY_EVERY = FPS / 2;
/** Pictures that wait in the encoder, or on their way to the disk, at most: the memory stays flat. */
const MOST_WAITING = 4;
/** How often one picture is drawn again while a part of it is still being built. */
const TRIES = 20;

/** `rate` in bits per second. YouTube asks for 53 to 68 Mb/s at 4K and 12 at 1080p, and encodes every film again. */
export interface Size {
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly rate: number;
  /** In the name of the file. */
  readonly file: string;
  /** What the card calls it in a sentence, and its shape. */
  readonly short: string;
  readonly shape: string;
}
export const SIZES = {
  uhd: {
    label: '4K for YouTube',
    width: 3840,
    height: 2160,
    rate: 120e6,
    file: '2160p60',
    short: '4K',
    shape: '16:9',
  },
  hd: { label: 'Full HD', width: 1920, height: 1080, rate: 40e6, file: '1080p60', short: 'Full HD', shape: '16:9' },
  shorts: {
    label: 'Upright for Shorts',
    width: 1080,
    height: 1920,
    rate: 40e6,
    file: 'upright-1080x1920p60',
    short: 'this size',
    shape: '9:16',
  },
  square: {
    label: 'Square',
    width: 2160,
    height: 2160,
    rate: 70e6,
    file: 'square-2160x2160p60',
    short: 'this size',
    shape: '1:1',
  },
  /** For tests (`?film=tiny`). */
  tiny: { label: 'Tiny', width: 320, height: 180, rate: 2e6, file: 'tiny', short: 'this size', shape: '16:9' },
} as const satisfies Record<string, Size>;
export type SizeId = keyof typeof SIZES;

export const sizeText = ({ label, width, height }: Size) => `${label}, ${width} × ${height}`;

export const encoderConfig = ({ width, height, rate }: Size): VideoEncoderConfig => ({
  codec: CODEC,
  width,
  height,
  bitrate: rate,
  framerate: FPS,
  latencyMode: 'quality',
  avc: { format: 'avc' },
});

/** Whether this browser has an encoder for films of this size. */
export async function canEncode(size: Size): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  return VideoEncoder.isConfigSupported(encoderConfig(size)).then(
    ({ supported }) => supported === true,
    () => false,
  );
}

/**
 * The steps of a film. From now, the first picture shows the run as it is. From the beginning, it comes after its first
 * steps: at step 0 no trail lies yet, and the film would open with an empty picture.
 */
export const stepsOf = (pictures: number, steps: number, fresh: boolean) =>
  Math.max(0, fresh ? pictures : pictures - 1) * steps;
export const bytesOf = (pictures: number, { rate }: Size) => (pictures / FPS) * (rate / 8);

export function bytesText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  return bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.ceil(bytes / 1e3)} KB`;
}

/** A time that is left: a guess, so no exact number of seconds. */
export function timeText(seconds: number): string {
  if (seconds < 10) return 'a few seconds';
  if (seconds < 55) return `about ${Math.round(seconds / 10) * 10} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? 'about a minute' : `about ${minutes} minutes`;
}

/** The largest box of the shape of a film in a room of `w` × `h`. */
export function fitBox(w: number, h: number, { width, height }: Size): [number, number] {
  const k = Math.min(w / width, h / height);
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
}

/** From this many cells of the grid for each pixel of the film on, the threads look sharp. 3,072 cells in 4K are 0.8. */
export const SHARP = 0.795;

/** Why a film ended: at its length, by the button, or by an error. */
export type End = 'whole' | 'stopped' | 'device' | 'memory' | 'encoder' | 'disk';

export interface FilmJob {
  engine: Engine;
  size: Size;
  pictures: number;
  /** Steps of the simulation between two pictures. */
  steps: number;
  /** Start the run again, with its seed and its drawing. */
  fresh: boolean;
  sink: Sink;
  /** Draws what lies over the simulation. `ms`: the time of the film since the last picture. */
  over?: ((ctx: OffscreenCanvasRenderingContext2D, ms: number) => Promise<void>) | undefined;
  stopped: () => boolean;
  onpicture?: ((pictures: number, bytes: number) => void) | undefined;
  /** Another encoder, for tests. */
  Encoder?: typeof VideoEncoder | undefined;
}

export interface Film {
  end: End;
  /** The error behind the end, for the console. */
  error: unknown;
  /** Pictures in the file; 0: there is no file. */
  pictures: number;
  bytes: number;
}

/** Resolves when the tab shows: a hidden tab may give no picture of its canvas. */
async function visible() {
  while (document.hidden)
    await new Promise((done) => {
      document.addEventListener('visibilitychange', done, { once: true });
    });
}

/**
 * Makes a film of the run and writes it to `sink`. The caller stops the frame loop before and starts it again after. The
 * canvas has the size of the film meanwhile and shows its pictures; its size and the view come back at the end. The
 * film shows what the canvas shows: the cells along its short side stay.
 */
export async function makeFilm(job: FilmJob): Promise<Film> {
  const { engine: e, size, steps, over } = job;
  const { canvas } = e;
  const before = { width: canvas.width, height: canvas.height };
  const view = { center: [...e.view.center] as [number, number], scale: e.view.scale };
  const [width, height] = [size.width, size.height];
  [canvas.width, canvas.height] = [width, height];
  e.resized(before.width, before.height);
  try {
    return await run(job, over && new OffscreenCanvas(width, height).getContext('2d'));
  } finally {
    [canvas.width, canvas.height] = [before.width, before.height];
    // A fitted view fits again and stays one; the user's own comes back as it was.
    e.resized(width, height);
    if (!e.untouched) e.view = view;
  }

  async function run(j: FilmJob, ctx: OffscreenCanvasRenderingContext2D | null | undefined): Promise<Film> {
    const { Encoder = VideoEncoder } = j;
    const writer = new Mp4Writer(j.sink, { width, height, fps: FPS, pictures: j.pictures });
    const film: Film = { end: 'whole', error: undefined, pictures: 0, bytes: 0 };
    /** Resolves at the first error: nothing waits longer than that. */
    let broke: () => void = () => undefined;
    const broken = new Promise<void>((done) => (broke = done));
    const fail = (why: End) => (err: unknown) => {
      if (film.end !== 'whole') return;
      [film.end, film.error] = [why, err];
      broke();
    };
    const fine = () => film.end === 'whole';
    void e.backend.lost.then(fail('device'));

    /** The writes, one after the other, and how many of them are still on their way. */
    let [writes, waiting] = [Promise.resolve(), 0];
    const encoder = new Encoder({
      output: (chunk, meta) => {
        waiting++;
        writes = writes
          .then(() => (film.end === 'disk' ? undefined : writer.add(chunk, meta)))
          .catch(fail('disk'))
          .finally(() => waiting--);
      },
      error: fail('encoder'),
    });

    const whole = () => e.backend.prepare?.(e.sim, e.settings, e.view, true);
    try {
      encoder.configure(encoderConfig(size));
      if (j.fresh) e.reset();
      await Promise.race([e.prepared(), broken]);
      // The first picture of a new run shows its first trail (stepsOf()), and the levels are measured on that.
      if (j.fresh) e.frame(performance.now(), steps);
      // Else the first pictures are empty, and too dark or too bright.
      await Promise.race([whole(), broken]);
      await Promise.race([e.settle(), broken]);
    } catch (err) {
      fail('encoder')(err);
    }
    const start = e.restarts;
    for (let i = 0; i < j.pictures && fine(); i++) {
      if (j.stopped()) {
        film.end = 'stopped';
        break;
      }
      await visible();
      const ms = i === 0 ? 0 : 1000 / FPS;
      try {
        e.invalidate();
        e.frame(performance.now(), i === 0 ? 0 : steps);
        // A part of the picture can still be being built, such as the pass of a rule that has just begun.
        for (let n = 0; !e.whole && n < TRIES && fine(); n++) {
          await Promise.race([whole(), broken]);
          await Promise.race([e.sim.finish(), broken]);
          e.invalidate();
          e.frame(performance.now(), 0);
        }
        // The engine made a new simulation on a smaller grid: that is another run.
        if (e.busy || e.restarts !== start) {
          fail('memory')(new Error('The graphics card ran out of memory.'));
          break;
        }
        // In the task of the draw: later the canvas can be empty.
        if (ctx) ctx.drawImage(canvas, 0, 0);
        if (ctx && over) await Promise.race([over(ctx, ms), broken]);
        if (!fine()) break;
        const picture = new VideoFrame(ctx ? ctx.canvas : canvas, {
          timestamp: Math.round((i * 1e6) / FPS),
          duration: Math.round(1e6 / FPS),
        });
        encoder.encode(picture, { keyFrame: i % KEY_EVERY === 0 });
        picture.close();
        await Promise.race([e.sim.finish(), broken]);
        // The levels of the next picture are those of this one in every export of this run.
        await Promise.race([e.backend.measurement, broken]);
      } catch (err) {
        fail('encoder')(err);
        break;
      }
      while (encoder.encodeQueueSize > MOST_WAITING && fine())
        await Promise.race([
          new Promise((done) => {
            encoder.addEventListener('dequeue', done, { once: true });
          }),
          broken,
        ]);
      while (waiting > MOST_WAITING && fine()) await writes;
      j.onpicture?.(i + 1, writer.bytes);
    }

    // An error of the encoder closes it; what came before it is in the file.
    if (encoder.state === 'configured') await encoder.flush().catch(fail('encoder'));
    await writes;
    if (encoder.state !== 'closed') encoder.close();
    // A stream that failed once writes nothing more: the browser drops the whole file.
    if (writer.pictures > 0 && film.end !== 'disk')
      try {
        [film.bytes, film.pictures] = [await writer.finish(), writer.pictures];
        return film;
      } catch (err) {
        [film.end, film.error, film.bytes] = ['disk', err, 0];
      }
    await j.sink.abort?.().catch(() => undefined);
    return film;
  }
}
