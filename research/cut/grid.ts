// A plain sheet for the study: a row per run, a column per time. node --import ./research/flow/register.mjs research/cut/grid.ts <out> <width> <runs> <labels>
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
const [out = 'grid', width = '380', runs = '', labels = 'before,0,100,500,2000'] = process.argv.slice(2);
const dir = resolve('research/worlds/out/cut');
const cell = (r: string, l: string) => {
  const f = `${dir}/pics/${r}-${l.padStart(5, '0')}.jpg`;
  return existsSync(f) ? `<img src="file://${f}">` : '<img>';
};
const html = `<style>body{margin:6px;background:#111;color:#eee;font:22px sans-serif;width:max-content}img{width:${width}px;margin:2px;display:inline-block}</style>${runs
  .split(',')
  .map(
    (r) =>
      `<div>${r}: ${labels}</div><div style="white-space:nowrap">${labels
        .split(',')
        .map((l) => cell(r, l))
        .join('')}</div>`,
  )
  .join('')}`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: (Number(width) + 6) * labels.split(',').length + 14, height: 800 } });
writeFileSync(`${dir}/${out}.html`, html);
await p.goto(`file://${dir}/${out}.html`);
await p.screenshot({ path: `${dir}/${out}.jpg`, type: 'jpeg', quality: 85, fullPage: true });
await b.close();
