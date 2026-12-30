// The way of a zoom out of the flight and back, as live pictures:  node zoom.mjs <folder> [seed] [step]
import { mkdirSync } from 'node:fs';
import { open } from './browser.mjs';
import { put } from './save.mjs';
const [, , dir, seed = '9', step = '900'] = process.argv;
mkdirSync(dir, { recursive: true });
const { page, close } = await open({ put: put(dir) });
await page.evaluate(
  async ([seed, step]) => {
    const [w, h] = [960, 600];
    const nebula = await RimNebula.create(device, 'rgba8unorm', seed, settings({}));
    const t = target(w, h);
    nebula.resize(w, h);
    await nebula.run(step - nebula.now);
    const show = async (name, pictures, act = () => undefined) => {
      for (let i = 0; i < pictures; i++) {
        act(i);
        nebula.frame(1 / 60, t.createView());
        if (i % 8 === 7) await device.queue.onSubmittedWorkDone();
      }
      await post(name, await readTexture(t, w, h, 1, 4), `&w=${w}&h=${h}`);
      console.log(name, JSON.stringify(nebula.camera.pose(nebula.now)));
    };
    const { camera } = nebula;
    await show('0-flight', 30);
    await show('1-out', 20, (i) => i < 5 && camera.key('-'));
    await show('2-out', 20, (i) => i < 5 && camera.key('-'));
    await show('3-out', 40, (i) => i < 5 && camera.key('-'));
    await show('4-far', 150, (i) => i < 9 && camera.key('-'));
    await show('5-turned', 90, (i) => i < 9 && camera.key('ArrowLeft'));
    await show('6-near', 240, (i) => i < 24 && camera.key('+'));
    camera.pin(false);
    await show('7-flight', 240);
    nebula.destroy();
  },
  [Number(seed), Number(step)],
);
await close();
