// Contact sheets: a grid of the small pictures with their names, at most 1,600 pixels wide. No GPU needed.
//   node --import ./research/flow/register.mjs research/strains/sheet.ts <results.jsonl> <sheet.png> [options]
//   --names a,b,c    only these, in this order (or --list <file.json>, a list of jobs or of names)
//   --show late      late (default), early, middle, agents, crop, or `all`: one row per job with all its pictures
//   --cols 6         pictures per row
//   --keep           only jobs that judge.ts keeps; --drop: only those that it drops, with the reason
//   --sort           the best score first
// More than 48 pictures go to <sheet>-1.png, <sheet>-2.png and so on.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { judge, readRows, type Row } from './judge';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    names: { type: 'string' },
    list: { type: 'string' },
    show: { type: 'string', default: 'late' },
    cols: { type: 'string' },
    keep: { type: 'boolean' },
    drop: { type: 'boolean' },
    sort: { type: 'boolean' },
  },
});
const [results, sheet] = positionals;
if (!results || !sheet) throw new Error('usage: sheet.ts <results.jsonl> <sheet.png> [options]');
const pics = join(dirname(resolve(results)), 'pics');

let rows = readRows(results).filter((r) => r.error === undefined);
const named = opt.list
  ? (JSON.parse(readFileSync(opt.list, 'utf8')) as (string | { name: string })[]).map((j) =>
      typeof j === 'string' ? j : j.name,
    )
  : opt.names?.split(',');
if (named) rows = named.map((n) => rows.find((r) => r.name === n)).filter((r): r is Row => r !== undefined);
if (opt.keep) rows = rows.filter((r) => judge(r).fails.length === 0);
if (opt.drop) rows = rows.filter((r) => judge(r).fails.length > 0);
if (opt.sort) rows.sort((a, b) => judge(b).score - judge(a).score);

const KINDS: Record<string, string[]> = {
  early: ['gel-1'],
  middle: ['gel-2'],
  late: ['gel-3'],
  agents: ['agents-3'],
  crop: ['crop'],
  all: ['gel-1', 'gel-2', 'gel-3', 'crop', 'agents-1', 'agents-2', 'agents-3'],
};
const kinds = KINDS[opt.show];
if (!kinds) throw new Error(`--show ${opt.show}`);
const cols = Number(opt.cols ?? (opt.show === 'all' ? kinds.length : 6));
const size = Math.floor(1600 / cols) - 6;

const cells = rows.flatMap((r) => {
  const { score, fails } = judge(r);
  return kinds.map((k) => {
    // One agent per cell has no picture of the agents: its place stays empty in a row of all pictures.
    const file = join(pics, `${r.name}-${k}.webp`);
    const text = `${r.name}${kinds.length > 1 ? ` ${k}` : ''} <i>${score.toFixed(2)} ${fails.join(', ')}</i>`;
    const img = existsSync(file) ? `<img src="${pathToFileURL(file).href}">` : '<div class="none"></div>';
    return `<figure>${img}<figcaption>${text}</figcaption></figure>`;
  });
});

const per = Math.max(cols, Math.floor(48 / cols) * cols);
const pages = Math.ceil(cells.length / per);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 400 } });
// The pictures load only into a page that is a file itself.
await page.goto(pathToFileURL(join(import.meta.dirname, 'blank.html')).href);
for (let p = 0; p < pages; p++) {
  await page.setContent(`<style>
    body { margin: 0; background: #111; display: flex; flex-wrap: wrap; font: 13px/16px system-ui; color: #eee; }
    figure { margin: 3px; width: ${String(size)}px; }
    img, .none { width: ${String(size)}px; height: ${String(size)}px; display: block; }
    figcaption { white-space: nowrap; overflow: hidden; } i { color: #aaa; font-style: normal; }
  </style>${cells.slice(p * per, (p + 1) * per).join('')}`);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  const path = pages > 1 ? sheet.replace(/(\.\w+)$/, `-${String(p + 1)}$1`) : sheet;
  await page.screenshot({ path, fullPage: true });
  console.log(path);
}
await browser.close();
