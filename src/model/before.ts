// For the tests only: a scene as it was before it moved to another model (ADR 0138, ADR 0147). Tests of the engine, of Extended
// and of Jones need settings of that kind, and not the scene of today.
import { oldestVersion, presetById, versionOf, type Preset } from './presets';

/** The scene in its oldest version, or as it is when it never moved. */
export function beforeMove(id: string): Preset {
  const p = presetById(id);
  if (!p) throw new Error(`no scene ${id}`);
  return versionOf(p, oldestVersion(p));
}
