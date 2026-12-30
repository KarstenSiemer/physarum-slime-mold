// The format of a job, and the settings of the app that it stands for (NOTES.md).
import {
  attractionSpec,
  defaultSettings,
  defaultStrain,
  globalSpec,
  MAX_STRAINS,
  sanitize,
  snap,
  strainLike,
  strainSpec,
  type GlobalKey,
  type Lattice,
  type Settings,
  type Strain,
  type StrainKey,
} from '../../src/model/params';
import { presetById } from '../../src/model/presets';

export interface Job {
  name: string;
  /** One agent per cell, or cells that agents share. */
  mode: 'one' | 'shared';
  /** 768 x 768 by default. */
  lattice?: Lattice;
  /** Agents per cell, of all strains together. */
  density?: number;
  /** Global settings on top of the base. */
  global?: Partial<Omit<Settings, 'strains'>>;
  /** The base is this scene in place of the default settings, and a strain without a value takes it from its strain A. */
  scene?: string;
  /** The strains. None: those of the scene. */
  strains?: Partial<Strain>[];
  /** Row i: how strain i weighs the trail of each strain. Without it each follows its own (1) and flees the others (-1). */
  weights?: number[][];
  seed?: number;
  /** The late step, or the early, the middle and the late step. 1,500 by default. */
  steps?: number | number[];
  /** Free text: where the job comes from. */
  note?: string;
}

/** The looks that show the detail of each mode (ADR 0113, ADR 0116). A job can set others in `global`. */
const LOOKS: Record<Job['mode'], Partial<Settings>> = {
  one: { style: 'gel', balance: 1, bloom: 0, relief: 1 },
  shared: { style: 'gel', balance: 1, bloom: 0.3, clearGel: 1, fineTraces: 1, relief: 1, stepOrder: 'move-first' },
};

const isKey = <T extends string>(spec: Record<T, unknown>, k: string): k is T => Object.hasOwn(spec, k);

/** The settings that the app would hold for this job. Every value lies on a step of its slider. */
export function settingsOf(job: Job): Settings {
  const preset = job.scene === undefined ? undefined : presetById(job.scene);
  if (job.scene !== undefined && !preset) throw new Error(`no scene ${job.scene}`);
  const base = preset?.settings() ?? { ...defaultSettings(), ...LOOKS[job.mode] };
  const own = job.strains ?? base.strains;
  if (own.length < 1 || own.length > MAX_STRAINS) throw new Error(`${job.name}: ${String(own.length)} strains`);
  for (const st of own)
    for (const k of Object.keys(st))
      if (!isKey(strainSpec, k) && k !== 'color' && k !== 'attraction') throw new Error(`${job.name}: no setting ${k}`);
  const strains = own.map((st, i): Strain => {
    // Strain A of a scene stays as it is. strainLike(…, 0) would let it follow every other strain.
    const like = () => (i === 0 ? base.strains[0]! : strainLike(base.strains[0]!, i));
    const from = job.scene === undefined || !job.strains ? defaultStrain(i) : like();
    const out = { ...from, ...st };
    for (const k of Object.keys(strainSpec) as StrainKey[]) out[k] = snap(out[k], strainSpec[k]);
    const row = job.weights?.[i];
    if (row) out.attraction = out.attraction.map((v, j) => (row[j] === undefined ? v : snap(row[j], attractionSpec)));
    return out;
  });
  const s: Settings = {
    ...base,
    // A scene keeps its model and its rule, unless the job brings strains of its own.
    ...(preset && !job.strains ? {} : { model: 'extended' as const, collisions: job.mode === 'one', slimeLife: 0 }),
    ...(preset ? {} : { density: job.mode === 'one' ? 0.15 : 1.2 }),
    ...(job.scene === undefined || job.lattice ? { lattice: job.lattice ?? [768, 768] } : {}),
    ...(job.density === undefined ? {} : { density: job.density }),
    ...job.global,
    seed: job.seed ?? 1,
    strains,
  };
  for (const k of Object.keys(job.global ?? {}) as GlobalKey[])
    if (isKey(globalSpec, k)) s[k] = snap(s[k], globalSpec[k]);
  return sanitize({ ...s, rules: 1e6 }, new Set(), s.stepOrder);
}

/** The steps with a picture: early, middle, late. */
export function stepsOf(job: Job): number[] {
  const steps = job.steps ?? 1500;
  return typeof steps === 'number' ? [0.2, 0.5, 1].map((k) => Math.max(1, Math.round(steps * k))) : steps;
}

/**
 * A strain whose trail is `factor` times as strong. Deposit and Thick trail move together, so a strain alone looks the
 * same (RESULT.md), and a weight then means the same between strains of one level. Deposit has steps of
 * 0.5, so the factor that acts can differ from the one asked for: Thick trail takes the one that acts.
 */
export function louder(st: Partial<Strain>, factor: number): Partial<Strain> {
  const was = st.deposit ?? defaultStrain(0).deposit;
  if (!(was > 0) || !(factor > 0)) return st;
  const deposit = Math.max(strainSpec.deposit.step, snap(was * factor, strainSpec.deposit));
  const thickTrail = snap(((st.thickTrail ?? defaultStrain(0).thickTrail) * deposit) / was, strainSpec.thickTrail);
  return { ...st, deposit, thickTrail };
}
