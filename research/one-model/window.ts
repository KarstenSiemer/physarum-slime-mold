// The coarsening of a net without food (Baumgarten 2015): veins, junctions and cover in a fixed window, one line per dump.
//   OUT=<folder> node --import ./research/flow/register.mjs research/one-model/window.ts <start of a run's name> [...]
// The window is that of the camera, 35 x 26 mm, so 456 x 339 cells of the joined grid, in the middle of the dish.
// The grid of today is half as fine there, and so is its window. Readings:
//   body   the tube body of the engine (0.05 and more). Without the flow: the trail from the low level of the strain on
//   seen   of these cells those with at least the mean trail of the dish
//   level  trail above 0.25 deposits: the level of research/coarsening, right for the scene of today only
//   whole  as `level`, over the whole dish: this repeats the known numbers of research/coarsening
// Veins and their junctions come from the code of research/coarsening. `holes` are the closed meshes.
import { appendFileSync, readdirSync } from 'node:fs';
import { lacunae, veins } from '../coarsening/measure.ts';
import { network } from '../flow/prototype/tokyo.ts';
import { groundOf, readDump } from './dump.ts';

const OUT = process.env.OUT ?? 'research/one-model/out/base';
const DEPOSIT = 5;
const names = process.argv.slice(2);
const files = readdirSync(`${OUT}/dumps`)
  .filter((f) => names.some((n) => f.startsWith(n)))
  .sort();
for (const file of files) {
  const { head, strains } = readDump(`${OUT}/dumps/${file}`);
  const { w, h } = head;
  const { world } = groundOf(head);
  const { trail, tube } = strains[0]!;
  let [sum, cells] = [0, 0];
  for (let c = 0; c < w * h; c++) if (world.open[c]) [sum, cells] = [sum + trail[c]!, cells + 1];
  const size = head.model === 'joined' ? 1 : 0.5;
  const box = { w: Math.round(456 * size), h: Math.round(339 * size) };
  const [left, top] = [Math.floor((w - box.w) / 2), Math.floor((h - box.h) / 2)];
  /** The part of a mask inside the window. */
  const crop = (mask: Uint8Array) =>
    Uint8Array.from({ length: box.w * box.h }, (_, i) => mask[(top + Math.floor(i / box.w)) * w + left + (i % box.w)]!);
  const level = Uint8Array.from(trail, (v) => Number(v > 0.25 * DEPOSIT));
  const all: [string, Uint8Array, number, number][] = [
    ['body', crop(tube), box.w, box.h],
    ['seen', crop(tube.map((v, c) => Number(v && trail[c]! >= sum / cells))), box.w, box.h],
  ];
  if (head.model === 'today') all.push(['level', crop(level), box.w, box.h], ['whole', level, w, h]);
  for (const [reading, mask, mw, mh] of all) {
    const { lengths, degrees } = veins(network(mask, mw, mh, []).links);
    const cover = mask.reduce((a, b) => a + b, 0) / mask.length;
    const three = degrees.filter((d) => d === 3).length / Math.max(1, degrees.length);
    const length = lengths.reduce((a, b) => a + b, 0);
    const holes = lacunae(mask, mw, mh, 20 * (size * 2) ** 2).count;
    const row = { name: head.name, step: head.step, reading, veins: lengths.length, length, cover, three, holes };
    appendFileSync(`${OUT}/window.jsonl`, `${JSON.stringify(row)}\n`);
    console.log(
      `${head.name} ${String(head.step).padStart(6)} ${reading.padEnd(5)} | veins ${String(lengths.length).padStart(4)} mean length ${(length / Math.max(1, lengths.length)).toFixed(1)} | cover ${cover.toFixed(2)} | junctions of three ${three.toFixed(2)} | holes ${String(holes)}`,
    );
  }
}
