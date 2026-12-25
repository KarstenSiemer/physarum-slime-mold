// Pictures at some steps:  node stills.mjs <folder> '{"seed":8,"cells":224,"look":{}}' 40,90,... [width] [height] [dump]
import { mkdirSync } from 'node:fs';
import { open } from './browser.mjs';
import { put } from './save.mjs';
const [, , dir, options = '{}', steps = '60,120', w = '1920', h = '1200', dump = ''] = process.argv;
mkdirSync(dir, { recursive: true });
const { page, close } = await open({ put: put(dir) });
await page.evaluate(
  async ([o, steps, w, h, dump]) => {
    const { seed = 8, name = 's', samples = 4, stride, ...rest } = o;
    const nebula = await RimNebula.create(device, 'rgba8unorm', seed, settings(rest));
    const t0 = performance.now();
    for (const s of steps) {
      await nebula.run(s - nebula.now);
      if (dump !== 'only') await still(nebula, `${name}-${String(s).padStart(5, '0')}`, w, h, samples, stride);
      if (dump) await window.dump(nebula, `${name}-${String(s).padStart(5, '0')}`);
    }
    console.log(`${name}: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    nebula.destroy();
  },
  [JSON.parse(options), steps.split(',').map(Number), Number(w), Number(h), dump],
);
await close();
