/**
 * The two kinds of the view Nebula (ADR 0127). The words stand in the address. The start of the app loads this file, so
 * it brings no code of the view.
 */
export type KindId = 'growing' | 'stars';

export interface Asked {
  kind?: KindId;
  seed?: number;
}

/**
 * What an address asks for; undefined when it is not the one of the view. `#nebula` leaves the kind and the seed open,
 * `#nebula=growing,42` names both. `#nebula=42` is from before the second kind: it goes on to open the star web of 42.
 */
export function parseNebula(hash: string): Asked | undefined {
  const found = /^#nebula(?:=(?:(growing|stars)(?:,(\d+))?|(\d+)))?$/.exec(hash);
  if (!found) return undefined;
  const [, kind, seed, old] = found;
  const number = Number(seed ?? old ?? 0);
  return {
    ...(kind ? { kind: kind as KindId } : old ? { kind: 'stars' } : {}),
    // 0 is no seed, and the shaders take whole numbers of 32 bits.
    ...(number > 0 && number < 1e9 ? { seed: number } : {}),
  };
}

export const nebulaHash = (kind: KindId, seed: number) => `#nebula=${kind},${seed}`;
