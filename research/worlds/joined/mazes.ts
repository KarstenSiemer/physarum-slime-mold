// The measures of the mazes, on the dumps of run.gpu.test.ts; go.sh calls it. A tube is trail above a fixed level (5), so
// that no crowd elsewhere in the maze changes what counts as one. The measures of the repository take twice the mean:
// DIR=<out>/ node --import ./research/flow/register.mjs research/flow/engine/measure-maze.ts <name>
// Usage: node --import ./research/flow/register.mjs research/worlds/joined/mazes.ts <list.json>
//
// first: the first dump whose tubes join the foods. lost: later dumps that do not. length: the way through the tubes
// over the shortest way through the maze. off: cells of tubes from which the way from food to food is `far` cells or
// more longer than the shortest one, over all cells of tubes. seen: the share of these detour cells that the colony had
// covered when the foods joined (a choice needs a high share). flow: the share of the cells with a flow memory above
// 0.5 that lie on detours. edge: the step from which no cell has an edge (the rim rules are off from then on).
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { presetById, type EnvShape } from '../../../src/model/presets.ts';
import { buildWorld, geodesic, siteCells } from '../../flow/prototype/world.ts';

interface Job {
  name: string;
  scene: string;
  steps?: number[];
  env?: EnvShape[];
}
const list = process.argv[2]!;
const LEVEL = 5;
const f32 = (file: string) =>
  new Float32Array(new Uint8Array(Buffer.from(readFileSync(file, 'utf8'), 'base64')).buffer);
for (const j of JSON.parse(readFileSync(list, 'utf8')) as Job[]) {
  const path = `${dirname(list)}/${j.name}`;
  if (!j.scene.includes('maze') || !existsSync(`${path}.jsonl`)) continue;
  const corn = j.scene === 'corn-maze';
  const [w, h, far] = corn ? [480, 320, 30] : [512, 320, 120];
  const world = buildWorld(w, h, 'box', j.env ?? presetById(j.scene)!.env ?? []);
  const [A, B] = [geodesic(world, siteCells(world, 0)), geodesic(world, siteCells(world, 1))];
  const route = Math.min(...siteCells(world, 1).map((c) => A[c]!));
  const detour = Array.from({ length: w * h }, (_, c) => (world.open[c] ? A[c]! + B[c]! - route : -1));
  const isFar = (c: number) => detour[c]! >= far && detour[c]! < 1e6;
  const farCells = detour.filter((_, c) => isFar(c)).length;
  const log = readFileSync(`${path}.jsonl`, 'utf8').trim().split('\n').slice(1);
  const rows = log.map((l) => JSON.parse(l) as { step: number; gaps?: number; alive: number[] });
  const seen = new Uint8Array(w * h);
  let [first, seenAt, clean, last] = [0, 0, 0, ''];
  const lost: number[] = [];
  const steps = (j.steps ?? []).filter((s) => existsSync(`${path}-trail-${s}.f32.b64`));
  let tail = [0, 0];
  for (const s of steps) {
    const [t, D] = [f32(`${path}-trail-${s}.f32.b64`), f32(`${path}-D-${s}.f32.b64`)];
    let [tube, off, flow, offFlow, on, dead, covered] = [0, 0, 0, 0, 0, 0, 0];
    for (let c = 0; c < w * h; c++) {
      if (!world.open[c]) continue;
      if (t[c]! > 0.5 && !first) seen[c] = 1;
      if (isFar(c)) dead += t[c]! / farCells;
      if (isFar(c) && seen[c]) covered++;
      if (t[c]! > LEVEL) {
        tube++;
        if (isFar(c)) off++;
      }
      if (D[c]! > 0.5) {
        flow++;
        if (isFar(c)) offFlow++;
      }
      if (detour[c]! >= 0 && detour[c]! < 20) on += t[c]!;
    }
    const strong = (c: number) => !!world.open[c] && (t[c]! > LEVEL || !!world.food[c]);
    const through = geodesic(world, siteCells(world, 0), strong);
    const way = Math.min(...siteCells(world, 1).map((c) => through[c]!));
    const isJoined = Number.isFinite(way);
    if (isJoined && !first) [first, seenAt] = [s, covered / farCells];
    if (!isJoined && first) lost.push(s);
    if (off / Math.max(1, tube) >= 0.02 || !isJoined) clean = 0;
    else clean ||= s;
    if (s > steps.at(-1)! - 10000) tail = [tail[0]! + (isJoined && off / tube < 0.02 ? 1 : 0), tail[1]! + 1];
    last = `${s}: joined ${isJoined ? 'yes' : 'NO'} length ${(way / route).toFixed(2)} off ${(off / Math.max(1, tube)).toFixed(4)} flow ${(offFlow / Math.max(1, flow)).toFixed(4)} dead/on ${(dead / Math.max(1e-9, on / detour.filter((d) => d >= 0 && d < 20).length)).toFixed(4)} alive ${rows.find((r) => r.step === s)?.alive[0]}`;
  }
  const edge = rows.find((r) => r.gaps === 0)?.step ?? 'never';
  console.log(
    `${j.name.padEnd(22)} route ${route.toFixed(0)} first ${first || 'NEVER'} seen ${seenAt.toFixed(2)} lost ${lost.join(',') || '-'} clean from ${clean || 'NEVER'} tail ${tail.join('/')} edge off ${edge} | ${last}`,
  );
}
