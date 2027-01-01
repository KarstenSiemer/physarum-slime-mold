import { MAX_STRAINS, sharesCells, type Settings } from '../model/params';
import { tubesShown } from './tubes';

// The whole net (ADR 0145): while agents share cells, the gel, the glow and paper draw every line of agents. The rule
// stands in render.wgsl and height.frag (netAt()), with a reference on the CPU in net-reference.ts.

/** The radiance of the white level before the Exposure (exposure.ts TARGET). */
const WHITE = 1.3;

/** The height of the thinnest line, as a share of the white level. The gel ends at an edge, so a line needs more there. */
const LOWEST: Record<Settings['style'], number> = { gel: 0.1, glow: 0.05, paper: 0.05, agents: 0 };

/**
 * Whether the picture draws the whole net. With one agent per cell it does not need to: the black level lies below the
 * plasm there (ADR 0062). The picture of the tubes shows the flow and not the trail, so an agent leaves no mark in it.
 */
export const netOn = (s: Pick<Settings, 'style' | 'model' | 'collisions' | 'showTubes' | 'flow'>) =>
  s.style !== 'agents' && sharesCells(s) && !tubesShown(s);

/**
 * The share of a deposit that stays in its cell after `passes` means over 3 × 3 cells: the square of the middle number of
 * the row that the passes make of a single 1. 1 / 9 for one and for two passes, 1 without a pass.
 */
export function markShare(passes: number): number {
  let row = [1];
  for (let p = 0; p < passes; p++)
    row = Array.from({ length: row.length + 2 }, (_, i) => ((row[i - 2] ?? 0) + (row[i - 1] ?? 0) + (row[i] ?? 0)) / 3);
  return (row[(row.length - 1) / 2] ?? 1) ** 2;
}

/**
 * The trail that one agent of each strain leaves in its cell in one step, after the diffusion and the decay, times the
 * factor of Balance strains: no cell that an agent moved into in open ground holds less. 1 for a strain that is not there.
 */
export function netMarks(s: Pick<Settings, 'diffusion' | 'strains'>, gains: readonly number[]): number[] {
  const share = markShare(s.diffusion);
  return Array.from({ length: MAX_STRAINS }, (_, i) => {
    const strain = s.strains[i];
    // A strain that deposits nothing has no trail to draw. The mark must not be 0: the shaders divide by it.
    return strain ? Math.max(strain.deposit * (1 - strain.decay) * share * (gains[i] ?? 1), 1e-4) : 1;
  });
}

/** What the view needs for the whole net: the marks, the white level, the exposure above a black level of 0, the lowest line. */
export interface Net {
  marks: number[];
  white: number;
  exposure: number;
  lowest: number;
  /** How much Fine traces lifts a cell above the mean of the cells around it, as a factor of the difference. */
  ridge: number;
}

/** The numbers of the whole net from the levels of the frame: its `exposure` with the Exposure in it, and its `black`. */
export function netOf(s: Settings, exposure: number, black: number, gains: readonly number[]): Net {
  const top = WHITE * 2 ** s.exposure;
  const marks = netMarks(s, gains);
  const lowest = LOWEST[s.style];
  const ridge = s.fineTraces;
  // Before the first measurement there is no exposure yet, and the picture is dark.
  if (!(exposure > 0)) return { marks, white: 1, exposure: 0, lowest, ridge };
  const white = top / exposure + black;
  return { marks, white, exposure: top / white, lowest, ridge };
}
