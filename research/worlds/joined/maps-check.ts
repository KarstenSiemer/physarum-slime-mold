// Checks maps.ts against the maps of room.c on a dump, and on small grounds with walls.
//
//   research/worlds/out/room maps=<dump.bin> seed=7 name=x out=<folder> tr=0.0125 da=1 na=0.5 ts=0.6
//   node --import ./research/flow/register.mjs research/worlds/joined/maps-check.ts [<dump.bin> 7 <folder>/x.maps]
import { readFileSync } from 'node:fs';
import { FAR, RIM, RimMaps } from './maps.ts';

const [dump, seed, ref] = process.argv.slice(2);
let bad = 0;
const check = (name: string, ok: boolean, text: string) => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${name}: ${text}`);
};
const read = (file: string) => new Uint8Array(readFileSync(file)).buffer;

if (dump && ref) {
  const buf = read(dump);
  const [, G = 0, , x0 = 0, y0 = 0, w = 0, h = 0] = new Int32Array(buf, 0, 8);
  const t = new Uint16Array(buf, 32 + w * h * 2, w * h);
  const trail = new Float32Array(G * G);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) trail[(y + y0) * G + x + x0] = t[y * w + x]! / 200;
  const want = new Float32Array(read(ref));
  // Without walls the distance is straight. `walls` takes the way along open cells, which is up to 2 % longer.
  for (const walls of [false, true]) {
    const maps = new RimMaps(G, G, new Uint8Array(G * G).fill(1), true, walls, RIM, Number(seed));
    maps.update(trail);
    const off = [0, 0, 0];
    let [cells, turned] = [0, 0];
    for (let c = 0; c < G * G; c++) {
      if (want[c * 4 + 2]! <= -15 && maps.D[c]! <= -15) continue;
      const [u, v] = [want[c * 4]! - maps.out[c * 4]!, want[c * 4 + 1]! - maps.out[c * 4 + 1]!];
      off[0] = Math.max(
        off[0]!,
        Math.abs(want[c * 4 + 2]! - maps.D[c]!) / Math.max(1, walls ? want[c * 4 + 2]! + 15 : 1),
      );
      cells++;
      if (Math.hypot(u, v) > 0.2) turned++;
      off[1] = Math.max(off[1]!, Math.hypot(u, v));
      off[2] = Math.max(off[2]!, Math.abs(want[c * 4 + 3]! - maps.out[c * 4 + 3]!));
    }
    const text = off.map((v, i) => `${['D', 'U', 'S'][i]!} ${v.toFixed(4)}`).join(', ');
    check(
      walls ? 'along open cells' : 'straight',
      // Along open cells the way outward turns far in some cells deep inside: so the check takes their share.
      walls ? off[0]! < 0.03 && off[2]! < 0.06 && turned < 0.01 * cells : Math.max(...off) < 0.01,
      `most off ${text}; U off by more than 0.2 in ${((100 * turned) / cells).toFixed(2)} % of the cells`,
    );
  }
}

/** Ground of 200 x 120 cells, closed on every side: the maps at a cell. */
const [W, H] = [200, 120];
type At = (x: number, y: number) => boolean;
function field(wall: At, plasm: At) {
  const [open, trail] = [new Uint8Array(W * H), new Float32Array(W * H)];
  for (let c = 0; c < W * H; c++) {
    const [x, y] = [c % W, (c / W) | 0];
    open[c] = wall(x, y) ? 0 : 1;
    trail[c] = open[c] && plasm(x, y) ? 20 : 0;
  }
  const maps = new RimMaps(W, H, open, false, open.includes(0), { ...RIM, na: 0 }, 1);
  maps.update(trail);
  return (x: number, y: number) => {
    const c = y * W + x;
    return { D: maps.D[c]!, x: maps.out[c * 4]!, y: maps.out[c * 4 + 1]!, S: maps.out[c * 4 + 3]! };
  };
}
type Values = ReturnType<ReturnType<typeof field>>;
const show = (v: Values) => `D ${v.D.toFixed(1)}, U (${v.x.toFixed(2)}, ${v.y.toFixed(2)}), S ${v.S.toFixed(2)}`;
const off = (v: Values) => v.D === FAR && v.x === 0 && v.y === 0 && v.S === 1;
const wall: At = (x) => x === 100 || x === 101;
const none: At = () => false;
const left: At = (x) => x < 100;

let v = field(wall, left)(95, 60);
check('a full room beside one never entered, no door: every rule is off', off(v), show(v));
v = field((x, y) => wall(x, y) && y >= 12, left)(97, 110);
check('a door at the top: the way outward runs along the wall to it', v.y < -0.9 && v.D > 80, show(v));
v = field(none, (x) => x < 60)(30, 60);
check('plasm up to x = 60: the way outward is straight on', v.x > 0.99 && Math.abs(v.D - 30) < 2, show(v));
v = field(none, () => true)(60, 60);
check('everything full: every rule is off', off(v), show(v));
const gap: At = (x, y) => !(x > 150 && x < 191 && y > 40 && y < 81);
v = field(none, gap)(40, 60);
check('a gap far away pulls', v.x > 0.99, show(v));
if (bad > 0) process.exit(1);
