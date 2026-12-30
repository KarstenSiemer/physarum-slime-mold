// Headless Chromium with WebGPU, as the GPU tests start it, with the class RimNebula on an empty page.
//   ROOT=<folder that holds src/>  PORT=<port>
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve } from './server.mjs';
const PROJECT = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');
export const ROOT = process.env.ROOT ?? PROJECT;
const need = createRequire(`${PROJECT}/package.json`);
export async function open({ port = Number(process.env.PORT ?? 4251), put = () => undefined, time = false } = {}) {
  const { webgpuLaunch } = await import(`${PROJECT}/tests/browser.ts`);
  const server = await serve(ROOT, port, put);
  const browser = await need('playwright').chromium.launch(webgpuLaunch);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1200 } });
  page.setDefaultTimeout(0);
  page.on('console', (m) =>
    m.type() === 'error' || m.type() === 'warning' ? console.error('page:', m.text()) : console.log(m.text()),
  );
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`http://localhost:${port}/`);
  await page.evaluate(async (time) => {
    const [{ RimNebula }, plans] = await Promise.all([
      import('/src/nebula/rim/rim.ts'),
      import('/src/nebula/rim/plans.ts'),
    ]);
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    const device = await adapter.requestDevice({
      requiredFeatures: time ? ['timestamp-query'] : [],
      requiredLimits: {
        maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
        maxBufferSize: adapter.limits.maxBufferSize,
      },
    });
    device.addEventListener('uncapturederror', (e) => console.error(e.error.message.slice(0, 1500)));
    void device.lost.then((i) => i.reason !== 'destroyed' && console.error('lost', i.message));
    const [buffer, texture] = [device.createBuffer.bind(device), device.createTexture.bind(device)];
    const post = (file, bytes, more = '') =>
      fetch(`/put?file=${encodeURIComponent(file)}${more}`, { method: 'POST', body: bytes });
    /** Reads a buffer or a texture whose uses were widened by `watch`. */
    const readBuffer = async (from, size) => {
      const to = buffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = device.createCommandEncoder();
      enc.copyBufferToBuffer(from, 0, to, 0, size);
      device.queue.submit([enc.finish()]);
      await to.mapAsync(GPUMapMode.READ);
      const out = to.getMappedRange().slice(0);
      to.destroy();
      return out;
    };
    const readTexture = async (texture, w, h, d, bytes) => {
      const row = Math.ceil((w * bytes) / 256) * 256;
      const to = buffer({ size: row * h * d, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      const enc = device.createCommandEncoder();
      enc.copyTextureToBuffer({ texture }, { buffer: to, bytesPerRow: row, rowsPerImage: h }, [w, h, d]);
      device.queue.submit([enc.finish()]);
      await to.mapAsync(GPUMapMode.READ);
      const all = new Uint8Array(to.getMappedRange());
      const out = new Uint8Array(w * bytes * h * d);
      for (let y = 0; y < h * d; y++) out.set(all.subarray(y * row, y * row + w * bytes), y * w * bytes);
      to.destroy();
      return out;
    };
    device.createBuffer = (d) => buffer({ ...d, usage: d.usage | GPUBufferUsage.COPY_SRC });
    device.createTexture = (d) => texture({ ...d, usage: d.usage | GPUTextureUsage.COPY_SRC });
    /** The settings of a plan by its cells, with changes: {agents, cells, rules: {...}, look: {...}}. */
    const settings = (o = {}) => {
      const base = plans.PLANS.find((p) => p.settings.cells === (o.cells ?? 224))?.settings ?? plans.DEFAULTS;
      return { ...base, ...o, rules: { ...base.rules, ...o.rules }, look: { ...base.look, ...o.look } };
    };
    const target = (w, h) =>
      device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const still = async (nebula, file, w = 1920, h = 1200, samples = 4, stride) => {
      const t = target(w, h);
      nebula.picture(t.createView(), w, h, samples, stride);
      await post(file, await readTexture(t, w, h, 1, 4), `&w=${w}&h=${h}`);
      t.destroy();
    };
    /** The trail (x of the volume) as half floats, and the agents. */
    const dump = async (nebula, file) => {
      const n = nebula.settings.cells;
      const side = Math.floor(nebula.now) + 1;
      const texels = new Uint16Array((await readTexture(nebula.volume[side & 1], n, n, n, 8)).buffer);
      const trail = new Uint16Array(n ** 3);
      for (let i = 0; i < trail.length; i++) trail[i] = texels[4 * i];
      await post(`${file}.trail`, trail);
      await post(`${file}.agents`, await readBuffer(nebula.agents[nebula.held], nebula.settings.agents * 16));
    };
    Object.assign(window, {
      RimNebula,
      plans,
      device,
      adapter,
      post,
      readBuffer,
      readTexture,
      settings,
      target,
      still,
      dump,
    });
  }, time);
  return { page, close: async () => (await browser.close(), server.close()) };
}
