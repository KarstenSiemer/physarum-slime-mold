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

/** One lane of a map with 4 lanes per cell (Sim.strainTrail()). */
export function laneOf(map: Float32Array, lane: number): Float32Array {
  const out = new Float32Array(map.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = map[i * 4 + lane] ?? 0;
  return out;
}
