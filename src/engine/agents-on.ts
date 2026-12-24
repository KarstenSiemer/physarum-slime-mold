/** A disc of the grid, in cells: its centre and its radius. */
export interface Disc {
  x: number;
  y: number;
  r: number;
}

/**
 * How many living agents, of all strains, stand on each disc (Sim.agentsOn()). An agent stands on a disc when the centre
 * of its cell lies within the radius. `agents` holds 4 numbers per agent, its position first, and `alive` tells from
 * the index of an agent whether it lives: the two backends pack the alive bit in their own way.
 */
export function countOn(agents: Float32Array, alive: (i: number) => boolean, discs: readonly Disc[]): number[] {
  const counts = discs.map(() => 0);
  for (let i = 0; i * 4 < agents.length; i++) {
    if (!alive(i)) continue;
    const [x, y] = [Math.floor(agents[i * 4] ?? 0) + 0.5, Math.floor(agents[i * 4 + 1] ?? 0) + 0.5];
    discs.forEach((d, k) => {
      if (Math.hypot(x - d.x, y - d.y) <= d.r) counts[k] = (counts[k] ?? 0) + 1;
    });
  }
  return counts;
}
