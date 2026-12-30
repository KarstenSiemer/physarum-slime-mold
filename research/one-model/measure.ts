// Measures the dumps of runs: three lines per dump (readings()), the same as rows in <OUT>/measures.jsonl, and a picture of what counted.
//   OUT=<folder> node --import ./research/flow/register.mjs research/one-model/measure.ts <start of a run's name> [...]
// In the picture: green = the net, grey = tubes outside it, white = its lines, orange = lines that were cut away, blue = foods.
// For the scenes of Tokyo the 33 cities of the paper count (Tero 2010, Fig. 2); `CITIES=36` takes all.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { TOKYO_CITIES, TOKYO_MEASURED } from '../../src/model/tokyo.ts';
import { writePng, type World } from '../flow/prototype/world.ts';
import { groundOf, readDump, type Strain } from './dump.ts';
import { joined, today } from './joined.ts';
import { measureMaze, zones, type Zones } from './maze.ts';
import { groundCells, measureNet, type Drawn, type Food } from './net.ts';

const OUT = process.env.OUT ?? 'research/one-model/out/base';
const MAZES = ['maze', 'foraging-maze', 'snail-maze', 'corn-maze'];
const extra = new Set<string>(TOKYO_CITIES.slice(TOKYO_MEASURED).map(([name]) => name));
const names = process.argv.slice(2);
const files = readdirSync(`${OUT}/dumps`).filter((f) => names.some((n) => f.startsWith(n)));
if (files.length === 0) throw new Error(`no dump in ${OUT}/dumps starts with ${names.join(' or ')}`);
mkdirSync(`${OUT}/measured`, { recursive: true });

function draw(file: string, w: number, h: number, world: World, foods: Food[], { parts, lines }: Drawn) {
  const rgb = new Uint8Array(w * h * 3);
  const paint = (c: number, color: readonly number[]) => {
    rgb.set(color, c * 3);
  };
  for (let c = 0; c < w * h; c++) {
    if (!world.open[c]) paint(c, [40, 40, 60]);
    if (parts[c]) paint(c, parts[c] === 1 ? [40, 130, 70] : [110, 110, 110]);
    if (lines[c]) paint(c, lines[c] === 1 ? [255, 255, 255] : [255, 150, 40]);
  }
  for (const f of foods)
    for (const d of f.discs)
      for (let i = 0; i < 200; i++) {
        const [x, y] = [d.x + d.r * Math.cos(i / 31.8), d.y + d.r * Math.sin(i / 31.8)].map(Math.floor) as [
          number,
          number,
        ];
        if (x >= 0 && y >= 0 && x < w && y < h) paint(y * w + x, [90, 170, 255]);
      }
  writePng(file, w, h, rgb);
}

// A dump that is measured again takes the place of its old row.
const table = `${OUT}/measures.jsonl`;
const rows = new Map<string, string>();
for (const line of existsSync(table) ? readFileSync(table, 'utf8').trim().split('\n').filter(Boolean) : []) {
  const { name, step, strain, reading } = JSON.parse(line) as {
    name: string;
    step: number;
    strain: number;
    reading: string;
  };
  rows.set(`${name} ${String(step)} ${String(strain)} ${reading}`, line);
}

/**
 * Three readings of the same dump. Give all three with a result.
 *   body  the tube body of the engine, 0.05 and more. This is the rule of the check, so it decides. In the joined model it also
 *         holds the thin sheet between the tubes. The shape `sheet` then is no pass: the tubes are not apart
 *   seen  of these cells those with at least the mean trail of the ground: near to the tubes that the picture shows. On the
 *         scenes of today it gives the known verdicts too, once the net is settled
 *   flow  of these cells those whose flow memory is 0.05 and more: the tubes that carry flow. It was chosen after a look at the
 *         first joined runs, out of eight masks, and it is kind to them. On today's Maze it is right from step 7,000 on. On
 *         today's Tokyo it is wrong (length 1.52, known 1.79). So it describes, and it never makes a pass alone
 */
function readings({ tube, trail, memory }: Strain, open: Uint8Array, flow: boolean): Record<string, Uint8Array> {
  let [sum, cells] = [0, 0];
  for (let c = 0; c < trail.length; c++) if (open[c]) [sum, cells] = [sum + trail[c]!, cells + 1];
  return {
    body: tube,
    seen: tube.map((v, c) => Number(v && trail[c]! >= sum / cells)),
    ...(flow ? { flow: tube.map((v, c) => Number(v && memory[c]! >= 0.05)) } : {}),
  };
}

const kept = new Map<string, { world: World; foods: Food[]; z?: Zones }>();
const fixed = (v: number, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '-');
for (const file of files.sort()) {
  const { head, strains } = readDump(`${OUT}/dumps/${file}`);
  const { w, h, scene, model } = head;
  const key = `${scene} ${model} ${String(w)}`;
  let g = kept.get(key);
  if (!g) {
    g = groundOf(head);
    if (MAZES.includes((model === 'joined' ? joined : today)(scene).base))
      g.z = zones(g.world, g.foods, w / (today(scene).settings.lattice?.[0] ?? 512));
    kept.set(key, g);
  }
  const { world, z } = g;
  const foods = process.env.CITIES === '36' ? g.foods : g.foods.filter((f) => !extra.has(f.name));
  const first = g.foods[0];
  const land = first ? groundCells(world.open, w, h, Math.floor(first.y) * w + Math.floor(first.x)) : world.open;
  for (const [k, s] of strains.entries()) {
    // In a maze the shortest way runs between the walls. In Tokyo the paper takes the straight line.
    const way = z && (() => z.route);
    const of = strains.length > 1 ? ` strain ${String(k)}` : '';
    const maze = z && measureMaze(world, z, s.trail, s.tube);
    if (maze)
      console.log(
        `${head.name}${of} ${String(head.step).padStart(6)} maze | joined ${String(maze.joined)} (trail ${String(maze.joinedTrail)}) way ${fixed(maze.tube, 3)} | dead ends over route: trail ${fixed(maze.dead, 4)} tubes ${fixed(maze.deadTube, 4)}`,
      );
    for (const [reading, mask] of Object.entries(readings(s, land, head.flow))) {
      const { parts, lines, ...net } = measureNet({ w, h, mask, open: world.open, foods, trail: s.trail, way });
      const id = { name: head.name, step: head.step, strain: k, reading };
      rows.set(
        `${head.name} ${String(head.step)} ${String(k)} ${reading}`,
        JSON.stringify({ ...id, ...net, ...(reading === 'body' ? { maze } : {}) }),
      );
      console.log(
        `${head.name}${of} ${String(head.step).padStart(6)} ${reading.padEnd(4)} | ${String(net.joined)}/${String(net.foods)} ${net.shape} loops ${String(net.loops)} TL ${fixed(net.tl)} St ${fixed(net.steiner)} MD ${fixed(net.md)} FT ${fixed(net.ft)} | width ${fixed(net.width, 1)} twigs ${fixed(net.twigs)} | tube ${String(net.tube)} cover ${fixed(net.cover)} loose ${fixed(net.loose, 3)} pieces ${String(net.pieces)} | outside: tubes ${fixed(net.outTube)} trail ${fixed(net.outTrail)}`,
      );
      const strain = strains.length > 1 ? `-${String(k)}` : '';
      draw(`${OUT}/measured/${file.replace('.gz', '')}${strain}-${reading}.png`, w, h, world, foods, { parts, lines });
    }
  }
}
writeFileSync(table, `${[...rows.values()].join('\n')}\n`);
