// The two sheets of the study, from the pictures and logs of go.sh. node --import ./research/flow/register.mjs research/cut/sheet.ts
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { aliveOf, linesOf, type Line } from './log';
const dir = resolve('research/worlds/out/cut');
const line = (run: string, label: string): Line => {
  const l = linesOf(run).find((o) => o.label === label);
  if (!l) throw new Error(`${run} has no line ${label}`);
  return l;
};
const num = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 0 });
const times = ['before', '0', '100', '500', '2000'];
const heads = ['Before the cut', 'Just after it', '100 steps later', '500 steps later', '2,000 steps later'];
const row = (run: string, title: string, text: string, cls = '') =>
  `<section class="${cls}"><h2>${title}</h2>${text ? `<p>${text}</p>` : ''}<div class=r>${times
    .map((t) => `<img src="file://${dir}/pics/${run}-${t.padStart(5, '0')}.jpg">`)
    .join('')}</div></section>`;
/** The numbers of a run of Closed rim against the run without a cut. */
const numbers = (run: string, none: string) => {
  const out = Math.max(0, 100 * (line(run, '0').outside - line(none, '0').outside));
  const mass = (100 * aliveOf(line(run, '0'))) / aliveOf(line(run, 'before'));
  const wound = Math.min(100, (100 * line(run, '500').filled) / line(none, '500').filled);
  return `Outside the old colony: <b>${num(out)} %</b> of the agents. New colonies after 500 steps: <b>${num(line(run, '500').apart)}</b>. Agents left: <b>${num(mass)} %</b>. The wound after 500 steps: <b>${num(wound)} %</b> as full as without a cut.`;
};
/** From the runs share-six-*: the colony of the cut holds 16.67 % of the agents before it, and 10.5 % or 10.6 % after it. */
const leak = (share: number) =>
  `Of six colonies, the wounded one loses <b>${String(share)} %</b> of its agents to the others.`;
const page = (title: string, intro: string, body: string) => `<!doctype html><meta charset=utf-8><style>
body{margin:0;padding:36px;background:#14140f;color:#f2efe6;font:30px/1.35 -apple-system,Helvetica,sans-serif;width:2180px}
h1{font-size:60px;margin:0 0 10px}h2{font-size:42px;margin:0}p{margin:4px 0 12px;color:#cfcabb;font-size:30px}b{color:#fff}
.r{display:flex;gap:8px}.r img,.r div{width:424px;display:block}.t{font-weight:600;font-size:32px;padding:6px 0}
section{padding:18px;margin:0 -18px 14px;border-radius:12px}.bad{background:#3a1d18}.good{background:#1c3522}</style>
<h1>${title}</h1><p>${intro}</p><div class="r t">${heads.map((h) => `<div>${h}</div>`).join('')}</div>${body}`;
const one = page(
  'A cut across the colony: where do the agents of the wound go?',
  'The scene Closed rim. Each row is the same cut: a stroke of one second from left to right. Only the rule differs.',
  row('rim-old', 'Before: anywhere on the map', numbers('rim-old', 'rim-none'), 'bad') +
    row(
      'rim-near',
      'Chosen: back onto living slime near the wound',
      `${numbers('rim-near', 'rim-none')} Of six colonies, the wounded one keeps all its agents.`,
      'good',
    ) +
    row('rim-agent', 'Next to another agent of the same strain', `${numbers('rim-agent', 'rim-none')} ${leak(37)}`) +
    row(
      'rim-area',
      'To a random place of the map with slime of its own',
      `${numbers('rim-area', 'rim-none')} The cut does not clear the wound. ${leak(36)}`,
    ) +
    row(
      'rim-edge',
      'Straight out to the edge of the wound',
      `${numbers('rim-edge', 'rim-none')} Two long spikes stay.`,
    ) +
    row('rim-die', 'To compare: they die', numbers('rim-die', 'rim-none')) +
    row('rim-none', 'To compare: no cut', 'So the colony grows on by itself.'),
);
const pair = (name: string, title: string, text: string) =>
  row(`${name}-old`, `${title}: before`, text, 'bad') + row(`${name}-near`, `${title}: chosen`, '', 'good');
const two = page(
  'The chosen rule in other cases',
  'The rule before on top, the chosen one below it: back onto living slime near the wound.',
  pair('three', 'Three strains', 'A stroke from top to bottom. Each agent goes back to its own strain.') +
    pair(
      'single',
      'One agent per cell',
      'The network from one point, the extended model without growth. A stroke from left to right.',
    ) +
    pair('maze', 'Maze', 'A stroke from left to right through all corridors.') +
    pair(
      'whole',
      'A cut over the whole colony',
      'Held for a second. No slime lies outside. With the chosen rule the agents stay where they are, and the colony comes back after the release.',
    ) +
    pair(
      'wall',
      'A wall painted over the colony',
      'With the chosen rule the agents under the wall go onto the slime beside it.',
    ),
);
const b = await chromium.launch();
for (const [name, html] of [
  ['compare-rules', one],
  ['other-cases', two],
] as const) {
  const p = await b.newPage({ viewport: { width: 2252, height: 900 } });
  writeFileSync(`${dir}/${name}.html`, html);
  await p.goto(`file://${dir}/${name}.html`);
  await p.screenshot({ path: `${dir}/${name}.jpg`, type: 'jpeg', quality: 88, fullPage: true });
}
await b.close();
