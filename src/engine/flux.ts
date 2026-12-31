// The flux of an edge as the solver of the joined rules stores it (ADR 0143): the same bits as packF() and unpackF() in
// shaders/flux.wgsl. The CPU copy of the solver and the reads and writes of the tests use it.

/** The words of a cell in the store: 3 for each of its 4 own edges. */
export const FLUX_WORDS = 12;

/** The nearest whole number, and the even one of two that are as near: round() of WGSL and roundEven() of GLSL. */
const roundEven = (x: number) => {
  const r = Math.round(x);
  return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
};

/** The largest whole number that a lane holds, 22 bits with the sign. */
const TOP = 0x1fffff;
const bits = new DataView(new ArrayBuffer(4));

/** The exponent that the store keeps for the largest lane, 0 for a flux that it stores as 0. */
function exponentOf(lanes: ArrayLike<number>, at: number): number {
  let most = 0;
  for (let k = 0; k < 4; k++) most = Math.max(most, Math.abs(lanes[at + k] ?? 0));
  bits.setFloat32(0, most);
  const e = bits.getUint32(0) >>> 23;
  return e < 60 ? 0 : e;
}
/** A lane as a whole number of units of the store, `up` of them for 1. The 0 at the end turns −0 into 0. */
const steps = (x: number, up: number) => Math.min(TOP, Math.max(-TOP, roundEven(x * up))) + 0;

/** Rounds the 4 lanes from `at` on to what the store gives back: unpackedFlux(packedFlux()) in place, and faster. */
export function roundFlux(lanes: Float32Array, at: number): void {
  const e = exponentOf(lanes, at);
  const [up, down] = [2 ** (147 - e), 2 ** (e - 147)];
  for (let k = at; k < at + 4; k++) lanes[k] = e === 0 ? 0 : steps(lanes[k] ?? 0, up) * down;
}

/**
 * The flux of the 4 lanes of an edge as 3 words. 22 bits per lane, a whole number of units of 2^-21 of the next power of
 * two above the largest lane, and in the top 8 bits of the last word the exponent of that power. A largest lane below 2^-67
 * is stored as 0.
 */
export function packedFlux(lanes: ArrayLike<number>): Uint32Array {
  const v = Float32Array.from({ length: 4 }, (_, k) => lanes[k] ?? 0);
  const e = exponentOf(v, 0);
  if (e === 0) return new Uint32Array(3);
  const [a = 0, b = 0, c = 0, d = 0] = Array.from(v, (x) => steps(x, 2 ** (147 - e)) & 0x3fffff);
  return Uint32Array.of(a | (d << 22), b | ((d >>> 10) << 22), c | ((d >>> 20) << 22) | (e << 24));
}

/** The flux of the 4 lanes that the 3 words of packedFlux() hold. */
export function unpackedFlux(words: ArrayLike<number>): Float32Array {
  const [a = 0, b = 0, c = 0] = Array.from(words);
  const e = c >>> 24;
  if (e === 0) return new Float32Array(4);
  const last = (a >>> 22) | ((b >>> 22) << 10) | (((c >>> 22) & 3) << 20);
  return Float32Array.from([a, b, c, last], (n) => ((n << 10) >> 10) * 2 ** (e - 147));
}

/** The store of whole cells as 16 values per cell, 4 lanes of each own edge (Sim.readFlux()). */
export function unpackedCells(words: Uint32Array): Float32Array {
  const out = new Float32Array((words.length / 3) * 4);
  for (let i = 0; i < words.length / 3; i++) out.set(unpackedFlux(words.subarray(i * 3, i * 3 + 3)), i * 4);
  return out;
}

/** The store that holds `lanes`, 16 values per cell (Sim.writeFlux()). */
export function packedCells(lanes: Float32Array): Uint32Array<ArrayBuffer> {
  const out = new Uint32Array((lanes.length / 4) * 3);
  for (let i = 0; i < lanes.length / 4; i++) out.set(packedFlux(lanes.subarray(i * 4, i * 4 + 4)), i * 3);
  return out;
}
