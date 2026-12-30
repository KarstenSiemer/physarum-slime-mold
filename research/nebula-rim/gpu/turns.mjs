// What a live picture costs, setting against setting in short turns:
//   node turns.mjs <step to start> <width> <height> <rounds> '{}' '{"stride":0.9}' '{"part":0.8}' '{"scale":3}' ...
// `part` makes both sides of the picture smaller, `scale` is pixels per ray along each side. A turn has 40 pictures without
// a limit and 120 at the pace of the screen. Turns beside another browser of Playwright count apart, as "shared".
import { execSync } from 'node:child_process';
import { open } from './browser.mjs';
const [, , from, w, h, rounds, ...sets] = process.argv;
const others = () =>
  Number(
    execSync(
      "ps ax -o command | grep -E 'Chrome for Testing.app/Contents/MacOS|headless_shell' | grep -vc grep || true",
    ).toString(),
  ) - 1;
const { page, close } = await open();
await page.evaluate(
  async ([from, w, h]) => {
    const n = (window.n = await RimNebula.create(device, navigator.gpu.getPreferredCanvasFormat(), 9, settings({})));
    const c = document.querySelector('canvas');
    [c.width, c.height] = [w, h];
    c.style = 'position:fixed;inset:0;width:100%;height:100%';
    const x = c.getContext('webgpu');
    x.configure({ device, format: navigator.gpu.getPreferredCanvasFormat() });
    n.resize(w, h);
    await n.run(from);
    window.chunk = async (set) => {
      n.settings.look.stride = set.stride ?? 0.7;
      {
        const f = set.part ?? 1;
        [c.width, c.height] = [Math.round(w * f), Math.round(h * f)];
        n.settings.scale = set.scale ?? 2;
        n.resize(c.width, c.height);
      }
      const draw = (dt) => n.frame(dt, x.getCurrentTexture().createView());
      for (let i = 0; i < 10; i++) {
        draw(1 / 60);
        await device.queue.onSubmittedWorkDone();
      }
      const a = performance.now();
      for (let i = 0; i < 40; i++) draw(1 / 60);
      await device.queue.onSubmittedWorkDone();
      const flat = (performance.now() - a) / 40;
      const gaps = [];
      let last = await new Promise(requestAnimationFrame),
        fly = 0;
      while (gaps.length < 120) {
        const now = await new Promise(requestAnimationFrame);
        if (fly >= 2) continue;
        draw((now - last) / 1000);
        fly++;
        void device.queue.onSubmittedWorkDone().then(() => fly--);
        gaps.push(now - last);
        last = now;
      }
      return { flat, over: gaps.filter((g) => g > 20).length, step: n.now };
    };
  },
  [+from, +w, +h],
);
const got = sets.map(() => ({ free: [], shared: [] }));
for (let r = 0; r < +rounds; r++)
  for (let i = 0; i < sets.length; i++) {
    const b = others();
    const one = await page.evaluate((s) => window.chunk(s), JSON.parse(sets[i]));
    const a = others();
    got[i][b || a ? 'shared' : 'free'].push(one);
  }
const mid = (v) => v.sort((a, b) => a - b)[v.length >> 1];
sets.forEach((s, i) => {
  for (const k of ['free', 'shared']) {
    const v = got[i][k];
    if (v.length)
      console.log(
        `${w}x${h} from ${from} ${s} ${k}: ${v.length} chunks, without a limit median ${mid(v.map((o) => o.flat)).toFixed(1)} least ${Math.min(...v.map((o) => o.flat)).toFixed(1)}; pictures over 20 ms: ${v.reduce((a, o) => a + o.over, 0)} of ${120 * v.length}`,
      );
  }
});
await close();
