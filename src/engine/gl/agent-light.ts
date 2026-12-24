import {
  crowdGroup,
  LIGHT_BYTES,
  packLight,
  restedPlaces,
  TRACE,
  traceLayers,
  tracePlaces,
  traceReach,
  traceTarget,
  type LightInput,
} from '../exposure-trace';
import { allOrNothing, clear, destroyTarget, target, textures, uniformBlock, type GL, type Target } from './gl';
import { LIGHT_BINDING, type LightPrograms, type Program } from './programs';

// The WebGL2 passes of the style Agents only with one agent per cell (glsl/agent-light.vert and .frag), as
// ../agent-light.ts does them on WebGPU. The simulation owns the memory of places (GlTrace), the backend the light.

/** What the memory needs to know of its simulation. */
export interface TraceScene {
  grid: readonly [number, number];
  wrap: boolean;
  strains: readonly { stepSize: number }[];
}

/**
 * The last places of every agent, by its slot, which is its id. A pass must not read the texture that it writes, also
 * not another part of it, so the even layers lie in one texture and the odd ones in the other, one above the other.
 */
export class GlTrace {
  readonly places: number;
  readonly layers: number;
  readonly halves: [Target, Target];
  /** The layer of the present places. */
  head = 0;
  /** Counts the changes of the memory: the maps of the crowd are made anew when it changed. */
  revision = 0;
  /** The number of steps of the state that the memory holds last, if any. */
  private held: number | undefined;

  /** `width`, `rows`: the texture of the agents. */
  constructor(
    private readonly gl: GL,
    private readonly program: Program,
    readonly slots: number,
    readonly width: number,
    readonly rows: number,
  ) {
    this.places = tracePlaces(slots);
    this.layers = traceLayers(this.places);
    this.halves = allOrNothing(gl, (keep) => {
      const half = () => keep(target(gl, width, (rows * this.layers) / 2, gl.RG32UI));
      return [half(), half()];
    });
  }

  /** The state changed other than by a step (a reset, writeAgent()): the next record() starts the memory anew. */
  forget() {
    this.held = undefined;
  }

  /** Whether the memory ends at the state after `step` steps. */
  holds(step: number): boolean {
    return this.held === step;
  }

  /** Writes the places of the state after `step` steps, from `agents` (agent-light.ts record()). */
  record(agents: WebGLTexture, step: number, s: TraceScene) {
    const { gl, program: p, layers, rows } = this;
    const anew = this.held === undefined || this.held !== step - 1;
    this.head = (this.head + 1) % layers;
    this.held = step;
    this.revision++;
    gl.useProgram(p.program);
    gl.uniform1i(p.loc('slots'), this.slots);
    gl.uniform1i(p.loc('agentWidth'), this.width);
    gl.uniform1i(p.loc('places'), anew ? restedPlaces(this.places, step) : this.places);
    gl.uniform1i(p.loc('fill'), anew ? 1 : 0);
    gl.uniform1i(p.loc('periodic'), s.wrap ? 1 : 0);
    gl.uniform2f(p.loc('grid'), ...s.grid);
    gl.uniform1f(p.loc('reach'), traceReach(s.strains));
    const write = (layer: number) => {
      const before = (layer + layers - 1) % layers;
      const [here, other] = layer % 2 === 0 ? this.halves : [this.halves[1], this.halves[0]];
      const row = (layer >> 1) * rows;
      gl.bindFramebuffer(gl.FRAMEBUFFER, here.fbo);
      gl.viewport(0, row, this.width, rows);
      textures(gl, p.program, { agentsIn: agents, before: other.texture });
      gl.uniform1i(p.loc('rowsHere'), row);
      gl.uniform1i(p.loc('rowsBefore'), (before >> 1) * rows);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    if (anew) for (let layer = 0; layer < layers; layer++) write(layer);
    else write(this.head);
  }

  destroy() {
    for (const t of this.halves) destroyTarget(this.gl, t);
  }
}

/** Draws the light of the agents into a target as large as the canvas, or a little larger (traceTarget()). */
export class GlAgentLight {
  /** The crowd of each cell, the half of a blur, N and D. */
  private maps: [Target, Target, Target, Target] | undefined;
  private light: Target | undefined;
  private readonly ubo: WebGLBuffer;
  private readonly data = new ArrayBuffer(LIGHT_BYTES);
  /** What the maps of the crowd hold. */
  private mapped: { trace: GlTrace; revision: number } | undefined;

  constructor(private readonly gl: GL) {
    this.ubo = uniformBlock(gl, LIGHT_BYTES, LIGHT_BINDING);
  }

  /** Draws the light of the state that `trace` holds, and returns the target: a lane per strain, a texel per pixel. */
  run(prog: LightPrograms, trace: GlTrace, f: Omit<LightInput, 'places' | 'head' | 'slots'>): Target {
    const { gl } = this;
    const [crowd, half, fine, near] = this.mapsFor(...f.grid);
    const input = { ...f, slots: trace.slots, places: trace.places, head: trace.head };
    const light = this.lightFor(...traceTarget(input));
    const quads = packLight(this.data, input);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, LIGHT_BINDING, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, new Uint8Array(this.data));
    const places = { evenPlaces: trace.halves[0].texture, oddPlaces: trace.halves[1].texture };
    const layout = (p: Program) => {
      gl.uniform1i(p.loc('agentWidth'), trace.width);
      gl.uniform1i(p.loc('agentRows'), trace.rows);
    };
    const add = () => {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE);
    };
    if (this.mapped?.trace !== trace || this.mapped.revision !== trace.revision) {
      this.mapped = { trace, revision: trace.revision };
      clear(gl, crowd);
      gl.useProgram(prog.crowd.program);
      textures(gl, prog.crowd.program, places);
      layout(prog.crowd);
      add();
      gl.drawArrays(gl.POINTS, 0, trace.slots * Math.ceil(trace.places / crowdGroup(trace.slots, trace.places)));
      gl.disable(gl.BLEND);
      const b = prog.blur;
      gl.useProgram(b.program);
      gl.uniform1i(b.loc('periodic'), f.wrap ? 1 : 0);
      const blur = (from: Target, to: Target, axis: number, sigma: number) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
        gl.viewport(0, 0, to.width, to.height);
        textures(gl, b.program, { source: from.texture });
        gl.uniform1i(b.loc('axis'), axis);
        gl.uniform1f(b.loc('sigma'), sigma);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      blur(crowd, half, 0, TRACE.fine);
      blur(half, fine, 1, TRACE.fine);
      blur(crowd, half, 0, TRACE.near);
      blur(half, near, 1, TRACE.near);
      // The samplers of the light read across the edge of a periodic grid.
      for (const t of [fine, near]) {
        gl.bindTexture(gl.TEXTURE_2D, t.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, f.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, f.wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, light.fbo);
    gl.viewport(0, 0, light.width, light.height);
    gl.useProgram(prog.ground.program);
    textures(gl, prog.ground.program, { nearMap: near.texture, fineMap: fine.texture });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(prog.pieces.program);
    textures(gl, prog.pieces.program, { ...places, nearMap: near.texture });
    layout(prog.pieces);
    add();
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, quads);
    gl.disable(gl.BLEND);
    return light;
  }

  private mapsFor(width: number, height: number) {
    if (this.maps?.[0].width === width && this.maps[0].height === height) return this.maps;
    this.dropMaps();
    this.maps = allOrNothing(this.gl, (keep) => {
      const t = (linear: boolean) => keep(target(this.gl, width, height, this.gl.RGBA16F, linear));
      return [t(false), t(false), t(true), t(true)];
    });
    return this.maps;
  }

  private lightFor(width: number, height: number): Target {
    if (this.light?.width !== width || this.light.height !== height) {
      if (this.light) destroyTarget(this.gl, this.light);
      this.light = undefined;
      this.light = target(this.gl, width, height, this.gl.RGBA16F);
    }
    return this.light;
  }

  /** Whether it holds targets. */
  get holds(): boolean {
    return this.maps !== undefined || this.light !== undefined;
  }

  private dropMaps() {
    for (const t of this.maps ?? []) destroyTarget(this.gl, t);
    [this.maps, this.mapped] = [undefined, undefined];
  }

  /** Frees the targets: the look is off, or its simulation is gone. */
  drop() {
    this.dropMaps();
    if (this.light) destroyTarget(this.gl, this.light);
    this.light = undefined;
  }

  destroy() {
    this.drop();
    this.gl.deleteBuffer(this.ubo);
  }
}
