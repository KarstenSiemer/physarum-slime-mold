// How full the colonies of the scenes with one agent per cell are, seed 1 (measure.ts colonyOf(), ADR 0114). It writes
// out/gaps.jsonl. Variables: VITE_LOOK_SCENES, VITE_LOOK_STEPS (lists).
import { it } from 'vitest';
import { colonyOf } from './measure';
import { list, round, saveRows, start } from './run';

const SCENES = list('SCENES', 'network,three-networks,tokyo,shrinking');
const STEPS = list('STEPS', '500,1500').map(Number);

it('counts the gaps of the colonies', async () => {
  const rows: object[] = [];
  for (const id of SCENES) {
    const run = await start(id, 800);
    const { sim } = run.engine;
    for (const step of STEPS) {
      await run.to(step);
      const cells = new Float32Array(sim.width * sim.height);
      for (const a of await sim.readAgents()) {
        // Bit 2: the agent lives.
        if ((a.bits & 4) !== 0) cells[Math.floor(a.y) * sim.width + Math.floor(a.x)] = 1;
      }
      const { colony, held, gaps, full } = colonyOf(cells, sim.width, sim.height);
      const share = { colony: round(colony), held: round(held), gaps: round(gaps), full: round(full) };
      rows.push({ scene: id, step: sim.step, width: sim.width, height: sim.height, ...share });
    }
    run.destroy();
  }
  await saveRows('gaps', rows);
}, 3_600_000);
