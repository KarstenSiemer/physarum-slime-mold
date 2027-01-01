// Small WebGL2 helpers: programs, float render targets, uniform blocks.
import { OutOfMemoryError } from '../gpu';

export type GL = WebGL2RenderingContext;

/**
 * True if the GL reports that it ran out of memory. Reads every error flag that is set, so an older error of another
 * kind does not hide it. Only for allocations: each call waits for the GPU process.
 */
function outOfMemory(gl: GL): boolean {
  let oom = false;
  for (let e = gl.getError(); e !== gl.NO_ERROR && e !== gl.CONTEXT_LOST_WEBGL; e = gl.getError()) {
    if (e === gl.OUT_OF_MEMORY) oom = true;
  }
  return oom;
}

export function program(gl: GL, vertex: string, fragment: string): WebGLProgram {
  const started = startProgram(gl, vertex, fragment);
  started.check();
  return started.program;
}

/**
 * Compiles and links a program without asking for the result, so a driver with KHR_parallel_shader_compile builds it
 * beside the frames. `done()` says whether it is built (always true without the extension: the first query waits);
 * `check()` throws for a compile or link error. A lost context fails every compile without a log: check() then throws
 * nothing, and the app reports the loss instead (WebGl2Backend.lost).
 */
export function startProgram(gl: GL, vertex: string, fragment: string) {
  const shaders = [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ].map(([type, source]) => {
    const s = gl.createShader(type as number);
    if (!s) throw new Error('createShader failed');
    gl.shaderSource(s, source as string);
    gl.compileShader(s);
    return s;
  });
  const p = gl.createProgram();
  for (const s of shaders) gl.attachShader(p, s);
  gl.linkProgram(p);
  const parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
  return {
    program: p,
    done: () => !parallel || (gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR) as boolean),
    check: () => {
      if (gl.isContextLost() || gl.getProgramParameter(p, gl.LINK_STATUS)) return;
      for (const s of shaders)
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
          throw new Error(`GLSL compile error: ${gl.getShaderInfoLog(s) ?? ''}`);
      throw new Error(`GLSL link error: ${gl.getProgramInfoLog(p) ?? ''}`);
    },
  };
}

/** A texture with its framebuffer, so it can be both drawn into and read. */
export interface Target {
  texture: WebGLTexture;
  fbo: WebGLFramebuffer;
  width: number;
  height: number;
  format: number;
  /** The layers of its texture, if that is an array (layeredTarget()). */
  layers?: number;
  /** Depth and stencil buffer, if the target has one (stencilTarget()). */
  depthStencil?: WebGLRenderbuffer;
}

const FORMATS: Record<number, [number, number]> = {
  [WebGL2RenderingContext.RGBA32F]: [WebGL2RenderingContext.RGBA, WebGL2RenderingContext.FLOAT],
  [WebGL2RenderingContext.RG32F]: [WebGL2RenderingContext.RG, WebGL2RenderingContext.FLOAT],
  [WebGL2RenderingContext.R32F]: [WebGL2RenderingContext.RED, WebGL2RenderingContext.FLOAT],
  [WebGL2RenderingContext.RGBA16F]: [WebGL2RenderingContext.RGBA, WebGL2RenderingContext.HALF_FLOAT],
  [WebGL2RenderingContext.RGBA8]: [WebGL2RenderingContext.RGBA, WebGL2RenderingContext.UNSIGNED_BYTE],
  [WebGL2RenderingContext.R32UI]: [WebGL2RenderingContext.RED_INTEGER, WebGL2RenderingContext.UNSIGNED_INT],
  [WebGL2RenderingContext.RG32UI]: [WebGL2RenderingContext.RG_INTEGER, WebGL2RenderingContext.UNSIGNED_INT],
  [WebGL2RenderingContext.RGBA32UI]: [WebGL2RenderingContext.RGBA_INTEGER, WebGL2RenderingContext.UNSIGNED_INT],
  [WebGL2RenderingContext.R8UI]: [WebGL2RenderingContext.RED_INTEGER, WebGL2RenderingContext.UNSIGNED_BYTE],
};

export function target(gl: GL, width: number, height: number, format: number, linear = false): Target {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
  // Also after the start: a pass that makes a target at its first use lets the engine step the grid down
  // (Engine.outOfMemory()).
  if (outOfMemory(gl)) {
    gl.deleteTexture(texture);
    throw new OutOfMemoryError(`Render target ${width}×${height}: out of memory`);
  }
  const filter = linear ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(texture);
    throw new Error(`Render target ${width}×${height} is incomplete (status 0x${status.toString(16)})`);
  }
  return { texture, fbo, width, height, format };
}

/** A target whose texture is an array: a pass writes its layers at once, layer k as the output at location k. */
export function layeredTarget(gl: GL, width: number, height: number, format: number, layers: number): Target {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, width, height, layers);
  if (outOfMemory(gl)) {
    gl.deleteTexture(texture);
    throw new OutOfMemoryError(`Render target ${width}×${height}×${layers}: out of memory`);
  }
  for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, gl.NEAREST);
  for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, gl.CLAMP_TO_EDGE);
  const t = { texture, width, height, format, layers };
  try {
    return { ...t, fbo: jointFramebuffer(gl, [t]) };
  } catch (err) {
    gl.deleteTexture(texture);
    throw err;
  }
}

/** A frame buffer over several targets of one size: a pass writes all their layers at once, in the order of the list. */
export function jointFramebuffer(gl: GL, targets: readonly Omit<Target, 'fbo'>[]): WebGLFramebuffer {
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const places: number[] = [];
  for (const { texture, layers } of targets)
    for (let layer = 0; layer < (layers ?? 1); layer++) {
      const place = gl.COLOR_ATTACHMENT0 + places.length;
      if (layers === undefined) gl.framebufferTexture2D(gl.FRAMEBUFFER, place, gl.TEXTURE_2D, texture, 0);
      else gl.framebufferTextureLayer(gl.FRAMEBUFFER, place, texture, 0, layer);
      places.push(place);
    }
  gl.drawBuffers(places);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo);
    throw new Error(
      `This graphics card cannot write ${String(places.length)} textures in one pass, as the flow in the tubes needs ` +
        `(status 0x${status.toString(16)})`,
    );
  }
  return fbo;
}

/** A target with an 8-bit stencil (in a depth-stencil renderbuffer, the most widely supported kind). */
export function stencilTarget(gl: GL, width: number, height: number, format: number): Target {
  const t = target(gl, width, height, format);
  const depthStencil = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depthStencil);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, width, height);
  if (outOfMemory(gl)) {
    gl.deleteRenderbuffer(depthStencil);
    destroyTarget(gl, t);
    throw new OutOfMemoryError(`Stencil target ${width}×${height}: out of memory`);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depthStencil);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteRenderbuffer(depthStencil);
    destroyTarget(gl, t);
    throw new Error(`Stencil target ${width}×${height} is incomplete (status 0x${status.toString(16)})`);
  }
  return { ...t, depthStencil };
}

export function clear(gl: GL, t: Target) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.viewport(0, 0, t.width, t.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

/**
 * Clears a target of unsigned integers (R32UI) to 0, with all its layers. clear() is for targets of floats and bytes:
 * WebGL 2 clears no integer buffer with it.
 */
export function clearUint(gl: GL, t: Target) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  for (let layer = 0; layer < (t.layers ?? 1); layer++) gl.clearBufferuiv(gl.COLOR, layer, new Uint32Array(4));
}

export function destroyTarget(gl: GL, t: Target) {
  gl.deleteTexture(t.texture);
  gl.deleteFramebuffer(t.fbo);
  if (t.depthStencil) gl.deleteRenderbuffer(t.depthStencil);
}

/**
 * Runs `build`, which makes its render targets through `keep`. If a step of it throws, the targets made so far are
 * freed and the error goes on, so a failed allocation leaves nothing behind.
 */
export function allOrNothing<T>(gl: GL, build: (keep: (t: Target) => Target) => T): T {
  const made: Target[] = [];
  try {
    return build((t) => (made.push(t), t));
  } catch (err) {
    for (const t of made) destroyTarget(gl, t);
    throw err;
  }
}

/** Reads a whole target (rows from y = 0). */
export function readTarget(gl: GL, t: Target): Float32Array | Uint8Array {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  if (t.format === gl.RGBA8) {
    const out = new Uint8Array(t.width * t.height * 4);
    gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  }
  const out = new Float32Array(t.width * t.height * 4);
  gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.FLOAT, out);
  return out;
}

/**
 * Reads a whole target of unsigned integers with one channel (R32UI), one value per texel, rows from y = 0. Every
 * WebGL 2 reads such a target as RGBA_INTEGER and UNSIGNED_INT, so it reads four values per texel and keeps the first.
 */
export function readUintTarget(gl: GL, t: Target): Uint32Array {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  const rgba = new Uint32Array(t.width * t.height * 4);
  gl.readPixels(0, 0, t.width, t.height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, rgba);
  return Uint32Array.from({ length: t.width * t.height }, (_, i) => rgba[i * 4] ?? 0);
}

/**
 * Reads a whole target of unsigned integers with four channels (RGBA32UI), or a layer of it, four values per texel, rows
 * from y = 0.
 */
export function readUint4Target(gl: GL, t: Target, layer = 0): Uint32Array {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.readBuffer(gl.COLOR_ATTACHMENT0 + layer);
  const rgba = new Uint32Array(t.width * t.height * 4);
  gl.readPixels(0, 0, t.width, t.height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, rgba);
  return rgba;
}

/**
 * Resolves once the GPU has run every command issued so far: a fence, polled without blocking. A fence
 * cannot signal within the task that made it (WebGL 2.0 spec, 5.27), so polling starts in the next task.
 * Resolves false if the context is lost.
 *
 * The polls run about 1 ms apart. A chain of timers that each start the next is clamped to 4 ms after
 * five levels (HTML timer rules); in Chromium that made the polls 5 ms apart from about 7 ms on, so the
 * frame budget saw the GPU finish up to 5 ms late. Each poll's timer therefore starts from a message
 * task, which keeps its nesting level at 1.
 */
export function fence(gl: GL): Promise<boolean> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (ok: boolean) => {
      port1.close();
      resolve(ok);
    };
    const poll = () => {
      if (!sync || gl.isContextLost()) {
        finish(false);
        return;
      }
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) {
        port2.postMessage(undefined);
        return;
      }
      gl.deleteSync(sync);
      finish(status !== gl.WAIT_FAILED);
    };
    port1.onmessage = () => {
      setTimeout(poll, 1);
    };
    setTimeout(poll, 0);
  });
}

/**
 * Reads a float target without stalling the main thread: the GPU copies it into a pixel-pack buffer,
 * and the CPU reads that buffer once a fence says the copy is done.
 */
export async function readTargetAsync(gl: GL, t: Target): Promise<Float32Array> {
  const out = new Float32Array(t.width * t.height * 4);
  const pbo = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, out.byteLength, gl.STREAM_READ);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
  gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.FLOAT, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  try {
    if (!(await fence(gl))) throw new Error('The WebGL context was lost.');
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return out;
  } finally {
    gl.deleteBuffer(pbo);
  }
}

/** Uploads texels into a target (rows from y = 0). */
export function writeTarget(gl: GL, t: Target, x: number, y: number, w: number, h: number, data: ArrayBufferView) {
  const [format, type] = FORMATS[t.format] ?? [gl.RGBA, gl.FLOAT];
  gl.bindTexture(gl.TEXTURE_2D, t.texture);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, format, type, data);
}

/** Uploads a whole layer of a target with layers (layeredTarget(), rows from y = 0). */
export function writeLayer(gl: GL, t: Target, layer: number, data: ArrayBufferView) {
  const [format, type] = FORMATS[t.format] ?? [gl.RGBA, gl.FLOAT];
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t.texture);
  gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, t.width, t.height, 1, format, type, data);
}

/** Uniform block bound to a binding point, filled from the same packing as WebGPU (std140 = WGSL here). */
export function uniformBlock(gl: GL, size: number, binding: number): WebGLBuffer {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
  gl.bufferData(gl.UNIFORM_BUFFER, size, gl.DYNAMIC_DRAW);
  gl.bindBufferBase(gl.UNIFORM_BUFFER, binding, buffer);
  return buffer;
}

export function bindBlock(gl: GL, p: WebGLProgram, name: string, binding: number) {
  const i = gl.getUniformBlockIndex(p, name);
  if (i !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, i, binding);
}

/** Binds textures to units 0…n and sets the sampler uniforms of the same names. `arrays`: textures with layers. */
export function textures(
  gl: GL,
  p: WebGLProgram,
  list: Record<string, WebGLTexture>,
  arrays: Record<string, WebGLTexture> = {},
) {
  const all = [list, arrays].flatMap((some, i) =>
    Object.entries(some).map(([name, tex]) => [name, tex, i === 0 ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY] as const),
  );
  all.forEach(([name, tex, kind], unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(kind, tex);
    gl.uniform1i(gl.getUniformLocation(p, name), unit);
  });
}
