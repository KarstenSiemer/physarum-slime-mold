import { describe, expect, it } from 'vitest';
import { agentsTent, meanReference } from './look-reference';
import { MEAN_SHARE } from './render';

describe('the CPU references of the looks', () => {
  it('starts the mean of the agents as the plain mean of the frames, then takes MEAN_SHARE of each', () => {
    // Frames until the share 1 / (n + 1) falls to MEAN_SHARE give their plain mean: 4.5.
    const frames = Array.from({ length: Math.round(1 / MEAN_SHARE) }, (_, n) => Float32Array.of(n % 10, 0, 0, 0));
    expect(meanReference(frames)[0]).toBeCloseTo(4.5, 5);
    const more = [...frames, Float32Array.of(10, 0, 0, 0)];
    expect(meanReference(more)[0]).toBeCloseTo(4.5 + (10 - 4.5) * MEAN_SHARE, 5);
  });

  it('gives 1 where every cell holds an agent, and less beside the edge of a box', () => {
    const [w, h] = [12, 10];
    const full = new Float32Array(w * h * 4);
    for (let c = 0; c < w * h; c++) full[c * 4] = 1;
    expect(agentsTent(full, w, h, [6.2, 4.7], 1)[0]).toBeCloseTo(1, 6);
    expect(agentsTent(full, w, h, [6.2, 4.7], 5)[0]).toBeCloseTo(1, 6);
    // At the first column the cell outside the box weighs 0.5 of the 2.5 of a row.
    expect(agentsTent(full, w, h, [0.5, 4.5], 1)[0]).toBeCloseTo(0.8, 6);
    // A single agent at the centre of the tent of 1.5 cells: its weight 1.5², of 2.5² in all.
    const one = new Float32Array(w * h * 4);
    one[(4 * w + 6) * 4] = 1;
    expect(agentsTent(one, w, h, [6.5, 4.5], 0.25)[0]).toBeCloseTo(2.25 / 6.25, 6);
  });
});
