// The sheet of before and after: pictures of run.gpu.test.ts with labels, in one JPEG.
//   node --import ./research/flow/register.mjs research/switches/sheet.ts <list.json> <out.jpg>
// The list: { title, note, width, rows: [{ head, cells: [{ pic, label, bad }] }] }.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

interface Sheet {
  title: string;
  note: string;
  width: number;
  rows: { head: string; cells: { pic: string; label: string; bad?: boolean }[] }[];
}
const [list = '', out = ''] = process.argv.slice(2);
const { title, note, width, rows } = JSON.parse(readFileSync(list, 'utf8')) as Sheet;
const pics = 'research/worlds/out/switches/pics';
const cell = ({ pic, label, bad }: Sheet['rows'][0]['cells'][0]) =>
  `<figure class="${bad ? 'bad' : 'good'}"><figcaption>${label}</figcaption>
   <img src="data:image/jpeg;base64,${readFileSync(`${pics}/${pic}.jpg`).toString('base64')}"></figure>`;
const html = `<style>
  body{margin:0;padding:36px;background:#121417;color:#f2f2f2;font:26px/1.35 "Helvetica Neue",Helvetica,sans-serif;width:${width * 2 + 24}px}
  h1{font-size:54px;margin:0 0 8px} p{margin:0 0 10px;color:#c9ced6} h2{font-size:36px;margin:34px 0 10px}
  .row{display:grid;grid-template-columns:repeat(2,${width}px);gap:24px} figure{margin:0 0 14px}
  img{width:${width}px;display:block;border-radius:0 0 8px 8px} figcaption{padding:10px 14px;border-radius:8px 8px 0 0;font-size:28px;font-weight:600}
  .bad figcaption{background:#7d2b26} .good figcaption{background:#1f5f3b}
</style><h1>${title}</h1><p>${note}</p>${rows.map((r) => `<h2>${r.head}</h2><div class="row">${r.cells.map(cell).join('')}</div>`).join('')}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: width * 2 + 24 + 72, height: 200 } });
await page.setContent(html);
await page.waitForTimeout(500);
writeFileSync(out, await page.screenshot({ fullPage: true, type: 'jpeg', quality: 90 }));
await browser.close();
