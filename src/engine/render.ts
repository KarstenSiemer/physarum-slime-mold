import { hexToLinear } from '../model/color';
import { BOUNDARIES, MAX_STRAINS, STYLES, type GelColor, type Settings } from '../model/params';
import { readPixels } from './readback';
import { levelSize, scentLevel, scentLevelSize, scentSensors } from './scent';
import renderWgsl from './shaders/render.wgsl?raw';
import type { Simulation } from './sim';
import { frontShown, slimeShown, slimeSteps } from './slime';
import { STREAM } from './tubes';
import type { Drawn, View } from './types';

export const BACKGROUND: Record<Settings['style'], string> = {
  glow: '#05060a',
  gel: '#16140f',
  paper: '#f3efe6',
  agents: '#000000',
};

/** Everything one frame needs. */
export interface Frame {
  sim: Simulation;
  settings: Settings;
  view: View;
  /** Linear gain from trail units to radiance, applied above `black`. */
  exposure: number;
  /** Summed trail level shown as black (auto levels). */
  black: number;
  /** The trail of a strand, for the scent view's mark (Levels.strand). */
  strand: number;
  /** The factor of each strain for Balance strains (strainGains(), ADR 0113); none while it is off. */
  gains?: readonly number[] | undefined;
  /** Half-resolution blurred trail (bloom.ts) and how to sample it. */
  bloom: GPUTextureView;
  sampler: GPUSampler;
}

/**
 * The colour of thin gel in the gel style (ADR 0009, amendment 2026-11-14): how much white the colour of the thinnest
 * gel holds, and how much of the ground the thinnest gel hides. Thick gel has the colour of its strain and hides the
 * ground. The mild colour holds less white since ADR 0107, so young tubes are not white.
 */
export const GEL_FX: Record<GelColor, [pale: number, film: number]> = { mild: [0.2, 0.5], strong: [0.6, 0.35] };

/**
 * The film of the slime in each style (ADR 0057; `slimed` in render.wgsl, slimeColour() in slime-reference.ts). One
 * pale colour for all strains.
 * - `color`: the colour of the body of the film: lighter than the ground of the dark styles, and darker than paper.
 * - `body`: how much of that colour slime of the full thickness shows. On the dark grounds the film adds this share
 *   of the colour to the ground; on paper it is a wet stain, and mixes this share of the colour into the paper.
 *   Thinner slime shows less than its share of the thickness: thin slime is clear, and thick slime is milky.
 * - `gloss`: the strength of the small highlight of the lamp on the film.
 * - `wide`: the strength of the wide weak light on its slopes.
 */
export const SLIME_LOOK: Record<Settings['style'], { color: string; body: number; gloss: number; wide: number }> = {
  glow: { color: '#c4d7ce', body: 0.075, gloss: 0.5, wide: 0.14 },
  gel: { color: '#d7e1c8', body: 0.1, gloss: 0.65, wide: 0.14 },
  paper: { color: '#8f8a78', body: 0.22, gloss: 0.7, wide: 0.35 },
  agents: { color: '#c4d7ce', body: 0.075, gloss: 0.5, wide: 0.14 },
};

/** The height of the relief of the film: cells of height for slime of the full thickness (render.wgsl `slimed`). */
export const SLIME_RELIEF = 2.5;
/** The height of a bead on the film, as a share of the full thickness (render.wgsl `slimeBeads`). */
export const SLIME_BEAD = 0.11;

/**
 * The agents style with one agent per cell (ADR 0114): the radiance of one agent, a full cell, before the Exposure.
 * The agents are drawn as the share of the cells around a pixel that hold one (render.wgsl agentsAt), so a full cell
 * keeps the colour of its strain whatever the density of the scene. Without the rule an agent has 0.4 / density.
 */
export const AGENT_CELL = 3;

/** The radiance of one agent in the agents style, before the Exposure (AGENT_CELL). */
export const agentExposure = (s: Pick<Settings, 'collisions' | 'density'>) =>
  s.collisions ? AGENT_CELL : 0.4 / s.density;

/** Whether a frame scales the strains by Balance strains (ADR 0113): it acts only on more than one strain. */
export const balanced = (s: Pick<Settings, 'balance' | 'strains'>) => s.balance > 0 && s.strains.length > 1;

/**
 * Detail from agents (ADR 0113): the height of the gel, or the radiance of the glow, of `density` agents in a cell,
 * before the Exposure. The white level of the trail has 1.3.
 */
export const DETAIL_HEIGHT = 0.2;

/**
 * The share of the count of a new frame in the mean of the agents per cell (ADR 0113): a mean over about 20 frames, a
 * third of a second at 60 frames per second. It is updated once per frame that shows a new step, whatever the steps
 * per frame. Shares of 0.1 and 0.25 flickered more and crinkled the light of the gel more (ADR 0113).
 */
export const MEAN_SHARE = 0.05;

/**
 * The share of the agents of the `n`-th update of a new mean (from 0): the plain mean of the frames so far, until that
 * share falls to MEAN_SHARE. So a new mean holds no agents of before, and its first frames do not show the agents of a
 * single step.
 */
export const meanShare = (n: number) => Math.max(MEAN_SHARE, 1 / (n + 1));

/** Whether a frame with these settings mixes the agents into the picture (Detail from agents, ADR 0113). */
export const detailed = (s: Pick<Settings, 'detail' | 'style'>) =>
  s.detail > 0 && (s.style === 'gel' || s.style === 'glow');

export const VIEW_BYTES = 304;
/** Filterable everywhere, unlike 32-bit floats. */
const HEIGHT_FORMAT: GPUTextureFormat = 'r16float';
/** The mean of the agents per cell, 4 strains (ADR 0113): 8 B, in two textures, so 16 B per cell (sizing.ts). */
const MEAN_FORMAT: GPUTextureFormat = 'rgba16float';
/** The scent view's coarse map: the scent of both layers times the share that holds scent, and that share. */
const COARSE_FORMAT: GPUTextureFormat = 'rgba32float';
/** The trail's coarse map: the trail of 4 strains, as the trail texture holds it. */
const TRAIL_FORMAT: GPUTextureFormat = 'rgba32float';
/** The map of the film of the slime and its coarse map (ADR 0057): one thickness per texel, 2 B. */
const FILM_FORMAT: GPUTextureFormat = 'r16float';
/**
 * The map of the growth front (ADR 0060): for each strain, the share of a texel that is young ground, 0 to 1. One
 * byte each is enough: the render pass takes the mean of the texels around a pixel.
 */
const FRONT_FORMAT: GPUTextureFormat = 'rgba8unorm';
/** The map of the growth front has texels of 2^FRONT_LEVEL cells per side (render.wgsl FRONT_LEVEL). */
export const FRONT_LEVEL = 2;

/**
 * The coarsest map of the trail that a view zoomed out reads (trailLevel()): texels of 16 cells, for up to 32 cells
 * per pixel. The zoom ends at 8 cells per pixel (Engine.zoomAt); only a large grid fitted to a small canvas shows more.
 */
export const TRAIL_LEVELS_MAX = 4;

/**
 * The map of the trail that a pixel reads at `scale` cells per pixel (ADR 0028): 0 is the trail itself, up to 2 cells
 * per pixel; k from 1 to TRAIL_LEVELS_MAX a map of the mean over cells of 2^k per side (levelSize()), whose texels are
 * 1/2 to 1 pixel wide. A pixel then reads the 3 × 3 texels under it, next to those of the pixels beside it, in place
 * of 16 cells far apart (render.wgsl trailArea).
 */
export function trailLevel(scale: number): number {
  return scale > 1 ? Math.min(TRAIL_LEVELS_MAX, Math.max(0, Math.floor(Math.log2(scale)))) : 0;
}

/**
 * Fills `struct View` (render.wgsl), which is also the std140 `View` block of the WebGL2 renderer. `occupancy`:
 * the simulation keeps agents per cell (collision mode), for the agents style and for agents on food. `stream`: the
 * step of the state, while the view draws the stream of the plasm (tubes.ts, point 6). `electrodes`: an electrode may
 * be painted (Sim.hasElectrodes). `slime`: the steps that ran so far (Sim.step), while the frame draws the film of
 * the slime (ADR 0055, decision 8). `veins`: the frame draws the picture of the tubes, and with it the veins (ADR 0099).
 */
export function packView(
  data: ArrayBuffer,
  width: number,
  height: number,
  view: View,
  exposure: number,
  black: number,
  settings: Settings,
  frame: number,
  overlays: boolean,
  occupancy: boolean,
  strand: number,
  stream?: number,
  electrodes = false,
  slime?: number,
  veins = false,
  gains?: readonly number[],
  share = MEAN_SHARE,
) {
  const fl = new Float32Array(data);
  const u = new Uint32Array(data);
  fl.set([width, height, ...view.center, view.scale, exposure], 0);
  u.set([STYLES.indexOf(settings.style), BOUNDARIES.indexOf(settings.boundary)], 6);
  const strains = settings.strains.slice(0, MAX_STRAINS); // 4 color slots; more would overwrite the next fields
  strains.forEach((s, i) => {
    fl.set(hexToLinear(s.color), 8 + i * 4);
  });
  fl.set(hexToLinear(BACKGROUND[settings.style]), 24);
  u.set([frame, strains.length, overlays ? 1 : 0, occupancy ? 1 : 0], 28);
  // Copies of the grid around a periodic lattice show at this brightness (ADR 0026); 1 shows them as they are.
  const copies = settings.lattice && settings.boundary === 'wrap' ? LATTICE_COPIES : 1;
  fl.set([settings.bloom, black, copies, trailLevel(view.scale)], 32);
  // The pattern of the grains starts again after STREAM.period steps, and the grains go back and forth once in
  // STREAM.swing steps.
  const phases = (step: number) => [(step % STREAM.period) / STREAM.period, (step % STREAM.swing) / STREAM.swing];
  // The last value is not of the stream: the electrodes are drawn only while one may be painted (ADR 0047), so other
  // scenes do not read their outline distances.
  fl.set(stream === undefined ? [0, 0, 0, 0] : [1, ...phases(stream), 0], 36);
  fl[39] = electrodes ? 1 : 0;
  // w: the share of the count of this frame in the mean of the agents per cell (countMean), 1 at its first frame.
  fl.set([...GEL_FX[settings.gelColor], veins ? 1 : 0, share], 40);
  // The scent view: the map it reads (scentLevel()), and the sensors of its line, their half spread and the hold of a
  // strand (scentSensors()). It draws the repellent in both models: both read it (ADR 0044).
  const level = settings.showScent ? scentLevel(view.scale) : 0;
  fl.set([level, 0, 0, 0], 44);
  const sensors = scentSensors(settings, strand);
  fl.set(sensors.half, 48);
  fl.set(sensors.holds, 52);
  // The film of the slime: the steps that ran so far and the life time in steps, both as unsigned integers, so that
  // the pass takes the age of a stamp as the passes of the simulation do. Then the numbers of the style: the colour
  // and the share of its body, its highlight, its wide light, the height of its relief and of its beads. A frame
  // without the film reads none of them.
  // What the frame draws of the slime field: 1 the film of the slime, 2 the skirt of the growth front (ADR 0060).
  const parts = (slimeShown(settings) ? 1 : 0) | (frontShown(settings) ? 2 : 0);
  u.set(slime === undefined ? [0, 0, 0, 0] : [slime, slimeSteps(settings), parts, 0], 56);
  const look = SLIME_LOOK[settings.style];
  fl.set([...hexToLinear(look.color), look.body], 60);
  fl.set([look.gloss, look.wide, SLIME_RELIEF, SLIME_BEAD], 64);
  // The looks of ADR 0113: Detail from agents (0 in a frame that does not draw it) and the height of an agent, the gel
  // depth and Clear thin gel. Then the factor of each strain for Balance strains.
  const detail = detailed(settings) ? settings.detail : 0;
  fl.set(
    [detail, (DETAIL_HEIGHT / settings.density) * 2 ** settings.exposure, settings.gelDepth, settings.clearGel],
    68,
  );
  fl.set(gains && balanced(settings) ? [0, 1, 2, 3].map((i) => gains[i] ?? 1) : [1, 1, 1, 1], 72);
}

/** How much of the scene the copies around a periodic lattice show (packView). */
export const LATTICE_COPIES = 0.15;

interface Groups {
  group: GPUBindGroup;
  /** The gel height pass (`heightField` in render.wgsl). */
  heights: GPUBindGroup;
  /** The passes that fill a coarse map (`scentDown` and `trailDown` in render.wgsl). */
  down: GPUBindGroup;
  bloom: GPUTextureView;
  sampler: GPUSampler;
  /**
   * The pass that fills the map of the film (`slimeFilm` in render.wgsl) with the slime field that it reads, made at
   * the first frame that draws the film of a simulation with a field.
   */
  film?: { group: GPUBindGroup; stamps: GPUBuffer };
  /**
   * The pass that fills the coarse map of the film (`slimeDown` in render.wgsl), made at the first frame that needs
   * it. It holds the trail for the size of the grid, so it lies with the groups of that trail: a simulation frees the
   * picture of the tubes while it lives, and a pass with a freed texture is an error of the device.
   */
  filmDown?: GPUBindGroup;
  /** The pass that fills the map of the growth front (`frontMap` in render.wgsl) with the slime field that it reads. */
  front?: { group: GPUBindGroup; stamps: GPUBuffer };
  /** The buffer at the binding of the outline distances of the electrodes (encode()). */
  poles: GPUBuffer;
  /** The mean of the agents per cell in `group` and `heights` (Detail from agents, ADR 0113), or the empty texture. */
  mean: GPUTextureView;
  /** The pass that updates the mean (`countMean` in render.wgsl), made at the first frame that draws the detail. */
  meanUpdate?: GPUBindGroup;
  /**
   * The stream of the grains in `group`, or none. The grains show with the picture of the tubes or without it
   * (ADR 0095), so the trail does not say which stream a frame reads, and a simulation frees the stream while it lives.
   */
  stream: GPUTexture | undefined;
  /** The factors of the radius of the tubes in `group`, for the veins (ADR 0099), or none. */
  veins: GPUTexture | undefined;
}

/** The maps of the scent view: `scentDown`. The render passes with the view are apart (Renderer.viewNow()). */
interface ScentPipelines {
  /** Fills the coarse map: the scent of its texels and the share of them that holds scent. */
  down: GPURenderPipeline;
  /** Refreshes the scent of its texels after steps and keeps their share (SUM_ONLY in render.wgsl). */
  sum: GPURenderPipeline;
}

/** A render pass and the gel height pass, without (index 0) or with (1) the food, light and walls. */
type Variants = [GPURenderPipeline, GPURenderPipeline];

/** The film of the slime (ADR 0057): the render pass with it, the pass of its map, and `slimeDown`. */
interface SlimePipelines {
  render: Variants;
  /** Fills the map of the film, without (index 0) or with (1) the walls. */
  film: Variants;
  /** Fills the coarse map of the film. */
  down: GPURenderPipeline;
}

/**
 * The skirt of the growth front (ADR 0060): the render pass with the skirt and the film (`FRONT` and `SLIME`), and the
 * pass of the map of the front. A frame without the skirt runs the pipelines without its code.
 */
interface FrontPipelines {
  render: Variants;
  map: GPURenderPipeline;
}

/**
 * What lies below the scent view in a frame: 0 the picture alone, 1 the film of the slime, 2 the skirt of the growth
 * front with the film.
 */
type Below = 0 | 1 | 2;
const VIEW_PARTS = ['SCENT', 'SCENT+SLIME', 'SCENT+FRONT'] as const;

/** The render passes with the scent view over one kind of picture: built at their first use (Renderer.viewNow()). */
interface Viewed {
  ready?: Variants;
  build?: Promise<Variants>;
  error?: Error;
}

/** What a map of the film holds: it is filled again only when one of these changed. */
interface FilmState {
  sim: Simulation;
  stamps: GPUBuffer;
  step: number;
  revision: number;
  life: number;
  boundary: number;
  variant: number;
  overlays: boolean;
}

/**
 * The descriptor of the render pass from `module` without or with the food, light and walls (`env`), and with one
 * part more or none (`part`): the scent view (`SCENT`), the film of the slime (`SLIME`), the skirt of the growth
 * front with the film (`FRONT`, which also sets `SLIME`), or the scent view over one of the two. Without a part the
 * pipeline sets only `ENV`, as before the parts existed.
 */
function renderPipeline(
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
  format: GPUTextureFormat,
  env: boolean,
  part?: 'SCENT' | 'SLIME' | 'FRONT' | 'SCENT+SLIME' | 'SCENT+FRONT',
): GPURenderPipelineDescriptor {
  // The skirt of the growth front needs the code of the film (`FRONT` sets `SLIME`), and the scent view can lie over
  // both.
  const parts: Record<string, number> = {};
  if (part?.includes('SCENT')) parts.SCENT = 1;
  if (part?.includes('SLIME') || part?.includes('FRONT')) parts.SLIME = 1;
  if (part?.includes('FRONT')) parts.FRONT = 1;
  return {
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    vertex: { module, entryPoint: 'vs' },
    fragment: {
      module,
      entryPoint: 'fs',
      targets: [{ format }],
      constants: { ENV: Number(env), ...parts },
    },
  };
}

/**
 * A render pipeline built without blocking at its first ask (ADR 0105): now() is undefined until it is built, and the
 * frame waits for it; wait() resolves with it.
 */
class LaterPipeline {
  private pipeline: GPURenderPipeline | undefined;
  private build: Promise<GPURenderPipeline> | undefined;
  private error: Error | undefined;

  constructor(
    private readonly device: GPUDevice,
    private readonly describe: () => GPURenderPipelineDescriptor,
  ) {}

  /** The pipeline once it is built, else undefined; the first call starts the build. A failed build throws here. */
  now(): GPURenderPipeline | undefined {
    void this.wait().catch(() => undefined);
    if (this.error) throw this.error;
    return this.pipeline;
  }

  /** The pipeline once it is built, else undefined; starts no build. */
  get built(): GPURenderPipeline | undefined {
    return this.pipeline;
  }

  wait(): Promise<GPURenderPipeline> {
    this.build ??= this.device.createRenderPipelineAsync(this.describe()).then(
      (p) => (this.pipeline = p),
      (err: unknown) => {
        this.error = err instanceof Error ? err : new Error(String(err));
        throw this.error;
      },
    );
    return this.build;
  }
}

export class Renderer {
  private readonly layout: GPUBindGroupLayout;
  private readonly heightLayout: GPUBindGroupLayout;
  /**
   * The pass that updates the mean of the agents per cell (`countMean`, Detail from agents, ADR 0113), built without
   * blocking at the first frame that draws the detail. Until it is built, frames draw with the mean of before.
   */
  private readonly meanLayout: GPUBindGroupLayout;
  private readonly meanPass: LaterPipeline;
  /**
   * The mean of the agents per cell, and the texture that its pass writes and copies into it, while a frame draws
   * Detail from agents: 16 B per cell (sizing.ts DETAIL_BYTES_PER_CELL). A frame with the setting at 0 frees them.
   */
  private mean: { texture: GPUTexture; view: GPUTextureView; next: GPUTexture; nextView: GPUTextureView } | undefined;
  /**
   * The state whose agents the mean took last, and the number of its updates: a frame takes the agents of each new
   * step once (meanShare()).
   */
  private meanHolds: { sim: Simulation; step: number; updates: number } | undefined;
  /** Stands in for the mean in a frame without the detail. */
  private readonly noMean: GPUTexture;
  private readonly noMeanView: GPUTextureView;
  /**
   * The render pass and the gel height pass without (index 0) and with (1) the food, light and walls, each built at
   * the first frame that draws it (ADR 0105): a scene with food never draws the variant without it. Until it is built,
   * frames draw nothing.
   */
  private readonly pipelines: [LaterPipeline, LaterPipeline];
  /**
   * The passes of the maps of the scent view, built without blocking from the first frame that asks for the view
   * (scentNow()): most frames never draw it. Until they and its render pass (`viewed`) are built, frames draw without
   * it.
   */
  private scent: ScentPipelines | undefined;
  private scentBuild: Promise<ScentPipelines> | undefined;
  /**
   * The passes of the film of the slime (SLIME in render.wgsl, ADR 0055 and 0057), built without blocking from the
   * first frame that draws the film (slimeNow()): a scene of the Jones model never does. Until they are built, frames
   * draw without the film.
   */
  private slime: SlimePipelines | undefined;
  private slimeBuild: Promise<SlimePipelines> | undefined;
  /**
   * The passes of the skirt of the growth front (FRONT in render.wgsl, ADR 0060), built without blocking from the first
   * frame that draws the skirt (frontNow()): a scene without growth never does.
   */
  private frontPasses: FrontPipelines | undefined;
  private frontBuild: Promise<FrontPipelines> | undefined;
  /**
   * The render passes with the scent view, by what lies below the view (`Below`). Each is built without blocking from
   * the first frame that draws it (viewNow()), and no other: a frame with the film never builds the pass without it.
   * The scent view lies over the picture and hides nothing of it (ADR 0060, decision 11).
   */
  private readonly viewed: [Viewed, Viewed, Viewed] = [{}, {}, {}];
  private readonly filmLayout: GPUBindGroupLayout;
  private readonly filmDownLayout: GPUBindGroupLayout;
  private readonly frontLayout: GPUBindGroupLayout;
  /** The map of the growth front (frontMap), made at the first frame that draws the skirt. */
  private young: { texture: GPUTexture; view: GPUTextureView } | undefined;
  private youngHolds: Omit<FilmState, 'variant' | 'overlays' | 'boundary'> | undefined;
  /** The map of the film of the slime (slimeFilm), one texel per cell, made at the first frame that draws the film. */
  private film: { texture: GPUTexture; view: GPUTextureView } | undefined;
  private filmHolds: FilmState | undefined;
  /** The coarse map of the film (slimeDown), made at the first frame with the film above 2 cells per pixel. */
  private filmCoarse: { texture: GPUTexture; view: GPUTextureView } | undefined;
  private filmCoarseHolds: (FilmState & { level: number }) | undefined;
  private readonly downLayout: GPUBindGroupLayout;
  /** The scent view's coarse map (scentDown), made at the first frame that draws the view. */
  private coarse: { texture: GPUTexture; view: GPUTextureView } | undefined;
  /**
   * What the coarse map holds: it is filled again only when the scent or the shape changed, or the level or the arena;
   * a paused simulation keeps it (review of 2026-11-11: it read every cell in every frame).
   */
  private coarseHolds: { sim: Simulation; step: number; revision: number; level: number; boundary: number } | undefined;
  /** Bound in its place until then. */
  private readonly noCoarse: GPUTexture;
  /** The trail's coarse map (trailDown), made at the first frame zoomed out to 2 cells per pixel or more. */
  private trailCoarse: { texture: GPUTexture; view: GPUTextureView } | undefined;
  /**
   * What the trail's coarse map holds: it is filled again only when the trail changed (a step, or a change that the
   * simulation's revision counts), or the level. A paused simulation keeps it.
   */
  private trailHolds: { sim: Simulation; trail: GPUTexture; step: number; revision: number; level: number } | undefined;
  /**
   * The pass that fills it, built without blocking at the first frame zoomed out (ADR 0105): most frames are not. A
   * frame zoomed out waits for it as for the render pass.
   */
  private readonly trailDown: LaterPipeline;
  private readonly module: GPUShaderModule;
  private readonly heightPipelines: [LaterPipeline, LaterPipeline];
  private readonly heightSampler: GPUSampler;
  private readonly uniform: GPUBuffer;
  private readonly data = new ArrayBuffer(VIEW_BYTES);
  /**
   * By trail texture, then by scent texture, then by occupancy buffer. The trail and the scent of the view alternate
   * between two textures together, but the picture of the tubes is one trail texture for both (ADR 0034), so the trail
   * does not name the scent. The textures are weak keys: a texture that its simulation freed leaves no group behind.
   * A group is made anew when the bloom, its sampler or the outline distances of the electrodes are another one
   * (encode()), and its pass of the film when the slime field is another one.
   */
  private groups = new WeakMap<GPUTexture, WeakMap<GPUTexture, Map<GPUBuffer, Groups>>>();
  /** Gel height field: one texel per cell plus a one-cell border (render.wgsl `heightField`). */
  private heights: { texture: GPUTexture; view: GPUTextureView } | undefined;
  private frame = 0;
  overlays = true;

  constructor(
    private readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
    private readonly format: GPUTextureFormat,
    /**
     * For tests: another version of the render shader, which then draws every frame as the code before the scent view
     * drew it (the pipelines without the view, whatever the settings say).
     */
    private readonly fixed?: string,
  ) {
    const module = device.createShaderModule({ code: fixed ?? renderWgsl });
    this.module = module;
    const F = GPUShaderStage.FRAGMENT;
    const storage = (binding: number): GPUBindGroupLayoutEntry => ({
      binding,
      visibility: F,
      buffer: { type: 'read-only-storage' },
    });
    // Explicit, so one bind group serves the pipelines with and without the environment.
    this.layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(2),
        storage(3),
        { binding: 4, visibility: F, texture: { sampleType: 'float' } },
        { binding: 5, visibility: F, sampler: { type: 'filtering' } },
        { binding: 6, visibility: F, texture: { sampleType: 'float' } },
        { binding: 7, visibility: F, sampler: { type: 'filtering' } },
        storage(8),
        { binding: 9, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 10, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 11, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 12, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 13, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(16),
        { binding: 15, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 17, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 20, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 21, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    // The pass of the map of the growth front: the view, the trail, the stamps and the front field.
    this.frontLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(14),
        storage(19),
      ],
    });
    // The pass of the map of the film: the view, the trail for the size of the grid, the walls and the slime field.
    this.filmLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(2),
        storage(14),
        storage(18),
      ],
    });
    this.filmDownLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        { binding: 15, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.downLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(2),
        { binding: 9, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.noCoarse = device.createTexture({
      size: [1, 1],
      format: COARSE_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING,
    });
    this.heightLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(2),
        storage(8),
        { binding: 21, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    // The pass of the mean of the agents per cell: the view, the trail for the strains of the agents that stayed, the
    // counts, the occupancy and the mean of before.
    this.meanLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: F, buffer: { type: 'uniform' } },
        { binding: 1, visibility: F, texture: { sampleType: 'unfilterable-float' } },
        storage(3),
        storage(8),
        { binding: 21, visibility: F, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.meanPass = new LaterPipeline(device, () => ({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.meanLayout] }),
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'countMean', targets: [{ format: MEAN_FORMAT }] },
    }));
    this.noMean = device.createTexture({ size: [1, 1], format: MEAN_FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING });
    this.noMeanView = this.noMean.createView();
    const height = (env: boolean) =>
      new LaterPipeline(device, () => ({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.heightLayout] }),
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: 'heightField',
          targets: [{ format: HEIGHT_FORMAT }],
          constants: { ENV: Number(env) },
        },
      }));
    const render = (env: boolean) =>
      new LaterPipeline(device, () => renderPipeline(device, module, this.layout, format, env));
    this.pipelines = [render(false), render(true)];
    this.heightPipelines = [height(false), height(true)];
    this.trailDown = new LaterPipeline(device, () => ({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.downLayout] }),
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'trailDown', targets: [{ format: TRAIL_FORMAT }] },
    }));
    this.heightSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.uniform = device.createBuffer({ size: VIEW_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /**
   * Draws one frame to the canvas, and says what it drew: nothing while the base of the picture is still being built,
   * a part of it while the scent view, the film or the skirt is.
   */
  draw(f: Frame): Drawn {
    // The canvas keeps what it shows until the render pass is built. The frame starts the build of the other
    // pipelines that it draws meanwhile.
    if (!this.passesOf(f)) {
      void this.ready(f.sim, f.settings, f.view, false).catch(() => undefined);
      return 'none';
    }
    const { width, height } = this.context.canvas;
    return this.encode(this.context.getCurrentTexture(), width, height, f);
  }

  /**
   * The render pass and, in the gel style, the height pass of the variant that the frame draws, once they are built;
   * the first ask starts their build. Undefined until then.
   */
  private passesOf(
    f: Frame,
  ): { base: GPURenderPipeline; gel: GPURenderPipeline | null; down: GPURenderPipeline | null } | undefined {
    // Without food, light or walls the environment code would only cost time: the variant without it draws the same
    // pixels.
    const variant = f.sim.hasEnvironment ? 1 : 0;
    const base = this.pipelines[variant].now();
    const gel = f.settings.style === 'gel' ? this.heightPipelines[variant].now() : null;
    // Zoomed out, a pixel reads the trail from a coarser map (trailDown in render.wgsl).
    const down = trailLevel(f.view.scale) > 0 ? this.trailDown.now() : null;
    return base && gel !== undefined && down !== undefined ? { base, gel, down } : undefined;
  }

  /**
   * Starts the build of the pipelines that a frame of `sim` with these settings and this view draws, without blocking
   * (ADR 0105), and resolves when they are built. The base of the picture: the render pass of its variant, the height
   * pass of the gel and the pass of the coarse map of the trail. `whole`: also the film, the skirt and the scent view
   * when the frame shows them; a frame starts their build once it draws the base (encode()). All builds start at once.
   * A paint during the wait can change what the frame draws (the variant with the environment, the film), and so can
   * a zoom: the engine changes its view in place (Engine.zoomAt()), and a view zoomed out reads the coarse map of the
   * trail. Then it waits again, until nothing changed meanwhile.
   */
  async ready(sim: Simulation, settings: Settings, view: View, whole = true): Promise<void> {
    const parts = whole && this.fixed === undefined;
    const drawn = () => {
      const variant: 0 | 1 = sim.hasEnvironment ? 1 : 0;
      const down = trailLevel(view.scale) > 0;
      return { variant, down, ...(parts ? this.slimeParts(sim, settings) : { filmy: false, fanned: false }) };
    };
    for (;;) {
      const { variant, down, filmy, fanned } = drawn();
      const builds: Promise<unknown>[] = [this.pipelines[variant].wait()];
      if (settings.style === 'gel') builds.push(this.heightPipelines[variant].wait());
      if (detailed(settings)) builds.push(this.meanPass.wait());
      if (down) builds.push(this.trailDown.wait());
      if (filmy) builds.push(this.slimeNow(true));
      if (fanned) builds.push(this.frontNow(true));
      if (parts && settings.showScent) builds.push(this.scentNow(true), this.viewNow(fanned ? 2 : filmy ? 1 : 0, true));
      await Promise.all(builds);
      const now = drawn();
      const same = now.variant === variant && now.down === down && now.filmy === filmy && now.fanned === fanned;
      if (sim.destroyed || same) return;
    }
  }

  /**
   * What a frame of `sim` draws of the slime with these settings: the film (ADR 0055, decision 8; ADR 0057) and the
   * skirt of the growth front (ADR 0060), each while the settings show it and the simulation holds the field. Without a
   * field no cell has a stamp, and the picture is the one without them.
   */
  private slimeParts(sim: Simulation, settings: Settings): { filmy: boolean; fanned: boolean } {
    const held = this.fixed === undefined && sim.slimeField !== undefined && sim.slimeAmount !== undefined;
    return {
      filmy: held && slimeShown(settings),
      fanned: held && sim.slimeFront !== undefined && frontShown(settings),
    };
  }

  /**
   * Renders one frame offscreen and reads it back as RGBA pixels (PNG export, tests). A WebGPU
   * canvas clears its buffer after presentation, so the canvas itself cannot be read later. The caller waits for
   * ready() before it builds the frame: a frame holds textures of the simulation, which can be gone after a wait. It
   * throws when a pipeline of the frame is not built: the picture would be blank or lack a part.
   */
  async capture(f: Frame, width: number, height: number): Promise<ImageData> {
    const texture = this.device.createTexture({
      size: [width, height],
      format: this.format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
    if (this.encode(texture, width, height, f) !== 'whole') {
      texture.destroy();
      throw new Error('A pipeline of the captured frame is not built yet (Renderer.ready()).');
    }
    const pixels = await readPixels(this.device, texture);
    texture.destroy();
    if (this.format === 'bgra8unorm') {
      for (let i = 0; i < pixels.length; i += 4) [pixels[i], pixels[i + 2]] = [pixels[i + 2] ?? 0, pixels[i] ?? 0];
    }
    return new ImageData(pixels, width, height);
  }

  /**
   * What the frame drew (Drawn): a part while it draws without the scent view, the film or the skirt that it asks for,
   * as their pipelines are still being built.
   */
  private encode(target: GPUTexture, width: number, height: number, f: Frame): Drawn {
    const { sim } = f;
    const passes = this.passesOf(f);
    if (!passes) return 'none';
    const { base, gel, down: trailDown } = passes;
    const variant = sim.hasEnvironment ? 1 : 0;
    sim.syncShape();
    // Collision mode keeps the occupancy up to date (WebGPU allocates it with every simulation).
    const occupancy = f.settings.collisions;
    const { exposure, black, strand } = f;
    // The stream of the plasm, while the view draws the grains: with the picture of the tubes or without it (ADR 0095).
    const stream = sim.streamTexture;
    // The film of the slime and the skirt of the growth front, while the settings show them and the simulation holds
    // the field (slimeParts()).
    const [stamps, amounts, fronts] = [sim.slimeField, sim.slimeAmount, sim.slimeFront];
    const { filmy, fanned } = this.slimeParts(sim, f.settings);
    // The skirt of the growth front (ADR 0060) has pipelines of its own, with the code of the film in them: a frame
    // without the skirt pays nothing for it. With the film it waits for the passes of the maps of the film.
    const wet = filmy ? this.slimeNow() : undefined;
    const frontReady = fanned ? this.frontNow() : undefined;
    const grown = frontReady && (!filmy || wet) ? frontReady : undefined;
    // The trail that the frame draws: the picture of the tubes while the settings show it (ADR 0034), and with it the
    // factors of the radius of its tubes, for the veins (ADR 0099).
    const trail = sim.pictureTexture;
    const veins = sim.veinTexture;
    // Detail from agents (ADR 0113): the mean of the agents per cell takes the agents of each new step once, in a frame
    // that draws the detail. A new mean, and the mean of a new simulation, start as the plain mean of their frames
    // (meanShare()). The mean stays while the setting is above 0, also in a style without the detail, as the fit
    // counts it.
    if (f.settings.detail <= 0) this.freeMean();
    const mean = f.settings.detail > 0 ? this.meanFor(trail) : undefined;
    const meanPass = mean && detailed(f.settings) ? this.meanPass.now() : undefined;
    const held = this.meanHolds;
    const meanDue = meanPass !== undefined && !(held?.sim === sim && held.step === sim.step);
    const updates = held?.sim === sim ? held.updates : 0;
    packView(
      this.data,
      width,
      height,
      f.view,
      exposure,
      black,
      f.settings,
      this.frame++,
      this.overlays,
      occupancy,
      strand,
      stream ? sim.step : undefined,
      sim.hasElectrodes,
      (wet ?? grown) ? sim.step : undefined,
      veins !== undefined,
      f.gains,
      meanShare(updates),
    );
    this.device.queue.writeBuffer(this.uniform, 0, this.data);

    // The map after the step's diffusion in either order of a step, trail and scent alike (ADR 0027). The trail is the
    // picture of the tubes while the settings show it (ADR 0034): every map below is made from the trail that is drawn.
    const { scent } = sim.viewTextures;
    const occ = sim.occupancy;
    const heights = this.heightsFor(trail);
    const scented = f.settings.showScent && this.fixed === undefined;
    const view = scented ? this.scentNow() : undefined;
    // The render pass with the scent view is built for what lies below the view in this frame (ADR 0060, decision
    // 11): the skirt with the film, the film, or the picture alone.
    const below: Below = fanned ? 2 : filmy ? 1 : 0;
    const over = scented ? this.viewNow(below) : undefined;
    const coarse = view ? this.coarseFor(trail) : undefined;
    // Zoomed out, a pixel reads the trail from a coarser map, filled below (trailDown in render.wgsl).
    const trailMap = trailLevel(f.view.scale);
    const trailCoarse = trailMap > 0 ? this.trailCoarseFor(trail) : undefined;
    // The maps of the film, made before the bind group that holds them.
    const film = wet ? this.filmFor(trail) : undefined;
    const filmCoarse = wet && trailMap > 0 ? this.filmCoarseFor(trail) : undefined;
    const young = grown ? this.youngFor(trail) : undefined;
    let byScent = this.groups.get(trail);
    if (!byScent) {
      byScent = new WeakMap();
      this.groups.set(trail, byScent);
    }
    let byOcc = byScent.get(scent);
    if (!byOcc) {
      byOcc = new Map();
      byScent.set(scent, byOcc);
    }
    let cached = byOcc.get(occ);
    const meanView = mean?.view ?? this.noMeanView;
    // Without a pole the simulation holds no outline distances of the electrodes (ADR 0058), and no pass reads their
    // binding then: those of walls and food stand in.
    const poles = sim.poleField ?? sim.shape;
    if (
      cached?.bloom !== f.bloom ||
      cached.sampler !== f.sampler ||
      cached.poles !== poles ||
      cached.stream !== stream ||
      cached.veins !== veins ||
      cached.mean !== meanView
    ) {
      const trailView = trail.createView();
      const scentView = scent.createView();
      const group = this.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: trailView },
          { binding: 2, resource: { buffer: sim.shape } },
          { binding: 3, resource: { buffer: sim.counts } },
          { binding: 4, resource: f.bloom },
          { binding: 5, resource: f.sampler },
          { binding: 6, resource: heights },
          { binding: 7, resource: this.heightSampler },
          { binding: 8, resource: { buffer: occ } },
          // The scent of the same state as the trail: both come from Simulation.viewTextures (ADR 0027).
          { binding: 9, resource: scentView },
          { binding: 10, resource: this.coarse?.view ?? this.noCoarse.createView() },
          { binding: 11, resource: this.trailCoarse?.view ?? this.noCoarse.createView() },
          // The stream of the grains, with the picture of the tubes or without it (Groups.stream).
          { binding: 12, resource: (stream ?? this.noCoarse).createView() },
          // The factors of the radius of the tubes, for the veins (ADR 0099). A frame without the veins reads none.
          { binding: 13, resource: (veins ?? this.noCoarse).createView() },
          // The outline distances of the electrodes (ADR 0058).
          { binding: 16, resource: { buffer: poles } },
          // The maps of the film of the slime (ADR 0057). A frame without the film reads none of them.
          { binding: 15, resource: this.film?.view ?? this.noCoarse.createView() },
          { binding: 17, resource: this.filmCoarse?.view ?? this.noCoarse.createView() },
          // The map of the growth front (ADR 0060).
          { binding: 20, resource: this.young?.view ?? this.noCoarse.createView() },
          // The mean of the agents per cell (ADR 0113). A frame without the detail reads none.
          { binding: 21, resource: meanView },
        ],
      });
      const heightGroup = this.device.createBindGroup({
        layout: this.heightLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: trailView },
          { binding: 2, resource: { buffer: sim.shape } },
          { binding: 8, resource: { buffer: occ } },
          { binding: 21, resource: meanView },
        ],
      });
      const down = this.device.createBindGroup({
        layout: this.downLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: trailView },
          { binding: 2, resource: { buffer: sim.shape } },
          { binding: 9, resource: scentView },
        ],
      });
      cached = {
        group,
        heights: heightGroup,
        down,
        bloom: f.bloom,
        sampler: f.sampler,
        poles,
        stream,
        veins,
        mean: meanView,
      };
      byOcc.set(occ, cached);
    }
    if (wet && stamps && amounts && cached.film?.stamps !== stamps) {
      const group = this.device.createBindGroup({
        layout: this.filmLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: trail.createView() },
          { binding: 2, resource: { buffer: sim.shape } },
          { binding: 14, resource: { buffer: stamps } },
          { binding: 18, resource: { buffer: amounts } },
        ],
      });
      cached.film = { group, stamps };
    }
    if (grown && young && stamps && fronts && cached.front?.stamps !== stamps) {
      const group = this.device.createBindGroup({
        layout: this.frontLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: trail.createView() },
          { binding: 14, resource: { buffer: stamps } },
          { binding: 19, resource: { buffer: fronts } },
        ],
      });
      cached.front = { group, stamps };
    }
    const enc = this.device.createCommandEncoder();
    // The mean of the agents per cell (countMean in render.wgsl), before the passes that read it: a pass cannot read
    // the texture that it writes, so it writes the other one, and the copy goes back.
    if (meanDue && mean) {
      this.meanHolds = { sim, step: sim.step, updates: updates + 1 };
      cached.meanUpdate ??= this.device.createBindGroup({
        layout: this.meanLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: trail.createView() },
          { binding: 3, resource: { buffer: sim.counts } },
          { binding: 8, resource: { buffer: occ } },
          { binding: 21, resource: mean.view },
        ],
      });
      const update = enc.beginRenderPass({
        colorAttachments: [{ view: mean.nextView, loadOp: 'clear', storeOp: 'store' }],
      });
      update.setPipeline(meanPass);
      update.setBindGroup(0, cached.meanUpdate);
      update.draw(3);
      update.end();
      enc.copyTextureToTexture({ texture: mean.next }, { texture: mean.texture }, [trail.width, trail.height]);
    }
    // The gel style samples its height field nine times per pixel: once per frame at grid
    // resolution here, instead of nine full trail filters per pixel.
    if (gel) {
      const pre = enc.beginRenderPass({ colorAttachments: [{ view: heights, loadOp: 'clear', storeOp: 'store' }] });
      pre.setPipeline(gel);
      pre.setBindGroup(0, cached.heights);
      pre.draw(3);
      pre.end();
    }
    const kept = this.trailHolds;
    if (
      trailCoarse &&
      !(
        kept?.sim === sim &&
        kept.trail === trail &&
        kept.step === sim.step &&
        kept.revision === sim.revision &&
        kept.level === trailMap
      )
    ) {
      this.trailHolds = { sim, trail, step: sim.step, revision: sim.revision, level: trailMap };
      const down = enc.beginRenderPass({
        colorAttachments: [{ view: trailCoarse, loadOp: 'clear', storeOp: 'store' }],
      });
      down.setViewport(0, 0, levelSize(trail.width, trailMap), levelSize(trail.height, trailMap), 0, 1);
      if (!trailDown) throw new Error('The pass of the coarse map of the trail is not built.');
      down.setPipeline(trailDown);
      down.setBindGroup(0, cached.down);
      down.draw(3);
      down.end();
    }
    const boundary = BOUNDARIES.indexOf(f.settings.boundary);
    // The map of the film of the slime, filled once for each state of the slime that a frame draws (slimeFilm in
    // render.wgsl): after a step or a stroke, and when the life time, the arena or the walls in the picture are
    // others. Zoomed out, the frame reads a coarser map of it, filled from it (slimeDown).
    if (wet && film && stamps && cached.film) {
      const now: FilmState = {
        sim,
        stamps,
        step: sim.step,
        revision: sim.revision,
        life: slimeSteps(f.settings),
        boundary,
        variant,
        overlays: this.overlays,
      };
      const same = (held: FilmState | undefined) =>
        held !== undefined && (Object.keys(now) as (keyof FilmState)[]).every((k) => held[k] === now[k]);
      if (!same(this.filmHolds)) {
        this.filmHolds = now;
        const fill = enc.beginRenderPass({ colorAttachments: [{ view: film, loadOp: 'clear', storeOp: 'store' }] });
        fill.setPipeline(wet.film[variant]);
        fill.setBindGroup(0, cached.film.group);
        fill.draw(3);
        fill.end();
      }
      if (filmCoarse && !(same(this.filmCoarseHolds) && this.filmCoarseHolds?.level === trailMap)) {
        this.filmCoarseHolds = { ...now, level: trailMap };
        cached.filmDown ??= this.device.createBindGroup({
          layout: this.filmDownLayout,
          entries: [
            { binding: 0, resource: { buffer: this.uniform } },
            { binding: 1, resource: trail.createView() },
            { binding: 15, resource: film },
          ],
        });
        const down = enc.beginRenderPass({
          colorAttachments: [{ view: filmCoarse, loadOp: 'clear', storeOp: 'store' }],
        });
        down.setViewport(0, 0, levelSize(trail.width, trailMap), levelSize(trail.height, trailMap), 0, 1);
        down.setPipeline(wet.down);
        down.setBindGroup(0, cached.filmDown);
        down.draw(3);
        down.end();
      }
    }
    // The map of the growth front, filled once for each state that a frame draws (frontMap in render.wgsl).
    if (grown && young && stamps && cached.front) {
      const now = { sim, stamps, step: sim.step, revision: sim.revision, life: slimeSteps(f.settings) };
      const held = this.youngHolds;
      if (!(held && (Object.keys(now) as (keyof typeof now)[]).every((k) => held[k] === now[k]))) {
        this.youngHolds = now;
        const fill = enc.beginRenderPass({ colorAttachments: [{ view: young, loadOp: 'clear', storeOp: 'store' }] });
        fill.setPipeline(grown.map);
        fill.setBindGroup(0, cached.front.group);
        fill.draw(3);
        fill.end();
      }
    }
    // Zoomed out, the scent view reads a coarser map of the scent, filled here (scentDown in render.wgsl).
    const level = scentLevel(f.view.scale);
    const holds = this.coarseHolds;
    // The share of a texel that holds scent changes only with the shape, the level or the arena; steps change only
    // the scent, and they leave none in walls or outside the dish (render.wgsl SUM_ONLY).
    const shaped =
      holds?.sim === sim && holds.revision === sim.revision && holds.level === level && holds.boundary === boundary;
    if (view && coarse && level > 0 && !(shaped && holds.step === sim.step)) {
      this.coarseHolds = { sim, step: sim.step, revision: sim.revision, level, boundary };
      const down = enc.beginRenderPass({
        colorAttachments: [{ view: coarse, loadOp: shaped ? 'load' : 'clear', storeOp: 'store' }],
      });
      down.setViewport(0, 0, scentLevelSize(trail.width, level), scentLevelSize(trail.height, level), 0, 1);
      down.setPipeline(shaped ? view.sum : view.down);
      down.setBindGroup(0, cached.down);
      down.draw(3);
      down.end();
    }
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }],
    });
    // The scent view lies over the film and the skirt. The frame draws the view once its maps, its render pass and the
    // passes of what lies below it are built. Until then the frame draws without the view, and nothing below it goes.
    const lies = below === 2 ? grown !== undefined : below === 1 ? wet !== undefined : true;
    const top = view && lies ? over : undefined;
    const parts = top ?? grown?.render ?? wet?.render;
    pass.setPipeline(parts ? parts[variant] : base);
    pass.setBindGroup(0, cached.group);
    pass.draw(3);
    pass.end();
    this.device.queue.submit([enc.finish()]);
    return !(scented && !top) && !(filmy && !wet) && !(fanned && !grown) ? 'whole' : 'part';
  }

  /**
   * The pipelines of the scent view once they are built, else undefined; the first call starts their build, without
   * blocking. `wait`: resolves when they are built (exports and tests).
   */
  private scentNow(): ScentPipelines | undefined;
  private scentNow(wait: true): Promise<ScentPipelines>;
  private scentNow(wait = false): ScentPipelines | undefined | Promise<ScentPipelines> {
    if (!this.scentBuild) {
      const { device, module } = this;
      const fill = (sum: boolean) =>
        device.createRenderPipelineAsync({
          layout: device.createPipelineLayout({ bindGroupLayouts: [this.downLayout] }),
          vertex: { module, entryPoint: 'vs' },
          fragment: {
            module,
            entryPoint: 'scentDown',
            constants: { SUM_ONLY: sum ? 1 : 0 },
            // The sum writes the scent alone and keeps the share.
            targets: [
              { format: COARSE_FORMAT, writeMask: sum ? GPUColorWrite.RED | GPUColorWrite.GREEN : GPUColorWrite.ALL },
            ],
          },
        });
      this.scentBuild = Promise.all([fill(false), fill(true)]).then(([down, sum]) => (this.scent = { down, sum }));
      // A failed build shows in the next frame that asks for the view.
      this.scentBuild.catch((err: unknown) => (this.scentError = err instanceof Error ? err : new Error(String(err))));
    }
    if (this.scentError) throw this.scentError;
    return wait ? this.scentBuild : this.scent;
  }

  private scentError: Error | undefined;

  /**
   * The pipelines of the film of the slime once they are built, else undefined; the first call starts their build,
   * without blocking, as scentNow() does. `wait`: resolves when they are built (exports and tests).
   */
  private slimeNow(): SlimePipelines | undefined;
  private slimeNow(wait: true): Promise<SlimePipelines>;
  private slimeNow(wait = false): SlimePipelines | undefined | Promise<SlimePipelines> {
    if (!this.slimeBuild) {
      const { device, module, layout, format } = this;
      const render = (env: boolean) =>
        device.createRenderPipelineAsync(renderPipeline(device, module, layout, format, env, 'SLIME'));
      const map = (entryPoint: string, uses: GPUBindGroupLayout, env?: boolean) =>
        device.createRenderPipelineAsync({
          layout: device.createPipelineLayout({ bindGroupLayouts: [uses] }),
          vertex: { module, entryPoint: 'vs' },
          fragment: {
            module,
            entryPoint,
            targets: [{ format: FILM_FORMAT }],
            ...(env === undefined ? {} : { constants: { ENV: Number(env) } }),
          },
        });
      this.slimeBuild = Promise.all([
        render(false),
        render(true),
        map('slimeFilm', this.filmLayout, false),
        map('slimeFilm', this.filmLayout, true),
        map('slimeDown', this.filmDownLayout),
      ]).then(([off, on, bare, walled, down]) => (this.slime = { render: [off, on], film: [bare, walled], down }));
      // A failed build shows in the next frame that asks for the film.
      this.slimeBuild.catch((err: unknown) => (this.slimeError = err instanceof Error ? err : new Error(String(err))));
    }
    if (this.slimeError) throw this.slimeError;
    return wait ? this.slimeBuild : this.slime;
  }

  private slimeError: Error | undefined;

  /**
   * The pipelines of the skirt of the growth front once they are built, else undefined; the first call starts their
   * build, without blocking, as slimeNow() does. `wait`: resolves when they are built (exports and tests).
   */
  private frontNow(): FrontPipelines | undefined;
  private frontNow(wait: true): Promise<FrontPipelines>;
  private frontNow(wait = false): FrontPipelines | undefined | Promise<FrontPipelines> {
    if (!this.frontBuild) {
      const { device, module, layout, format } = this;
      const render = (env: boolean) =>
        device.createRenderPipelineAsync(renderPipeline(device, module, layout, format, env, 'FRONT'));
      const map = device.createRenderPipelineAsync({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.frontLayout] }),
        vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'frontMap', targets: [{ format: FRONT_FORMAT }] },
      });
      this.frontBuild = Promise.all([render(false), render(true), map]).then(
        ([off, on, filled]) => (this.frontPasses = { render: [off, on], map: filled }),
      );
      // A failed build shows in the next frame that asks for the skirt.
      this.frontBuild.catch((err: unknown) => (this.fanError = err instanceof Error ? err : new Error(String(err))));
    }
    if (this.fanError) throw this.fanError;
    return wait ? this.frontBuild : this.frontPasses;
  }

  private fanError: Error | undefined;

  /**
   * The render passes with the scent view over what lies below it (`below`), once they are built, else undefined; the
   * first call starts their build, without blocking. `wait`: resolves when they are built.
   */
  private viewNow(below: Below): Variants | undefined;
  private viewNow(below: Below, wait: true): Promise<Variants>;
  private viewNow(below: Below, wait = false): Variants | undefined | Promise<Variants> {
    const set = this.viewed[below];
    if (!set.build) {
      const { device, module, layout, format } = this;
      const part = VIEW_PARTS[below];
      const render = (env: boolean) =>
        device.createRenderPipelineAsync(renderPipeline(device, module, layout, format, env, part));
      set.build = Promise.all([render(false), render(true)]).then(([off, on]) => (set.ready = [off, on]));
      set.build.catch((err: unknown) => (set.error = err instanceof Error ? err : new Error(String(err))));
    }
    if (set.error) throw set.error;
    return wait ? set.build : set.ready;
  }

  /** The scent view's coarse map for a trail of this size (half its sides, rounded up), made anew with the size. */
  private coarseFor(trail: GPUTexture): GPUTextureView {
    const [width, height] = [scentLevelSize(trail.width, 1), scentLevelSize(trail.height, 1)];
    if (this.coarse?.texture.width !== width || this.coarse.texture.height !== height) {
      this.coarse?.texture.destroy();
      const texture = this.device.createTexture({
        size: [width, height],
        format: COARSE_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.coarse = { texture, view: texture.createView() };
      this.coarseHolds = undefined;
      this.groups = new WeakMap();
    }
    return this.coarse.view;
  }

  /** The trail's coarse map for a trail of this size (half its sides, rounded up), made anew with the size. */
  private trailCoarseFor(trail: GPUTexture): GPUTextureView {
    const [width, height] = [levelSize(trail.width, 1), levelSize(trail.height, 1)];
    if (this.trailCoarse?.texture.width !== width || this.trailCoarse.texture.height !== height) {
      this.trailCoarse?.texture.destroy();
      const texture = this.device.createTexture({
        size: [width, height],
        format: TRAIL_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.trailCoarse = { texture, view: texture.createView() };
      this.trailHolds = undefined;
      this.groups = new WeakMap();
    }
    return this.trailCoarse.view;
  }

  /** The map of the film of the slime for a trail of this size (one texel per cell), made anew with the size. */
  private filmFor(trail: GPUTexture): GPUTextureView {
    if (this.film?.texture.width !== trail.width || this.film.texture.height !== trail.height) {
      this.film?.texture.destroy();
      const texture = this.device.createTexture({
        size: [trail.width, trail.height],
        format: FILM_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.film = { texture, view: texture.createView() };
      [this.filmHolds, this.filmCoarseHolds] = [undefined, undefined];
      this.groups = new WeakMap();
    }
    return this.film.view;
  }

  /** The map of the growth front for a trail of this size (texels of 2^FRONT_LEVEL cells), made anew with the size. */
  private youngFor(trail: GPUTexture): GPUTextureView {
    const [width, height] = [levelSize(trail.width, FRONT_LEVEL), levelSize(trail.height, FRONT_LEVEL)];
    if (this.young?.texture.width !== width || this.young.texture.height !== height) {
      this.young?.texture.destroy();
      const texture = this.device.createTexture({
        size: [width, height],
        format: FRONT_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.young = { texture, view: texture.createView() };
      this.youngHolds = undefined;
      this.groups = new WeakMap();
    }
    return this.young.view;
  }

  /** The coarse map of the film for a trail of this size (half its sides, rounded up), made anew with the size. */
  private filmCoarseFor(trail: GPUTexture): GPUTextureView {
    const [width, height] = [levelSize(trail.width, 1), levelSize(trail.height, 1)];
    if (this.filmCoarse?.texture.width !== width || this.filmCoarse.texture.height !== height) {
      this.filmCoarse?.texture.destroy();
      const texture = this.device.createTexture({
        size: [width, height],
        format: FILM_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.filmCoarse = { texture, view: texture.createView() };
      this.filmCoarseHolds = undefined;
      this.groups = new WeakMap();
    }
    return this.filmCoarse.view;
  }

  /** The mean of the agents per cell for a trail of this size (Detail from agents), made anew when the size changes. */
  private meanFor(trail: GPUTexture) {
    if (this.mean?.texture.width !== trail.width || this.mean.texture.height !== trail.height) {
      this.freeMean();
      const make = (usage: number) =>
        this.device.createTexture({ size: [trail.width, trail.height], format: MEAN_FORMAT, usage });
      const texture = make(GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST);
      const next = make(GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC);
      this.mean = { texture, view: texture.createView(), next, nextView: next.createView() };
      this.meanHolds = undefined;
      this.groups = new WeakMap();
    }
    return this.mean;
  }

  /** Frees the mean of the agents per cell: a frame with Detail from agents at 0 needs no memory for it. */
  private freeMean(): undefined {
    if (this.mean) {
      this.mean.texture.destroy();
      this.mean.next.destroy();
      this.mean = undefined;
      this.meanHolds = undefined;
      this.groups = new WeakMap();
    }
    return undefined;
  }

  /** The gel height field for a trail of this size, made anew when the size changes. */
  private heightsFor(trail: GPUTexture): GPUTextureView {
    const [width, height] = [trail.width + 2, trail.height + 2];
    if (this.heights?.texture.width !== width || this.heights.texture.height !== height) {
      this.heights?.texture.destroy();
      const texture = this.device.createTexture({
        size: [width, height],
        format: HEIGHT_FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.heights = { texture, view: texture.createView() };
      this.groups = new WeakMap();
    }
    return this.heights.view;
  }

  /** Bind groups hold textures of one Simulation; drop them when it is replaced. */
  /**
   * For tests: the mean of the agents per cell (Detail from agents, ADR 0113), 4 lanes per cell, or none. The texture
   * that the pass writes holds the same values as the mean after its copy.
   */
  async readMean(): Promise<Float32Array | undefined> {
    if (!this.mean) return undefined;
    const { width, height } = this.mean.next;
    const row = Math.ceil((width * 8) / 256) * 256; // 4 halves per texel; copyTextureToBuffer needs 256-byte rows
    const dst = this.device.createBuffer({
      size: row * height,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    const enc = this.device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: this.mean.next }, { buffer: dst, bytesPerRow: row }, [width, height]);
    this.device.queue.submit([enc.finish()]);
    await dst.mapAsync(GPUMapMode.READ);
    const mapped = dst.getMappedRange();
    const out = new Float32Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      const halves = new Uint16Array(mapped, y * row, width * 4);
      for (let i = 0; i < width * 4; i++) out[y * width * 4 + i] = fromHalf(halves[i] ?? 0);
    }
    dst.destroy();
    return out;
  }

  forget() {
    this.groups = new WeakMap();
    this.coarseHolds = undefined;
    this.trailHolds = undefined;
    [this.filmHolds, this.filmCoarseHolds] = [undefined, undefined];
    this.youngHolds = undefined;
    this.meanHolds = undefined;
  }

  destroy() {
    this.uniform.destroy();
    this.freeMean();
    this.noMean.destroy();
    this.heights?.texture.destroy();
    this.coarse?.texture.destroy();
    this.trailCoarse?.texture.destroy();
    this.film?.texture.destroy();
    this.filmCoarse?.texture.destroy();
    this.young?.texture.destroy();
    this.noCoarse.destroy();
  }
}

/** An IEEE 754 half float, as its 16 bits, as a number. */
export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return sign * m * 2 ** -24;
  if (e === 31) return m ? NaN : sign * Infinity;
  return sign * (1 + m / 1024) * 2 ** (e - 15);
}
