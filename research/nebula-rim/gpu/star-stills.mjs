// Pictures of the star web at some seconds:  node star-stills.mjs <folder> '{"seed":21,"settings":{},"distance":0.82}' 3,9,30 [width] [height]
import { mkdirSync } from 'node:fs';
import { open } from './browser.mjs';
import { put } from './save.mjs';
const [, , dir, options = '{}', seconds = '3,9,30', w = '1920', h = '1200'] = process.argv;
mkdirSync(dir, { recursive: true });
const { page, close } = await open({ put: put(dir), time: true });
await page.evaluate(
  async ([o, seconds, w, h]) => {
    const { seed = 21, name = 's', distance, settings = {}, samples = 48, side } = o;
    const [{ Nebula }, { DEFAULTS }] = await Promise.all([
      import('/src/nebula/nebula.ts'),
      import('/src/nebula/sizes.ts'),
    ]);
    const nebula = await Nebula.create(device, 'rgba8unorm', seed, { ...DEFAULTS, ...settings });
    const t = target(w, h);
    nebula.resize(w, h, side);
    if (distance) nebula.camera.set(0.6, 0.22, distance);
    for (const s of seconds) {
      let k = 0;
      while (nebula.time < s - 1e-6) {
        // Few pictures on the way: the steps are what counts.
        nebula.frame(1 / 30, t.createView());
        if (++k % 4 === 0) await device.queue.onSubmittedWorkDone();
      }
      for (let i = 0; i < samples; i++) nebula.frame(0, t.createView(), true);
      await device.queue.onSubmittedWorkDone();
      await post(`${name}-${String(s).padStart(3, '0')}`, await readTexture(t, w, h, 1, 4), `&w=${w}&h=${h}`);
    }
    const from = performance.now();
    for (let i = 0; i < 60; i++) nebula.frame(1 / 60, t.createView());
    await device.queue.onSubmittedWorkDone();
    console.log(`${name}: ${((performance.now() - from) / 60).toFixed(1)} ms per picture`);
    nebula.destroy();
  },
  [JSON.parse(options), seconds.split(',').map(Number), Number(w), Number(h)],
);
await close();
