// Time of a picture of the star web, versions in turns:  node star-turns.mjs <version>,<version> [agents]
// A version is a folder out/v/<version>/src. No other GPU job may run beside it.
import { open } from './browser.mjs';
const [, , names = 'old,two', rounds = '5'] = process.argv;
const { page, close } = await open();
await page.evaluate(
  async ([names, rounds]) => {
    const [w, h] = [1920, 1200];
    const t = target(w, h);
    const view = t.createView();
    const runs = [];
    for (const name of names) {
      const { Nebula } = await import(`/out/v/${name}/src/nebula/nebula.ts`);
      const nebula = await Nebula.create(device, 'rgba8unorm', 42);
      nebula.resize(w, h);
      await nebula.finish(240, () => false);
      runs.push({ name, nebula, times: [] });
    }
    for (let r = 0; r <= rounds; r++)
      for (const run of runs) {
        const from = performance.now();
        for (let i = 0; i < 30; i++) {
          run.nebula.frame(1 / 60, view);
          if (i % 2) await device.queue.onSubmittedWorkDone();
        }
        // The first round warms up.
        if (r > 0) run.times.push((performance.now() - from) / 30);
      }
    for (const { name, times } of runs) {
      times.sort((a, b) => a - b);
      console.log(name, 'median', times[times.length >> 1].toFixed(1), 'best', times[0].toFixed(1), 'ms');
    }
  },
  [names.split(','), Number(rounds)],
);
await close();
