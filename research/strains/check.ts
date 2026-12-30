// Checks measure.ts on made fields with known answers. No GPU:
//   node --import ./research/flow/register.mjs research/strains/check.ts
import assert from 'node:assert/strict';
import { alike, clumpOf, lookOf, packTrail, pairsOf, stateOf, tonesOf, unpackTrail, type Field } from './measure.ts';

const [w, h] = [512, 512];
let state = 7;
const random = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const make = (of: (x: number, y: number) => number) =>
  Float32Array.from({ length: w * h }, (_, c) => of(c % w, (c / w) | 0));

// Stripes 6 wide, 16 apart, at 30 degrees.
const wave = (x: number, y: number) => ((x * Math.cos(0.5236) + y * Math.sin(0.5236)) % 16) + 0;
const stripes = lookOf(
  make((x, y) => (wave(x, y) < 6 ? 0.8 : 0.05)),
  w,
  h,
);
console.log('stripes', stripes);
assert(Math.abs(stripes.ground - 10 / 16) < 0.05 && Math.abs(stripes.thick - 6) < 1.5, 'stripes: ground, thickness');
assert(Math.abs(stripes.distance - 16) < 4 && stripes.lines > 0.9 && stripes.loops < 0.1, 'stripes: distance, lines');

// A lattice of lines: square holes 20 wide, lines 4 wide.
const net = lookOf(
  make((x, y) => (x % 24 < 4 || y % 24 < 4 ? 0.8 : 0)),
  w,
  h,
);
console.log('net', net);
assert(Math.abs(net.loops - 1e4 / 576) < 2.5 && net.largest > 0.99 && net.holeSpread < 0.1, 'net: loops, one piece');

// Dots, radius 5, 24 apart.
const dots = lookOf(
  make((x, y) => (Math.hypot((x % 24) - 12, (y % 24) - 12) < 5 ? 0.8 : 0)),
  w,
  h,
);
console.log('dots', dots);
assert(dots.lines < 0.5 && Math.abs(dots.pieces - 1e4 / 576) < 1.5 && dots.loops === 0, 'dots: pieces, not lines');

// An even field with a little noise has no contrast.
const even = lookOf(
  make(() => 0.7 + 0.03 * random()),
  w,
  h,
);
assert(even.contrast < 0.05, 'even field');

// Agents: random dust has about 0, also in a disc. Dust on lines has much more.
const dust = new Uint16Array(w * h);
const lined = new Uint16Array(w * h);
for (let k = 0; k < 1e5; k++) {
  const [x, y] = [Math.floor(random() * w), Math.floor(random() * h)];
  if (Math.hypot(x - 256, y - 256) < 150) dust[y * w + x]!++;
  if (y % 16 < 3) lined[y * w + x]!++;
}
const [d, l] = [clumpOf(dust, w, h).clump, clumpOf(lined, w, h).clump];
console.log('clump: dust', d, 'lines', l);
assert(d < 0.3 && l > 0.6, 'clump');

// Two strains: left and right halves against fine stripes of both; and one that moves to the other.
const field = (of: (x: number, y: number) => [number, number]): Field => {
  const trail = new Float32Array(w * h * 4);
  for (let c = 0; c < w * h; c++) trail.set(of(c % w, (c / w) | 0), c * 4);
  return { w, h, n: 2, trail, agents: [dust, lined] };
};
const halves = field((x) => (x < 256 ? [1, 0] : [0, 1]));
const fine = field((x) => (x % 16 < 8 ? [1, 0] : [0, 1]));
const moved = field((x) => (x < 266 ? [1, 0] : [0, 1]));
const t = [halves, fine, moved].map((f) => tonesOf(f));
const [ph, pf] = [pairsOf(t[0]!, t[2]!, w, h)[0]!, pairsOf(t[1]!, t[1]!, w, h)[0]!];
console.log('halves', ph, 'fine', pf);
assert(ph.mix < 0.1 && pf.mix > 0.8 && pf.touch > 5 * ph.touch, 'pairs: mix, touch');
const same = field((x) => (x % 16 < 8 ? [1, 1] : [0, 0]));
assert(pf.blend < 0.01 && pairsOf(tonesOf(same), tonesOf(same), w, h)[0]!.blend > 0.99, 'pairs: blend');
assert(ph.aToB > 0.9 && ph.bToA === 0, 'pairs: a takes land of b, b takes none');
assert(Math.abs(stateOf(halves).rules[0]! - 0.5) < 0.02, 'half of the land each');
assert(alike(t[0]!, t[0]!)[0]! > 0.999 && alike(t[0]!, t[1]!)[0]! < 0.5, 'likeness');
// A strong net on thin dust that holds most of the trail: the net sets the level. And the trail in bytes comes back.
const dusty: Field = { ...field((x, y) => [x % 40 < 3 || y % 40 < 3 ? 300 : 10 + 10 * random(), 0]), n: 1 };
const seen = lookOf(tonesOf(dusty)[0]!.tone, w, h);
assert(seen.contrast > 0.4 && Math.abs(seen.ground - 0.85) < 0.05, 'dust between tubes');
const back = new Float32Array(w * h * 4);
unpackTrail(packTrail(dusty, 0), back, 0);
assert(
  back.every((v, c) => c % 4 !== 0 || Math.abs(v / dusty.trail[c]! - 1) < 0.03),
  'trail in bytes',
);
console.log('all checks pass');
