// The export of a film (ADR 0123): picture by picture, each with the same number of steps, however long it takes. Without
// Svelte: the card (VideoCard.svelte) shows it, and tests run it with a made-up encoder.
import type { Engine } from '../../engine/engine';
import { OutOfMemoryError } from '../../engine/gpu';
import { Mp4Writer, type Sink } from './mp4';

export const FPS = 60;
/** H.264 High, level 5.2: the largest pictures at 60 per second that most players take. */
export const CODEC = 'avc1.640034';
/** A picture that needs no other one, every half second, as YouTube asks. */
const KEY_EVERY = FPS / 2;
/** Pictures that wait in the encoder, or on their way to the disk, at most: the memory stays flat. */
const MOST_WAITING = 4;
/** How long a film waits for a part of the picture that is still being built, in ms. Some drivers build for seconds. */
const PATIENCE = 60_000;
/** A time between two looks at a build, in ms. */
const LOOK = 10;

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

/** The long side of the page that the layers of a film are laid out on, in CSS pixels. */
const PAGE = 1280;
/**
 * The size of that page. The lines and the texts over the picture have their usual sizes on it, and it is scaled to the
 * frame and to the film: so they have the same share of the film in every window.
 */
export function filmPage({ width, height }: Pick<Size, 'width' | 'height'>): [number, number] {
  const k = PAGE / Math.max(width, height);
  return [width * k, height * k];
}

/** The largest box of the shape of a film in a room of `w` × `h`. */
export function fitBox(w: number, h: number, { width, height }: Size): [number, number] {
  const k = Math.min(w / width, h / height);
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))];
}

/** From this many cells of the grid for each pixel of the film on, the threads look sharp. 3,072 cells in 4K are 0.8. */
export const SHARP = 0.795;

/** With a fade, a film comes out of black and goes back into it in this many pictures: 2.5 s. */
export const FADE_PICTURES = 2.5 * FPS;

/**
 * The part of the light that picture `i` of `of` keeps. With a fade the first and the last picture are black, so a player
 * that starts the film again shows no hard cut. A film shorter than two fades gets shorter ones.
 */
export function lightOf(i: number, of: number, fade: boolean): number {
  const way = Math.min(FADE_PICTURES, (of - 1) / 2);
  if (!fade || way <= 0) return 1;
  const t = Math.min(1, i / way, (of - 1 - i) / way);
  return t * t * (3 - 2 * t);
}

/** Why a film ended: at its length, by the button, or by an error. `picture`: a part of the picture was never built. */
export type End = 'whole' | 'stopped' | 'device' | 'memory' | 'picture' | 'encoder' | 'disk';

export interface FilmJob {
  engine: Engine;
  size: Size;
  pictures: number;
  /** Steps of the simulation between two pictures. */
  steps: number;
  /** Start the run again, with its seed and its drawing. */
  fresh: boolean;
  sink: Sink;
  /** The film comes out of black and goes back into it (lightOf()). */
  fade?: boolean | undefined;
  /** Draws what lies over the simulation. `ms`: the time of the film since the last picture. */
  over?: ((ctx: OffscreenCanvasRenderingContext2D, ms: number) => Promise<void>) | undefined;
  stopped: () => boolean;
  onpicture?: ((pictures: number, bytes: number) => void) | undefined;
  /** Another encoder and another wait than PATIENCE, for tests. */
  Encoder?: typeof VideoEncoder | undefined;
  patience?: number | undefined;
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
  const { engine: e, size, steps, over, fade = false } = job;
  const { canvas, onError } = e;
  // A simulation that is being built takes the shape of the window, not that of the film.
  await Promise.race([e.prepared(), e.backend.lost]).catch(() => undefined);
  const before = { width: canvas.width, height: canvas.height };
  const view = { center: [...e.view.center] as [number, number], scale: e.view.scale };
  const [width, height] = [size.width, size.height];
  [canvas.width, canvas.height] = [width, height];
  e.resized(before.width, before.height);
  try {
    return await run(job, over || fade ? new OffscreenCanvas(width, height).getContext('2d') : undefined);
  } finally {
    e.onError = onError;
    [canvas.width, canvas.height] = [before.width, before.height];
    // A fitted view fits again and stays one; the user's own comes back as it was.
    e.resized(width, height);
    if (!e.untouched) e.view = view;
  }

  async function run(j: FilmJob, ctx: OffscreenCanvasRenderingContext2D | null | undefined): Promise<Film> {
    const { Encoder = VideoEncoder, patience = PATIENCE } = j;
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
    /** An error of the engine or of the browser. */
    const threw = (err: unknown) => {
      fail(err instanceof OutOfMemoryError ? 'memory' : 'encoder')(err);
    };
    // Also when no smaller grid is left: then the engine starts no new run.
    e.onError = (err) => {
      threw(err);
      onError?.(err);
    };
    /** The run of the film. Without memory the engine makes a new simulation on a smaller grid: that is another run. */
    let own = e.restarts;
    const lives = () => {
      if (e.busy || e.restarts !== own) fail('memory')(new Error('The graphics card ran out of memory.'));
      return fine();
    };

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

    /**
     * Draws the picture again until every part of it is there: the pass of a rule or of a zoom can still be being built.
     * WebGPU says when it is (Backend.prepare()). WebGL2 only answers when a frame asks.
     */
    const whole = async () => {
      const limit = performance.now() + patience;
      while (!e.whole && lives() && !j.stopped()) {
        if (performance.now() > limit) {
          fail('picture')(new Error(`A part of the picture was not built in ${patience / 1000} s.`));
          return;
        }
        const built = Promise.all([
          e.backend.prepare?.(e.sim, e.settings, e.view, true),
          new Promise((done) => setTimeout(done, LOOK)),
        ]);
        await Promise.race([built, broken]);
        await Promise.race([e.sim.finish(), broken]);
        if (!lives()) return;
        e.invalidate();
        e.frame(performance.now(), 0);
      }
    };
    try {
      encoder.configure(encoderConfig(size));
      if (j.fresh) {
        e.reset();
        own = e.restarts;
        await Promise.race([e.prepared(), broken]);
      }
      // The first frame of this size asks for its memory here, before the first picture. The picture of a new run shows its
      // first trail (stepsOf()).
      if (lives()) e.frame(performance.now(), j.fresh ? steps : 0);
      await whole();
      if (lives()) await Promise.race([e.sim.finish(), broken]);
      // The levels are measured on that picture: else the first ones are too dark or too bright.
      if (lives()) await Promise.race([e.settle(), broken]);
      lives();
    } catch (err) {
      threw(err);
    }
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
        await whole();
        if (!lives()) break;
        // Stopped while a part of it was still missing: such a picture goes into no film.
        if (!e.whole) {
          film.end = 'stopped';
          break;
        }
        // In the task of the draw: later the canvas can be empty.
        if (ctx) ctx.drawImage(canvas, 0, 0);
        if (ctx && over) await Promise.race([over(ctx, ms), broken]);
        if (!fine()) break;
        const light = lightOf(i, j.pictures, fade);
        if (ctx && light < 1) {
          ctx.fillStyle = `rgba(0, 0, 0, ${1 - light})`;
          ctx.fillRect(0, 0, width, height);
        }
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
        threw(err);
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
