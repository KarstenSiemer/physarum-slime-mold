// The settings of the runs that time the rules of shared cells (ADR 0109; README.md, part 37), as JSON for VITE_PATCH of
// bench.gpu.test.ts: form A of the study on 1,536 × 1,536 cells, with the six rules `on` or `off`.
//
//   node --import ./research/flow/register.mjs research/flow/engine/shared-cells.ts on
import { defaultStrain, type Settings } from '../../../src/model/params';

const mode = process.argv[2];
if (mode !== 'on' && mode !== 'off') {
  console.error('Usage: shared-cells.ts on|off');
  process.exit(1);
}
const rules = { sensorAdd: 30, stepAdd: 4.55, thickTrail: 40, lookAhead: 4, stepNoise: 0.5, crowdLimit: 16 };
const strain = {
  ...defaultStrain(0, 1),
  ...{
    sensorAngle: 45,
    rotationAngle: 45,
    randomTurn: 0.05,
    sensorOffset: 1.5,
    stepSize: 0.45,
    decay: 0.4,
    deposit: 5,
  },
  ...(mode === 'on' ? rules : {}),
};
const patch: Partial<Settings> = {
  model: 'extended',
  collisions: false,
  lattice: [1536, 1536],
  layout: 'center',
  density: 0.6,
  boundary: 'wrap',
  diffusion: 1,
  stepOrder: 'move-first',
  strains: [strain],
};
console.log(JSON.stringify(patch));
