// A film, picture by picture, at a pace of its own:
//   node film.mjs <file.mp4> '{"seed":8,"from":0,"seconds":40,"pace":30,"w":1920,"h":1080,"fps":60,"samples":4,"crf":20}'
// `pace` is a number of steps per second of film, or a list [[second, pace], ...]: the pace goes evenly from one to the next.
import { spawn } from 'node:child_process';
import { open } from './browser.mjs';
const [, , file, options = '{}'] = process.argv;
const o = {
  seed: 8,
  from: 0,
  seconds: 40,
  pace: 30,
  w: 1920,
  h: 1080,
  fps: 60,
  samples: 4,
  crf: 20,
  preset: 'slow',
  fade: 0,
  ...JSON.parse(options),
};
const args = [
  '-v',
  'error',
  '-y',
  '-f',
  'rawvideo',
  '-pix_fmt',
  'rgba',
  '-s',
  `${o.w}x${o.h}`,
  '-r',
  String(o.fps),
  '-i',
  '-',
];
if (o.fade) args.push('-vf', `fade=in:st=0:d=${o.fade},fade=out:st=${o.seconds - o.fade}:d=${o.fade}`);
if (file.endsWith('.mp4'))
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    o.preset,
    '-crf',
    String(o.crf),
    ...(o.maxrate ? ['-maxrate', o.maxrate, '-bufsize', o.maxrate] : []),
    '-pix_fmt',
    'yuv420p',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-movflags',
    '+faststart',
  );
const ffmpeg = spawn('ffmpeg', [...args, file], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((r) => ffmpeg.on('close', r));
const { page, close } = await open({
  put: (_, bytes) => new Promise((r) => (ffmpeg.stdin.write(bytes) ? r() : ffmpeg.stdin.once('drain', r))),
});
await page.evaluate(async (o) => {
  const { seed, from, seconds, pace, w, h, fps, samples, stride, ...rest } = o;
  const nebula = await RimNebula.create(device, 'rgba8unorm', seed, settings(rest));
  await nebula.run(from);
  const speed = (t) => {
    if (typeof pace === 'number') return pace;
    const i = pace.findLastIndex(([at]) => at <= t);
    const [a, b] = [pace[Math.max(0, i)], pace[Math.min(pace.length - 1, i + 1)]];
    return b[0] > a[0] ? a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0]) : a[1];
  };
  const t = target(w, h);
  const t0 = performance.now();
  let sent = Promise.resolve();
  const count = Math.round(seconds * fps);
  for (let i = 0; i < count; i++) {
    nebula.picture(t.createView(), w, h, samples, stride);
    const pixels = await readTexture(t, w, h, 1, 4);
    await sent;
    sent = post('film', pixels);
    nebula.advance(speed(i / fps) / fps);
  }
  await sent;
  const ms = (performance.now() - t0) / count;
  console.log(`${count} pictures, ${ms.toFixed(1)} ms each, up to step ${nebula.now.toFixed(0)}`);
}, o);
ffmpeg.stdin.end();
await done;
await close();
