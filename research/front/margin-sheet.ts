// A sheet of labelled pictures of margin runs for the owner. Usage, from the root of the repository:
//   node --import ./research/flow/register.mjs research/front/margin-sheet.ts <out.png> <columns> <step> <y0> <y1> "<title>" "<run>|<label>[|<step>]" ...
// A cell can have a step of its own, to compare colonies of one size. y0 and y1 cut the pictures (1000 x 1000). A label
// may hold <br>. The width and the veins come from margin.jsonl, so measure the runs first (margin.ts).
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

interface Row {
  step: number;
  Wmedian: number | null;
  near?: { fine?: { rhoOut?: number | null } };
}
const [out = '', cols = '2', step = '', y0 = '0', y1 = '1000', title = '', ...cells] = process.argv.slice(2);
const dir = 'research/front/out/margin/';
const W = 460;
const [top, height] = [(-Number(y0) * W) / 1000, ((Number(y1) - Number(y0)) * W) / 1000];
const median = (a: (number | null | undefined)[]): number | undefined => {
  const v = a.filter((x): x is number => x !== null && x !== undefined).sort((p, q) => p - q);
  return v[Math.floor(v.length / 2)];
};
const show = (v: number | undefined) => (v === undefined ? '–' : v.toFixed(1).replace('.', ','));
const figures = cells.map((cell) => {
  const [run = '', label = '', own = step] = cell.split('|');
  const lines = readFileSync(`${dir}${run}/margin.jsonl`, 'utf8').trim().split('\n');
  const at = lines.map((line) => JSON.parse(line) as Row).filter((r) => r.step === Number(own));
  if (at.length === 0) throw new Error(`${run} has no measures at step ${own}`);
  const veins = median(at.map((r) => r.near?.fine?.rhoOut));
  const png = readFileSync(`${dir}${run}/${own.padStart(6, '0')}-app.png`).toString('base64');
  return `<figure><div style="height:${height}px;background:url(data:image/png;base64,${png}) 0 ${top}px/${W}px"></div>
<figcaption><b>${label}</b><br><span>Rand ${show(median(at.map((r) => r.Wmedian)))} Zellen · Adern dahinter ${show(veins === undefined ? undefined : veins * 1000)}</span></figcaption></figure>`;
});
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(cols) * (W + 12) + 12, height: 400 } });
await page.setContent(`<style>body{margin:12px;background:#101014;color:#eee;font:17px/1.35 -apple-system,sans-serif}
h1{font-size:24px;margin:0 0 12px}main{display:grid;grid-template-columns:repeat(${cols},${W}px);gap:12px}
figure{margin:0;background:#1b1b20}figcaption{padding:6px 10px 10px}span{color:#b9b9c0}</style><h1>${title}</h1><main>${figures.join('')}</main>`);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
