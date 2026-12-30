// The export of a film (ADR 0123): picture by picture, however long it takes. The pictures come from a source: the
// simulation (engineSource()), or the view Nebula (src/nebula/film.ts, ADR 0129). Without Svelte: the cards show it, and
// tests run it with a made-up encoder.
import type { Engine } from '../../engine/engine';
import { OutOfMemoryError } from '../../engine/gpu';
import { Mp4Writer, type Sink } from './mp4';
import { RATE, type Music } from './music';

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
  qhd: { label: '1440p', width: 2560, height: 1440, rate: 60e6, file: '1440p60', short: '1440p', shape: '16:9' },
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

/** AAC, the sound that every player of an MP4 knows. 192 kb/s is the most that the encoder of Windows gives. */
const SOUND: AudioEncoderConfig = {
  codec: 'mp4a.40.2',
  sampleRate: RATE,
  numberOfChannels: 2,
  bitrate: 192_000,
  aac: { format: 'aac' },
};

/** Whether this browser has an encoder for the sound of a film. */
export async function canEncodeSound(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  return AudioEncoder.isConfigSupported(SOUND).then(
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

/** The length of a film: exact, unlike timeText(). */
export function lengthText(seconds: number): string {
  if (seconds < 60) return `${Number(seconds.toFixed(1))} s`;
  const whole = Math.floor(seconds);
  const parts = [`${Math.floor(whole / 3600)} h`, `${Math.floor(whole / 60) % 60} min`, `${whole % 60} s`];
  return parts.filter((p) => !p.startsWith('0 ')).join(' ');
}

/** A time that is left: a guess, so no exact number of seconds. */
export function timeText(seconds: number): string {
  if (seconds < 10) return 'a few seconds';
  if (seconds < 55) return `about ${Math.round(seconds / 10) * 10} seconds`;
  const minutes = Math.round(seconds / 60);
  if (minutes >= 90) return `about ${Number((minutes / 60).toFixed(1))} hours`;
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

/** Where a film fades: nowhere, into black at its end, or also out of black at its start. */
export type Fade = 'none' | 'end' | 'both';
/** The pictures of a fade: 2.5 s. */
export const FADE_PICTURES = 2.5 * FPS;

/**
 * The part of the light that picture `i` of `of` keeps. With both fades the first and the last picture are black, so a
 * player that starts the film again shows no hard cut. A film shorter than two fades gets shorter ones.
 */
export function lightOf(i: number, of: number, fade: Fade): number {
  const way = Math.min(FADE_PICTURES, (of - 1) / 2);
  if (fade === 'none' || way <= 0) return 1;
  const t = Math.min(1, fade === 'both' ? i / way : 1, (of - 1 - i) / way);
  return t * t * (3 - 2 * t);
}

/**
 * How loud the music is when picture `i` begins. It always goes out at the end of the film: a piece that breaks off sounds like
 * an error. It comes in slowly only where the picture does.
 */
export const loudOf = (i: number, of: number, fade: Fade) =>
  i >= of ? 0 : lightOf(i, of, fade === 'both' ? 'both' : 'end');

/** Why a film ended: at its length, by the button, or by an error. `picture`: a part of the picture was never built. */
export type End = 'whole' | 'stopped' | 'device' | 'memory' | 'picture' | 'encoder' | 'sound' | 'disk';

/** Where the pictures of a film come from. */
export interface FilmSource {
  readonly canvas: HTMLCanvasElement;
  /** Settles when the graphics card is lost. */
  readonly lost: Promise<unknown>;
  /** The film also goes on while its tab is hidden. */
  readonly hides?: boolean;
  /** Gives the canvas the size of the film and builds everything that the first picture needs. */
  begin(size: Size, watch: Watch): Promise<void>;
  /**
   * Moves on, but not before picture 0, and draws picture `i`. When it resolves, the canvas still holds the picture: nothing
   * may wait for a task after the last draw. False: stopped or failed before the picture was whole.
   */
  picture(i: number): Promise<boolean>;
  /** Resolves when the graphics card has done all of that picture. */
  done(): Promise<unknown>;
  /** Gives the canvas and the view back. It also comes after a begin() that failed or never ran. */
  end(): void;
}

/** What the loop tells its source. */
export interface Watch {
  /** Ends the film. Only the first reason counts. */
  fail(why: End, err: unknown): void;
  /** Resolves at the first error: nothing waits longer than that. */
  readonly broken: Promise<void>;
  /** No error so far. */
  fine(): boolean;
  stopped(): boolean;
  /** How long a source waits for a part of the picture that is still being built, in ms. */
  readonly patience: number;
}

export interface FilmJob {
  source: FilmSource;
  size: Size;
  pictures: number;
  sink: Sink;
  /** lightOf(). */
  fade?: Fade | undefined;
  /** Draws what lies over the simulation. `ms`: the time of the film since the last picture. */
  over?: ((ctx: OffscreenCanvasRenderingContext2D, ms: number) => Promise<void>) | undefined;
  /** Without it the film has no sound. */
  music?: Music | undefined;
  stopped: () => boolean;
  onpicture?: ((pictures: number, bytes: number) => void) | undefined;
  /** Other encoders and another wait than PATIENCE, for tests. */
  Encoder?: typeof VideoEncoder | undefined;
  SoundEncoder?: typeof AudioEncoder | undefined;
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

/** An error of a source or of the browser. */
const reasonOf = (err: unknown): End => (err instanceof OutOfMemoryError ? 'memory' : 'encoder');

/**
 * The run of an engine, with `steps` steps of the simulation between two pictures. `fresh`: it starts again, with its seed
 * and its drawing. The caller stops the frame loop before and starts it again after. The canvas has the size of the film
 * meanwhile and shows its pictures; its size and the view come back at the end. The film shows what the canvas shows: the
 * cells along its short side stay.
 */
export function engineSource(e: Engine, steps: number, fresh: boolean): FilmSource {
  const { canvas } = e;
  let watch: Watch;
  let back: () => void = () => undefined;
  /** The run of the film. Without memory the engine makes a new simulation on a smaller grid: that is another run. */
  let own = e.restarts;
  const lives = () => {
    if (e.busy || e.restarts !== own) watch.fail('memory', new Error('The graphics card ran out of memory.'));
    return watch.fine();
  };

  /**
   * Draws the picture again until every part of it is there: the pass of a rule or of a zoom can still be being built.
   * WebGPU says when it is (Backend.prepare()). WebGL2 only answers when a frame asks.
   */
  const whole = async () => {
    const { broken, patience } = watch;
    const limit = performance.now() + patience;
    while (!e.whole && lives() && !watch.stopped()) {
      if (performance.now() > limit) {
        watch.fail('picture', new Error(`A part of the picture was not built in ${patience / 1000} s.`));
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

  return {
    canvas,
    lost: e.backend.lost,
    async begin({ width, height }, w) {
      watch = w;
      const { broken } = watch;
      // A simulation that is being built takes the shape of the window, not that of the film.
      await Promise.race([e.prepared(), e.backend.lost]).catch(() => undefined);
      const { onError } = e;
      const before = { width: canvas.width, height: canvas.height };
      const view = { center: [...e.view.center] as [number, number], scale: e.view.scale };
      back = () => {
        e.onError = onError;
        [canvas.width, canvas.height] = [before.width, before.height];
        // A fitted view fits again and stays one; the user's own comes back as it was.
        e.resized(width, height);
        if (!e.untouched) e.view = view;
      };
      [canvas.width, canvas.height] = [width, height];
      e.resized(before.width, before.height);
      // Also when no smaller grid is left: then the engine starts no new run.
      e.onError = (err) => {
        watch.fail(reasonOf(err), err);
        onError?.(err);
      };
      own = e.restarts;
      if (fresh) {
        e.reset();
        own = e.restarts;
        await Promise.race([e.prepared(), broken]);
      }
      // The first frame of this size asks for its memory here, before the first picture. The picture of a new run shows its
      // first trail (stepsOf()).
      if (lives()) e.frame(performance.now(), fresh ? steps : 0);
      await whole();
      if (lives()) await Promise.race([e.sim.finish(), broken]);
      // The levels are measured on that picture: else the first ones are too dark or too bright.
      if (lives()) await Promise.race([e.settle(), broken]);
      lives();
    },
    async picture(i) {
      e.invalidate();
      e.frame(performance.now(), i === 0 ? 0 : steps);
      await whole();
      // Stopped while a part of it was still missing: such a picture goes into no film.
      return lives() && e.whole;
    },
    async done() {
      await e.sim.finish();
      // The levels of the next picture are those of this one in every export of this run.
      await e.backend.measurement;
    },
    end() {
      back();
    },
  };
}

/** Makes a film of the pictures of a source and writes it to `sink`. */
export async function makeFilm(job: FilmJob): Promise<Film> {
  const {
    source,
    size,
    pictures,
    sink,
    over,
    fade = 'none',
    music,
    stopped,
    Encoder = VideoEncoder,
    patience = PATIENCE,
  } = job;
  const { width, height } = size;
  try {
    return await run();
  } finally {
    source.end();
  }

  async function run(): Promise<Film> {
    const ctx = over || fade !== 'none' ? new OffscreenCanvas(width, height).getContext('2d') : undefined;
    const writer = new Mp4Writer(sink, { width, height, fps: FPS, pictures, sound: music && RATE });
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
    void source.lost.then(fail('device'));
    const threw = (err: unknown) => {
      fail(reasonOf(err))(err);
    };

    /** The writes, one after the other, and how many of them are still on their way. */
    let [writes, waiting] = [Promise.resolve(), 0];
    const write = (add: () => Promise<void>) => {
      waiting++;
      writes = writes
        .then(() => (film.end === 'disk' ? undefined : add()))
        .catch(fail('disk'))
        .finally(() => waiting--);
    };
    const encoder = new Encoder({
      output: (chunk, meta) => {
        write(() => writer.add(chunk, meta));
      },
      error: fail('encoder'),
    });
    const sound =
      music &&
      new (job.SoundEncoder ?? AudioEncoder)({
        output: (chunk, meta) => {
          write(() => writer.addSound(chunk, meta));
        },
        error: fail('sound'),
      });
    /** The music under picture `i`. */
    const play = async (i: number) => {
      if (!music || !sound) return;
      try {
        const n = RATE / FPS;
        const data = new Float32Array(2 * n);
        const [from, to] = [loudOf(i, pictures, fade), loudOf(i + 1, pictures, fade)];
        for (const [side, samples] of (await music.read(n)).entries())
          for (const [k, v] of samples.entries()) data[side * n + k] = v * (from + ((to - from) * k) / n);
        const part = new AudioData({
          format: 'f32-planar',
          sampleRate: RATE,
          numberOfFrames: n,
          numberOfChannels: 2,
          timestamp: Math.round((i * 1e6) / FPS),
          data,
        });
        // An error of the encoder closed it meanwhile.
        if (sound.state === 'configured') sound.encode(part);
        part.close();
      } catch (err) {
        fail('sound')(err);
      }
    };

    try {
      encoder.configure(encoderConfig(size));
      try {
        sound?.configure(SOUND);
      } catch (err) {
        fail('sound')(err);
      }
      await source.begin(size, {
        fail: (why, err) => {
          fail(why)(err);
        },
        broken,
        fine,
        stopped,
        patience,
      });
    } catch (err) {
      threw(err);
    }
    for (let i = 0; i < pictures && fine(); i++) {
      if (stopped()) {
        film.end = 'stopped';
        break;
      }
      if (!source.hides) await visible();
      const ms = i === 0 ? 0 : 1000 / FPS;
      try {
        if (!(await source.picture(i))) {
          if (fine()) film.end = 'stopped';
          break;
        }
        // In the task of the draw: later the canvas can be empty.
        if (ctx) ctx.drawImage(source.canvas, 0, 0);
        if (ctx && over) await Promise.race([over(ctx, ms), broken]);
        if (!fine()) break;
        const light = lightOf(i, pictures, fade);
        if (ctx && light < 1) {
          ctx.fillStyle = `rgba(0, 0, 0, ${1 - light})`;
          ctx.fillRect(0, 0, width, height);
        }
        const picture = new VideoFrame(ctx ? ctx.canvas : source.canvas, {
          timestamp: Math.round((i * 1e6) / FPS),
          duration: Math.round(1e6 / FPS),
        });
        encoder.encode(picture, { keyFrame: i % KEY_EVERY === 0 });
        picture.close();
        await Promise.race([Promise.all([source.done(), play(i)]), broken]);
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
      job.onpicture?.(i + 1, writer.bytes);
    }

    // An error of the encoder closes it; what came before it is in the file.
    if (encoder.state === 'configured') await encoder.flush().catch(fail('encoder'));
    if (sound?.state === 'configured') await sound.flush().catch(fail('sound'));
    await writes;
    if (encoder.state !== 'closed') encoder.close();
    if (sound && sound.state !== 'closed') sound.close();
    // A stream that failed once writes nothing more: the browser drops the whole file.
    if (writer.pictures > 0 && film.end !== 'disk')
      try {
        [film.bytes, film.pictures] = [await writer.finish(), writer.pictures];
        return film;
      } catch (err) {
        [film.end, film.error, film.bytes] = ['disk', err, 0];
      }
    await sink.abort?.().catch(() => undefined);
    return film;
  }
}
