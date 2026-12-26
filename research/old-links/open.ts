// Opens a shared link as the page does, and says in short text what reaches the engine. The test
// src/model/old-links.test.ts and the script add.ts both use it, so both mean the same by "what a link gives".
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import type { EnvEdit } from '../../src/engine/environment';
import type { Boundary, Settings, Strain } from '../../src/model/params';
import type { EnvShape } from '../../src/model/presets';
import { decodeLink } from '../../src/model/url';

/** A list of shapes: its lines, or for a long list the number of its shapes and a digest of the lines. */
export type Shapes = string[] | string;

/** What the page knows after it opened a link, and what it hands to the engine. */
export interface Opened {
  settings: Omit<Settings, 'strains'>;
  strains: Strain[];
  scene: string;
  revision: number;
  /** For each strain, its index in the scene, or −1. */
  origins: number[];
  /** The arena in whose frame the shapes of the scene lie. */
  arena?: Boundary;
  shapes: Shapes;
  strokes: string[];
  /** The page says that it cannot read the drawing of the link. */
  lost?: true;
}

/**
 * An entry of old-links.json: a link and what it gives. `settings` and `strains` hold only what differs from `base` and
 * `baseStrain` of the file, as "key=value key=value". What is left out has its plain value: revision 0, the strains
 * of the scene in their order, every shape of the revision, no stroke.
 */
export interface Entry {
  /** The scene, the day, and for a link of an older form the commit whose code made it. */
  name: string;
  link: string;
  scene: string;
  arena?: Boundary;
  settings: string;
  strains: string[];
  revision?: number;
  origins?: number[];
  shapes?: Shapes;
  strokes?: string[];
}

export interface Fixture {
  base: Opened['settings'];
  baseStrain: Strain;
  /** The shapes of each revision of each scene, by "<id> <revision>". */
  shapes: Record<string, Shapes>;
  links: Entry[];
}

/** Lists up to this length stay readable in the file. */
const READABLE = 12;

const line = (...parts: (string | number)[]) =>
  // 6 decimals of the frame are below a hundredth of a cell on the largest grid.
  parts.map((v) => (typeof v === 'number' ? String(Number(v.toFixed(6))) : v)).join(' ');

export function shapesText(list: readonly EnvShape[]): Shapes {
  const lines = list.map((e) => line(e.kind, ...e.at, ...(e.to ? ['to', ...e.to] : []), 'r', e.r));
  if (lines.length <= READABLE) return lines;
  // The first 64 bits of the SHA-256 as a decimal number: the spell checker reads words in hex digits.
  const digest = createHash('sha256').update(lines.join('\n')).digest().readBigUInt64BE();
  return `${lines.length} shapes, digest ${digest.toString()}`;
}

const strokeText = (e: EnvEdit) =>
  line(e.kind, ...e.from, 'to', ...e.to, 'r', e.radius, 'on', ...(e.grid ?? []), e.boundary);

/**
 * Opens a link with the functions of the page (App.svelte): decodeLink(), openLink(), and startScene() with an engine
 * that only writes down what it gets. `state`: a fresh src/ui/state.svelte.ts, as after a page load.
 */
export async function open(state: typeof import('../../src/ui/state.svelte'), hash: string): Promise<Opened> {
  const link = await decodeLink(hash);
  if (!link) throw new Error('The app does not open this link at all.');
  state.openLink(link);
  const got: Opened[] = [];
  void state.startScene({
    load: ({ strains, ...settings }, shapes, arena, strokes) => {
      const { scene, sceneRevision: revision, strainOrigin } = state.app;
      const origins = [...strainOrigin];
      const more = { ...(arena && { arena }), ...(link.drawingLost && { lost: true as const }) };
      const texts = { shapes: shapesText(shapes ?? []), strokes: (strokes ?? []).map(strokeText) };
      got.push({ settings, strains, scene, revision, origins, ...more, ...texts });
      return Promise.resolve();
    },
  });
  const [opened] = got;
  if (!opened) throw new Error('The app opened the link and loaded nothing.');
  return structuredClone(opened);
}

/** The settings that a link holds as they stand in it, without the values that the app fills in. */
export function heldBy(hash: string): Record<string, unknown> {
  const s = /^s=([\w-]*)/.exec(hash)?.[1] ?? '';
  return JSON.parse(inflateRawSync(Buffer.from(s, 'base64url')).toString()) as Record<string, unknown>;
}

/** What differs from a full table, as "key=value key=value". */
export const differences = <T extends object>(now: T, base: T) =>
  Object.entries(now)
    .filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[k as keyof T]))
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' ');

/** The full table from differences(). */
function table<T extends object>(base: T, text: string): T {
  const value = (v: string): unknown => (/^[a-z#]/.test(v) && !/^(true|false|null)$/.test(v) ? v : JSON.parse(v));
  const pairs = text.split(' ').filter(Boolean);
  const changed = Object.fromEntries(
    pairs.map((p) => [p.split('=')[0], value(p.slice(p.indexOf('=') + 1))]),
  ) as Partial<T>;
  return { ...base, ...changed };
}

/** An entry of the file in full: what the link must give. */
export function expected(file: Fixture, e: Entry): Opened {
  const { revision = 0, strokes = [] } = e;
  const shapes = e.shapes ?? (e.scene ? file.shapes[`${e.scene} ${revision}`] : []);
  if (!shapes) throw new Error(`old-links.json has no shapes of revision ${revision} of "${e.scene}".`);
  return {
    settings: table(file.base, e.settings),
    strains: e.strains.map((st) => table(file.baseStrain, st)),
    scene: e.scene,
    revision,
    origins: e.origins ?? (e.scene ? e.strains.map((_, i) => i) : []),
    ...(e.arena && { arena: e.arena }),
    shapes,
    strokes,
  };
}
