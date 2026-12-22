import { at } from './at';
import bloomWgsl from './shaders/bloom.wgsl?raw';

const LEVELS = 5;
const FORMAT: GPUTextureFormat = 'rgba16float';

interface Chain {
  width: number;
  height: number;
  levels: GPUTexture[];
  /** Stable view of level 0, the result (render bind groups are cached by it). */
  out: GPUTextureView;
  /** Index 0: prefilter; 1–4: downsample (source level i − 1); 5–8: upsample (source level 4 … 1). */
  uniforms: GPUBuffer[];
  /**
   * Bind groups per trail texture (ping-pong, or the picture of the tubes) and sampler mode (0 clamp, 1 repeat). The
   * textures are weak keys: a texture that its simulation freed leaves no group behind.
   */
  groups: WeakMap<GPUTexture, GPUBindGroup[][]>;
}

/** Soft glow: a blurred mip chain of the exposed trail, one lane per strain (see bloom.wgsl). */
export class Bloom {
  /**
   * The passes of the chain, built without blocking at the first frame with bloom (ready(), ADR 0105): most scenes draw
   * without it. Until they are built, frames draw without bloom.
   */
  private passes: { prefilter: GPURenderPipeline; down: GPURenderPipeline; up: GPURenderPipeline } | undefined;
  private build: Promise<void> | undefined;
  private error: Error | undefined;
  private readonly module: GPUShaderModule;
  readonly samplers: GPUSampler[];
  private chain: Chain | undefined;
  private readonly gain = new Float32Array(8);

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ code: bloomWgsl });
    this.samplers = (['clamp-to-edge', 'repeat'] as const).map((mode) =>
      device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: mode, addressModeV: mode }),
    );
  }

  /** Whether the passes are built; the first call starts their build. A failed build throws here. */
  ready(): boolean {
    void this.wait().catch(() => undefined);
    if (this.error) throw this.error;
    return this.passes !== undefined;
  }

  /** Resolves when the passes are built (exports and tests); the first call starts their build. */
  wait(): Promise<void> {
    if (!this.build) {
      const { device, module } = this;
      const pipeline = (entryPoint: string, blend?: GPUBlendState) =>
        device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module, entryPoint: 'vs' },
          fragment: { module, entryPoint, targets: [{ format: FORMAT, ...(blend ? { blend } : {}) }] },
        });
      const add: GPUBlendComponent = { operation: 'add', srcFactor: 'one', dstFactor: 'one' };
      this.build = Promise.all([
        pipeline('prefilter'),
        pipeline('down'),
        pipeline('up', { color: add, alpha: add }),
      ]).then(
        ([prefilter, down, up]) => {
          this.passes = { prefilter, down, up };
        },
        (err: unknown) => {
          this.error = err instanceof Error ? err : new Error(String(err));
          throw this.error;
        },
      );
    }
    return this.build;
  }

  /**
   * Blurs `trail × gain` and returns the half-resolution result for the render pass. Only once ready(). `gains`: the
   * factor of each strain for Balance strains (ADR 0113), 1 without them.
   */
  run(trail: GPUTexture, gain: number, black: number, wrap: boolean, gains?: readonly number[]): GPUTextureView {
    const passes = this.passes;
    if (!passes) throw new Error('The passes of the bloom are not built.');
    const c = this.ensure(trail);
    const groups = at(this.groupsFor(c, trail, passes), wrap ? 1 : 0);
    this.gain[2] = gain;
    this.gain[3] = black;
    for (let i = 0; i < 4; i++) this.gain[4 + i] = gains?.[i] ?? 1;
    this.device.queue.writeBuffer(at(c.uniforms, 0), 0, this.gain);
    const enc = this.device.createCommandEncoder();
    const draw = (pipeline: GPURenderPipeline, group: number, target: number, load: boolean) => {
      const pass = enc.beginRenderPass({
        colorAttachments: [
          {
            view: at(c.levels, target).createView(),
            loadOp: load ? 'load' : 'clear',
            storeOp: 'store',
            clearValue: [0, 0, 0, 0],
          },
        ],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, at(groups, group));
      pass.draw(3);
      pass.end();
    };
    draw(passes.prefilter, 0, 0, false);
    for (let i = 1; i < LEVELS; i++) draw(passes.down, i, i, false);
    for (let k = 0; k < LEVELS - 1; k++) draw(passes.up, LEVELS + k, LEVELS - 2 - k, true);
    this.device.queue.submit([enc.finish()]);
    return this.view(trail);
  }

  /** The current half-resolution result. */
  view(trail: GPUTexture): GPUTextureView {
    return this.ensure(trail).out;
  }

  private ensure(trail: GPUTexture): Chain {
    if (this.chain?.width === trail.width && this.chain.height === trail.height) return this.chain;
    this.destroy();
    const levels = Array.from({ length: LEVELS }, (_, i) =>
      this.device.createTexture({
        size: [Math.max(1, Math.ceil(trail.width / 2 ** (i + 1))), Math.max(1, Math.ceil(trail.height / 2 ** (i + 1)))],
        format: FORMAT,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      }),
    );
    const sources = [trail, ...levels.slice(0, LEVELS - 1), ...levels.slice(1).reverse()];
    const uniforms = sources.map((src) => {
      const b = this.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.device.queue.writeBuffer(b, 0, new Float32Array([1 / src.width, 1 / src.height, 0, 0, 1, 1, 1, 1]));
      return b;
    });
    const out = at(levels, 0).createView();
    this.chain = { width: trail.width, height: trail.height, levels, out, uniforms, groups: new WeakMap() };
    return this.chain;
  }

  private groupsFor(c: Chain, trail: GPUTexture, passes: NonNullable<Bloom['passes']>): GPUBindGroup[][] {
    let g = c.groups.get(trail);
    if (g) return g;
    const sources = [...c.levels.slice(0, LEVELS - 1), ...c.levels.slice(1).reverse()];
    const uniform = (i: number) => ({ buffer: at(c.uniforms, i) });
    g = this.samplers.map((sampler) => [
      this.device.createBindGroup({
        layout: passes.prefilter.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: uniform(0) },
          { binding: 3, resource: trail.createView() },
        ],
      }),
      ...sources.map((src, k) =>
        this.device.createBindGroup({
          layout: (k < LEVELS - 1 ? passes.down : passes.up).getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: uniform(k + 1) },
            { binding: 1, resource: src.createView() },
            { binding: 2, resource: sampler },
          ],
        }),
      ),
    ]);
    c.groups.set(trail, g);
    return g;
  }

  destroy() {
    for (const t of this.chain?.levels ?? []) t.destroy();
    for (const b of this.chain?.uniforms ?? []) b.destroy();
    this.chain = undefined;
  }
}
