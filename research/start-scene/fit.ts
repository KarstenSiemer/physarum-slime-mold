// What a device holds of the start scene Three strains on a lattice of 384 × 384 and of 1,024 × 1,024 cells (ADR 0106).
// It runs the fit of the engine itself (Engine.fit()) on the CPU backend of the engine tests, with the limits of each
// backend, for the memory hints and canvases of research/electrode/fit.ts. It prints the bytes that the engine counts
// for each lattice, then one line per backend and memory hint: the grid that the scene runs on, by canvas.
// Usage: node --import ./research/flow/register.mjs research/start-scene/fit.ts
import { CpuBackend } from '../../src/engine/cpu-backend.ts';
import { Engine } from '../../src/engine/engine.ts';
import { growthOn } from '../../src/engine/pack.ts';
import {
  capacityCount,
  estimateBytes,
  flowBytesPerCell,
  GROWTH_BYTES_PER_AGENT,
  GROWTH_BYTES_PER_CELL,
  memoryBudget,
  slimeBytesPerCell,
  tubesBytesPerCell,
} from '../../src/engine/sizing.ts';
import { constrain, type Lattice, type Settings } from '../../src/model/params.ts';
import { presetById } from '../../src/model/presets.ts';
import { BACKENDS, CANVASES, MEMORY } from '../electrode/fit.ts';

const LATTICES: Lattice[] = [
  [384, 384],
  [1024, 1024],
];
const MiB = 2 ** 20;

const scene = presetById('three-networks');
if (!scene) throw new Error('no scene three-networks');
const settingsOn = (lattice: Lattice): Settings => ({ ...scene.settings(), lattice });

// The bytes as Engine.fit() counts them for this scene: no covered food, no territory, sinks or drift, no view trail.
for (const limits of BACKENDS)
  for (const lattice of LATTICES) {
    const s = constrain({ ...settingsOn(lattice), collisions: limits.supportsCollisions });
    const growth = growthOn(s);
    const perCell =
      limits.bytesPerCell +
      (growth ? GROWTH_BYTES_PER_CELL : 0) +
      flowBytesPerCell(s) +
      tubesBytesPerCell(s, limits.tubeMapBytesPerCell) +
      slimeBytesPerCell(s);
    const perAgent = limits.bytesPerAgent + (growth ? GROWTH_BYTES_PER_AGENT : 0);
    const [w, h] = lattice;
    const agents = Math.min(limits.maxAgents, capacityCount(s, w, h));
    const bytes = estimateBytes(w, h, agents, perCell, perAgent);
    console.log(
      `${limits.name}, ${lattice.join(' × ')}: ${perCell.toFixed(2)} B per cell, ${String(agents)} agents of ` +
        `${String(perAgent)} B, ${(bytes / MiB).toFixed(1)} MiB; budget without a hint ${String(memoryBudget() / MiB)} MiB`,
    );
  }

const device = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
try {
  for (const limits of BACKENDS)
    for (const memory of MEMORY) {
      const grids: string[] = [];
      for (const lattice of LATTICES) {
        const byCanvas: string[] = [];
        for (const canvas of CANVASES) {
          const backend = new CpuBackend();
          Object.assign(backend, limits);
          const engine = await Engine.create(
            { width: canvas[0], height: canvas[1] } as HTMLCanvasElement,
            settingsOn(lattice),
            undefined,
            backend,
          );
          Object.defineProperty(globalThis, 'navigator', { value: { deviceMemory: memory }, configurable: true });
          const f = engine.fit(settingsOn(lattice));
          byCanvas.push(f.lattice ? 'lattice' : String(f.resolution));
        }
        grids.push(`${String(lattice[0])}: ${[...new Set(byCanvas)].join('/')}`);
      }
      const hint = memory === undefined ? 'no hint' : `${String(memory)} GB`;
      console.log(`${limits.name}, ${hint} (budget ${String(memoryBudget(memory) / MiB)} MiB): ${grids.join('; ')}`);
    }
} finally {
  if (device) Object.defineProperty(globalThis, 'navigator', device);
}
