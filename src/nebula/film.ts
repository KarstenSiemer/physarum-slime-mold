// The film of a nebula (ADR 0129): which colony, how fast, how long it takes, and its pictures for the export
// (src/ui/film/film.ts). Without Svelte: FilmCard.svelte asks, and Nebula.svelte starts it.
import { at } from '../engine/at';
import { OutOfMemoryError } from '../engine/gpu';
import { FPS, SIZES, type FilmSource, type Size, type SizeId, type Watch } from '../ui/film/film';
import { nebulaHash, type KindId } from './address';
import { KINDS, PALETTE_NAMES, type KindPlan, type PaletteId, type Running } from './kinds';
import { errorOf, scoped } from './scoped';

/** What a person chooses on the card. */
export interface FilmChoice {
  size: SizeId;
  seconds: number;
  fade: boolean;
  /** A colony of its own that grows from the first step, or the nebula of the page as it is. */
  start: 'beginning' | 'now';
  /** Cells per side of the colony of its own; undefined: the largest that fits. */
  cells: number | undefined;
  speed: number;
  /** The colony grows at half the speed until the camera flies in. */
  slow: boolean;
}

type Shape = Pick<Size, 'width' | 'height'>;
const pixelsOf = ({ width, height }: Shape) => width * height;
/** The unit of the work of a film is one sample of a picture in Full HD. */
const HD = pixelsOf(SIZES.hd);
const count = (n: number) => n.toLocaleString('en-US');

/** The sizes of a kind. In 4K the near threads of the star web look like sand: it has too few agents for more pixels. */
export const sizesOf = (kind: KindId, all: readonly SizeId[]) =>
  all.filter((id) => kind === 'growing' || pixelsOf(SIZES[id]) <= pixelsOf(SIZES.qhd));

/**
 * Pictures with other rays, or other points of light, that make one picture of the film. With one sample a 4K film of the
 * net shows faint combs where a tube lies behind a veil; with two they are gone.
 */
export const samplesOf = (kind: KindId, size: Shape) =>
  kind === 'stars' ? 4 : Math.min(4, Math.max(2, Math.ceil(8e6 / pixelsOf(size))));

/** Steps count here as in a volume of 224 cells: a larger one takes longer to fill. */
const grown = (step: number, cells: number) => (step * 224) / cells;

/** The slow start: this share of the speed until the first step, full speed from the second one on. */
const SLOW = { share: 0.45, from: 100, to: 330 } as const;

/** Steps per second of film. At speed 1 every colony fills its box in the same time. */
export function paceAt(step: number, cells: number, speed: number, slow: boolean): number {
  const t = Math.min(1, Math.max(0, (grown(step, cells) - SLOW.from) / (SLOW.to - SLOW.from)));
  const share = slow ? SLOW.share + (1 - SLOW.share) * t * t * (3 - 2 * t) : 1;
  return ((30 * cells) / 224) * speed * share;
}

/** The work of a picture of the net at a step, against one that flies inside of it. Measured with seed 9 on an M3 Pro. */
const WEIGHTS = [
  [0, 0.15],
  [50, 0.25],
  [100, 0.7],
  [150, 1],
  [200, 1.7],
  [250, 1.2],
  [300, 0.9],
  [350, 1],
] as const;
export function weight(step: number, cells: number): number {
  const s = grown(step, cells);
  const i = WEIGHTS.findIndex(([to]) => to > s);
  if (i < 0) return 1;
  const [[a, from], [b, to]] = [at(WEIGHTS, Math.max(0, i - 1)), at(WEIGHTS, i)];
  return b === a ? to : from + ((to - from) * (s - a)) / (b - a);
}
/** The work of one step of 224 cells. */
const STEP = 0.23;

export interface FilmPlan {
  /** The time of every picture: steps of the net, or seconds of the star web. */
  times: number[];
  /** The work of the first n pictures, for n from 0 on. */
  work: number[];
}

/**
 * The times of the pictures and the work up to each. One list for the pictures and for the clock: so both have the same
 * steps, and so do two exports. `pace`: how fast the time goes, per second of film.
 */
export function planFilm(o: {
  kind: KindId;
  from: number;
  pictures: number;
  size: Shape;
  cells: number;
  pace: (time: number) => number;
}): FilmPlan {
  const [times, work] = [[o.from], [0]];
  const share = (samplesOf(o.kind, o.size) * pixelsOf(o.size)) / HD;
  for (let i = 0; i < o.pictures; i++) {
    const time = at(times, i);
    const steps = i === 0 ? 0 : time - at(times, i - 1);
    const net = o.kind === 'growing';
    work.push(
      at(work, i) + share * (net ? weight(time, o.cells) : 1) + (net ? STEP * (o.cells / 224) ** 3 * steps : 0),
    );
    if (i + 1 < o.pictures) times.push(time + o.pace(time) / FPS);
  }
  return { times, work };
}

/** The colony of the page and every larger one whose film takes at most `budget` bytes, from the largest. */
export const filmColonies = (page: KindPlan, all: readonly KindPlan[], size: Shape, budget: number): KindPlan[] =>
  [...all.filter((p) => p.agents > page.agents && p.filmBytes(pixelsOf(size)) <= budget), page].sort(
    (a, b) => b.agents - a.agents,
  );

/** What the card asks the view for. */
export interface FilmOrder {
  choice: Readonly<FilmChoice>;
  colony: KindPlan;
  plan: FilmPlan;
}

/**
 * The film of a choice. `colonies`: filmColonies(). `clock`: that of the nebula of the page, and how fast it goes per
 * second. From now takes the nebula of the page as it is, with its agents and its speed.
 */
export function orderOf(
  choice: Readonly<FilmChoice>,
  page: KindPlan,
  colonies: readonly KindPlan[],
  pictures: number,
  clock: { at: number; pace: number },
): FilmOrder {
  const now = choice.start === 'now';
  const colony = now ? page : (colonies.find((p) => p.cells === choice.cells) ?? colonies[0] ?? page);
  const { kind, cells } = colony;
  // The star web takes the speed into its steps (Running.setSpeed()): its film counts seconds.
  const fresh = (step: number) => (kind === 'growing' ? paceAt(step, cells, choice.speed, choice.slow) : 1);
  const plan = planFilm({
    kind,
    from: now ? clock.at : colony.first,
    pictures,
    size: SIZES[choice.size],
    cells,
    pace: now ? () => clock.pace : fresh,
  });
  return { choice, colony, plan };
}

const targetOf = (device: GPUDevice, { width, height }: Shape) =>
  device.createTexture({
    label: 'nebula probe',
    size: [width, height],
    format: navigator.gpu.getPreferredCanvasFormat(),
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });

/** Milliseconds of this computer for the unit of work, from the nebula that runs. It then needs a new live size. */
export async function probe(device: GPUDevice, nebula: Running, size: Shape = SIZES.hd): Promise<number> {
  const target = targetOf(device, size);
  const net = nebula.kind === 'growing';
  let ms = 0;
  // The first picture also makes the textures.
  for (let k = 0; k < 2; k++) {
    await device.queue.onSubmittedWorkDone();
    const start = performance.now();
    nebula.picture(target.createView(), size.width, size.height, 1, 0);
    await device.queue.onSubmittedWorkDone();
    ms = performance.now() - start;
  }
  target.destroy();
  nebula.endFilm();
  return (ms * HD) / pixelsOf(size) / (net ? weight(nebula.clock, nebula.cells) : 1);
}

/**
 * The pictures of a nebula on the canvas of the view. Without `running` it makes a colony of its own, which no hand turned,
 * and frees it at the end. The view must give the canvas its size back.
 */
export function nebulaSource(o: {
  device: GPUDevice;
  canvas: HTMLCanvasElement;
  context: GPUCanvasContext;
  plan: KindPlan;
  seed: number;
  palette: PaletteId;
  speed: number;
  times: readonly number[];
  running?: Running | undefined;
}): FilmSource {
  const { device, canvas, context, times, running } = o;
  let nebula = running;
  let [size, watch]: [Shape, Watch | undefined] = [SIZES.tiny, undefined];
  let ended = false;
  const failed = (err: unknown) => {
    const full = err instanceof OutOfMemoryError || err instanceof GPUOutOfMemoryError;
    watch?.fail(full ? 'memory' : 'device', err);
  };
  const onerror = ({ error }: GPUUncapturedErrorEvent) => {
    failed(error);
  };
  const draw = (i: number) => {
    const { width, height } = size;
    const on = i === 0 ? 0 : at(times, i) - at(times, i - 1);
    nebula?.picture(context.getCurrentTexture().createView(), width, height, samplesOf(o.plan.kind, size), on);
  };
  return {
    canvas,
    lost: device.lost,
    // Nothing here waits for a timer or for a frame of the page.
    hides: true,
    async begin(wanted, w) {
      [size, watch] = [wanted, w];
      device.addEventListener('uncapturederror', onerror);
      [canvas.width, canvas.height] = [size.width, size.height];
      try {
        if (!running) {
          const made = o.plan.create(device, navigator.gpu.getPreferredCanvasFormat(), o.seed).then((n) => {
            // The film can have ended meanwhile.
            if (ended) n.destroy();
            else nebula = n;
          });
          await Promise.race([made, w.broken]);
          nebula?.setPalette?.(o.palette);
          nebula?.setSpeed(o.speed);
        }
        if (!w.fine()) return;
        // The pictures take memory too. This one is drawn again as picture 0.
        const error = errorOf(
          await scoped(device, () => {
            draw(0);
          }),
        );
        if (error) throw error;
        await Promise.race([device.queue.onSubmittedWorkDone(), w.broken]);
      } catch (err) {
        failed(err);
      }
    },
    picture(i) {
      draw(i);
      return Promise.resolve(true);
    },
    // A lost device ends the film as one.
    done: () => device.queue.onSubmittedWorkDone().catch(() => device.lost),
    end() {
      ended = true;
      device.removeEventListener('uncapturederror', onerror);
      nebula?.endFilm();
      if (!running) nebula?.destroy();
    },
  };
}

interface Named {
  kind: KindId;
  seed: number;
  palette: PaletteId;
  agents: number;
  cells: number;
}

const short = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : `${n / 1e3}k`);
/** Only the net has colors to choose from. */
const colors = ({ kind, palette }: Named) => (KINDS[kind].palettes ? PALETTE_NAMES[palette] : undefined);

export const nebulaFilmName = (n: Named, { file }: Pick<Size, 'file'>) =>
  ['nebula', n.kind, `seed${n.seed}`, colors(n)?.toLowerCase(), short(n.agents), file].filter(Boolean).join('-') +
  '.mp4';

/** `page`: the address of the app. The one in the text opens the colony that fits the device of the visitor. */
export function nebulaYouTube(n: Named, page: string): string {
  const { name, art, line } = KINDS[n.kind];
  const what =
    n.kind === 'growing'
      ? 'No one draws the tubes: the agents build them, by rules inspired by the slime mold Physarum polycephalum.'
      : `${line}.`;
  const look = colors(n);
  return [
    `${name}, a nebula of ${count(n.agents)} agents`,
    `${art}. ${what}`,
    `Seed ${n.seed}, ${look ? `colors ${look}, ` : ''}${n.cells} cells per side, ${FPS} pictures per second`,
    `${n.kind === 'growing' ? 'Fly through one' : 'See one'} yourself: ${page}${nebulaHash(n.kind, n.seed)}`,
  ].join('\n');
}
