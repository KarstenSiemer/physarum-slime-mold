import { at } from '../../engine/at';
import { initGpu } from '../../engine/gpu';
import type { RimNebula } from './rim';

// Helpers of the GPU tests.

const { COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage;

/** The bits of a half float, for 0 and for numbers from 2^-14 to 65504. */
export function half(v: number): number {
  if (v === 0) return 0;
  const e = Math.floor(Math.log2(v));
  return ((e + 15) << 10) + Math.round((v / 2 ** e - 1) * 1024);
}
export const number = (h: number) => (h < 1024 ? h / 2 ** 24 : (1 + (h & 1023) / 1024) * 2 ** ((h >> 10) - 15));

/** What the tests read of the parts that a nebula keeps to itself. */
export interface Inside {
  agents: [GPUBuffer, GPUBuffer];
  held: number;
  halves: number;
  cameraBuffer: GPUBuffer;
  stepBuffer: GPUBuffer;
  marks: GPUBuffer;
  volume: [GPUTexture, GPUTexture];
  wide: [GPUTexture, GPUTexture];
  part: number;
  viewData: ArrayBuffer;
  fresh: boolean;
  before: number[] | undefined;
  live: { kept: [GPUTexture, GPUTexture] } | undefined;
}
export const inside = (n: RimNebula) => n as unknown as Inside;

/** A device whose buffers and textures can be read, with the live ones of them. */
export async function readable() {
  const { device } = await initGpu();
  const errors: string[] = [];
  device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
  const live = new Set<GPUBuffer | GPUTexture>();
  const watch = <T extends GPUBuffer | GPUTexture>(r: T): T => {
    live.add(r);
    const destroy = r.destroy.bind(r);
    r.destroy = () => {
      live.delete(r);
      destroy();
    };
    return r;
  };
  const [buffer, texture] = [device.createBuffer.bind(device), device.createTexture.bind(device)];
  device.createBuffer = (d) => watch(buffer({ ...d, usage: d.usage | COPY_SRC }));
  device.createTexture = (d) =>
    watch(texture({ ...d, usage: d.usage | GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST }));
  const read = async (size: number, copy: (enc: GPUCommandEncoder, to: GPUBuffer) => void) => {
    const to = buffer({ size, usage: COPY_DST | MAP_READ });
    const enc = device.createCommandEncoder();
    copy(enc, to);
    device.queue.submit([enc.finish()]);
    await to.mapAsync(GPUMapMode.READ);
    // A copy: the end of the device takes the mapped bytes away.
    return to.getMappedRange().slice(0);
  };
  const readBuffer = (b: GPUBuffer) =>
    read(b.size, (enc, to) => {
      enc.copyBufferToBuffer(b, 0, to, 0, b.size);
    });
  /** The agents without their order, which chance decides in a sort. */
  const list = async (n: RimNebula) => {
    const words = Array.from(new Uint32Array(await readBuffer(at(inside(n).agents, inside(n).held))));
    return Array.from({ length: words.length / 4 }, (_, i) => words.slice(i * 4, i * 4 + 4).join()).sort();
  };
  const eye = async (n: RimNebula) => Array.from(new Float32Array(await readBuffer(inside(n).cameraBuffer)));
  const screen = (width: number, height: number) =>
    texture({
      size: [width, height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
  const pixels = async (t: GPUTexture) => {
    const row = Math.ceil((t.width * 4) / 256) * 256;
    const all = new Uint8Array(
      await read(row * t.height, (enc, to) => {
        enc.copyTextureToBuffer({ texture: t }, { buffer: to, bytesPerRow: row }, [t.width, t.height]);
      }),
    );
    const out: number[] = [];
    for (let y = 0; y < t.height; y++) out.push(...all.subarray(y * row, y * row + t.width * 4));
    return out;
  };
  /** The four half floats of every cell of a volume. */
  const cells = async (t: GPUTexture) => {
    const n = t.width;
    const row = Math.ceil((n * 8) / 256) * 256;
    const all = new Uint16Array(
      await read(row * n * n, (enc, to) => {
        enc.copyTextureToBuffer({ texture: t }, { buffer: to, bytesPerRow: row, rowsPerImage: n }, [n, n, n]);
      }),
    );
    const out = new Uint16Array(n ** 3 * 4);
    for (let y = 0; y < n * n; y++) out.set(all.subarray((y * row) / 2, (y * row) / 2 + n * 4), y * n * 4);
    return out;
  };
  /** Gives a volume other cells. */
  const paint = (t: GPUTexture, values: Uint16Array<ArrayBuffer>) => {
    const n = t.width;
    device.queue.writeTexture({ texture: t }, values, { bytesPerRow: n * 8, rowsPerImage: n }, [n, n, n]);
  };
  return { device, live, errors, list, eye, screen, pixels, readBuffer, cells, paint };
}
