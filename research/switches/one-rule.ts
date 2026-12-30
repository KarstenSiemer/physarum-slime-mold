// One supply rule for the light switches and for the joined rules, as a change of the shader text, for WebGPU and WebGL2.
//
// The supply R of a cell is the part of the reach that is left, 1 to 0:
// - 1 on a food that the strain covers, and on all plasm while the strain covers no food;
// - else the most R of the 8 cells at a distance of 3 (no wall between), less 3 / reach, or less 0.37 where the trail is thin;
// - 0 where no plasm lies.
// Plasm with R = 0 is cut off: no births, and it starves with the full chance, whatever the flow memory says.
// R stands as -R in the free lane w of the flow memory; a role of a port is above 0 there.
//
// The form to build has `levels` 0.4 and no other option: the limits of the trail come from the levels of a tube that the
// pass has. The other options are the forms that the runs compare. With `wait` a cut-off cell also starves only when its
// flow memory is below that, while a flux runs between foods; -1e-6 is then "cut off and waits".
//
// With the logarithm it is the rule of the study of the joined worlds (not in the repository): keep = 0.002^(3 / reach), 0.97 is a reach of 612 cells and
// 0.99 one of 1,855; its factor 0.1 on thin trail is 1 - 0.37.
import { f, swap } from '../worlds/joined/births.ts';

export interface One {
  /** The longest way from a food, in cells. */
  reach: number;
  /** The deposit of the strain: below 0.03 deposits a cell holds no plasm, below 0.8 it is thin. */
  deposit: number;
  /** The deposits below which a cell is thin; 0.8 without it, 0 for no loss on thin trail. */
  thin?: number | undefined;
  /** While a flux runs, a cut-off cell starves only below this flow memory. */
  wait?: number | undefined;
  /** No plasm below 0.45 of the low level of a tube, thin below this share of the full level, in place of the deposits. */
  levels?: number | undefined;
  /**
   * For comparison: a cut-off cell starves only while its flow memory is below this, and the flow memory of cut-off plasm
   * falls also while no flux runs.
   */
  grace?: number | undefined;
}

const THIN_LOSS = 0.37;
/** -w at or below this: cut off. */
const CUT = '0.00001';
const WAITS = '0.000001';
/** The flow passes: `update` writes R; every other read of the lane takes only a number above 0 for a role. */
function flow(code: string, r: One, gl: boolean): string {
  const store = gl ? 'result = vec4(d, body, g, code);' : 'textureStore(memoryOut, p, vec4f(d, body, g, code));';
  let text = code.replaceAll(').w != 0.0', ').w > 0.0').replace('if (m.w != 0.0)', 'if (m.w > 0.0)');
  if (!text.includes(store)) return text;
  const [int, vec, bool] = gl ? ['int', 'ivec2', 'bool'] : ['var', 'vec2i', 'var'];
  const lane = gl ? 'texelFetch(memory, n, 0).w' : 'textureLoad(memory, n, 0).w';
  const none = r.levels !== undefined ? '0.45 * U.d.y' : f(0.03 * r.deposit);
  const thin = r.levels !== undefined ? `${f(r.levels)} * (U.d.y + 1.0 / U.d.z)` : f((r.thin ?? 0.8) * r.deposit);
  text = swap(
    text,
    store,
    `${gl ? 'float' : 'var'} left = 0.0;
  if (food && m.y >= U.c.z) {
    left = 1.0;
  } else if (t >= ${none}) {
    ${bool} fedByFood = false;
    for (${int} i = 0; i < ${gl ? 'int' : 'i32'}(U.d.w) && !fedByFood; i++) { fedByFood = covered(i); }
    if (!fedByFood) {
      left = 1.0;
    } else {
      for (${int} k = 0; k < 9; k++) {
        ${gl ? 'ivec2' : 'let'} o = ${vec}(k % 3 - 1, k / 3 - 1);
        ${gl ? 'ivec2' : 'let'} n = openXY(p + 3 * o);
        if (k == 4 || n.x < 0 || openXY(p + o).x < 0 || openXY(p + 2 * o).x < 0) { continue; }
        ${gl ? 'float' : 'let'} w = ${lane};
        left = max(left, ${gl ? '(w > 0.0 ? 1.0 : -w)' : 'select(-w, 1.0, w > 0.0)'});
      }
      left = max(0.0, left - ${gl ? `(t < ${thin} ? ${THIN_LOSS} : ${(3 / r.reach).toFixed(8)})` : `select(${(3 / r.reach).toFixed(8)}, ${THIN_LOSS}, t < ${thin})`});${
        r.wait === undefined
          ? ''
          : `
      if (left == 0.0 && d >= ${f(r.wait)} && fed()) { left = ${WAITS}; }`
      }
    }
  }
  if (code == 0.0) { code = -left; }
  ${store}`,
  );
  if (r.grace !== undefined) {
    const adapt = gl ? 'if (fed()) d = max(' : 'if (fed()) { d = max(';
    text = swap(text, adapt, adapt.replace('fed()', 'm.w == 0.0 || fed()'));
  }
  return text;
}

/** The agent and growth passes. The end rule of the joined rules must be in `code` already. */
function readers(code: string, r: One, gl: boolean): string {
  let text = code;
  const cut = (m: string) =>
    `${m}.w == 0.0 && P.grid.w > 1u${r.grace === undefined ? '' : ` && ${m}.x < ${f(r.grace)}`}`;
  const at = (s: string) => (gl ? `flowMemoryOf(${s}, q)` : `textureLoad(flowMemory, q, ${s}, 0)`);
  const own = gl ? 'bitsOf(a) & 3u' : 'a.bits & 3u';
  // Starvation: the full chance F.e.x. Without the end rule and with it.
  const [rand, ref] = gl ? ['float', 'r'] : ['let', '&r'];
  const plain = `return rand(${ref}) < F.e.x * F.e.y / (d * d + F.e.y);`;
  const ends = `return rand(${ref}) < share * F.e.x * low / (d * d + low);`;
  for (const line of [plain, ends])
    if (text.includes(line))
      text = swap(
        text,
        line,
        `${gl ? 'vec4' : 'let'} here = ${at(own)};
  ${rand} hunger = rand(${ref});
  if (${cut('here')}) { return hunger < F.e.x; }
  ${line.replace(`rand(${ref})`, 'hunger')}`,
      );
  // Births of dead agents: those of the flow, and those of shared cells, which stand after this line.
  const drawn = `${gl ? 'vec4' : 'let'} m = ${at(own)};`;
  if (text.includes(gl ? 'Spot respawn(' : 'fn respawn('))
    text = swap(text, drawn, `${drawn}\n  if (abs(m.w) < ${CUT}) { return none; }`);
  // Division: the cell of the parent or one of its 8 neighbours has supply. An agent that has just come onto bare ground
  // stands on a cell that has none yet: with its own cell alone a front grows a fifth more slowly.
  const parent = gl ? 'if (starved(bits & 3u, q)) return -1;' : 'if (starved(s, q)) { return -1; }';
  if (text.includes(parent)) {
    const head = gl ? 'bool starved(uint s, ivec2 q) {' : 'fn starved(s: u32, q: vec2i) -> bool {';
    text = swap(
      text,
      head,
      `${gl ? 'bool supplied(uint s, ivec2 q) {' : 'fn supplied(s: u32, q: vec2i) -> bool {'}
  for (${gl ? 'int' : 'var'} k = 0; k < 9; k++) {
    ${gl ? 'ivec2' : 'let'} n = cellXY(q + ${gl ? 'ivec2' : 'vec2i'}(k % 3 - 1, k / 3 - 1));
    if (n.x >= 0 && abs(${gl ? 'flowMemoryOf(s, n)' : 'textureLoad(flowMemory, n, s, 0)'}.w) >= ${CUT}) { return true; }
  }
  return P.grid.w <= 1u;
}
${head}`,
    );
    text = swap(text, parent, `${parent}\n  if (!supplied(${gl ? 'bits & 3u' : 's'}, q)) { return -1; }`);
  }
  return text;
}

export function one(code: string, r: One | undefined, gl: boolean): string {
  if (!r) return code;
  const isFlow = gl ? code.includes('roleSigns(') || code.includes('roleCode(') : code.includes('fn roleCode(');
  if (isFlow) return flow(code, r, gl);
  return code.includes('flowMemory') ? readers(code, r, gl) : code;
}
