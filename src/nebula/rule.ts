/**
 * The rule of an agent of the nebula, after the Monte Carlo Physarum Machine (Elek et al. 2022): it compares two
 * places, straight ahead and one random direction, and chance decides. shaders/agents.wgsl runs this rule.
 */

/** How strictly an agent prefers the stronger trail: the exponent s of the chance to turn. */
export const EXPONENT = 5;

/** The chance to turn to the side: side^s / (ahead^s + side^s). Without any trail the agent flies on. */
export function turnChance(ahead: number, side: number, s = EXPONENT): number {
  const top = Math.max(ahead, side);
  if (top <= 1e-6) return 0;
  // The larger value scales both, so that a small number to a power stays above zero.
  const pa = (ahead / top) ** s;
  const ps = (side / top) ** s;
  return ps / (pa + ps);
}
