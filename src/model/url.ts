import { kindsOf, packDrawing, sceneOnly, unpackDrawing, type Drawing } from './link';
import {
  defaultSettings,
  LINK_RULES,
  LOOK_KEYS,
  MEAN_WINDOW,
  RULE_SETS,
  sanitize,
  type Drawn,
  type Settings,
  type StepOrder,
  type Strain,
} from './params';
import { oldestVersion, presetById, stepOrderOf } from './presets';

// Shared links carry the full settings as deflated JSON in the URL hash, and the scene with its food, light and walls
// as deflated bytes (link.ts): #s=<base64url>&e=<base64url> (docs/adr/0021). A link of a scene with earlier versions also
// names its version: &v=<jones, extended or joined> (docs/adr/0138).
const MAX_HASH = 8192;
const MAX_JSON = 64 * 1024; // stops decompression bombs, for each part

const toB64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

const fromB64url = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('settings too large');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

const deflate = (data: Uint8Array<ArrayBuffer> | string, limit: number) =>
  readAll(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw')), limit);

/** Inflates a base64url part of the hash: throws for anything malformed or larger than MAX_JSON. */
async function inflate(encoded: string): Promise<Uint8Array> {
  if (encoded.length > MAX_HASH || !/^[\w-]*$/.test(encoded)) throw new Error('not base64url');
  return readAll(
    new Blob([fromB64url(encoded)]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
    MAX_JSON,
  );
}

/** The settings that a link holds: sanitize() gives every setting that is left out the value of links without it. */
type Held = Partial<Omit<Settings, 'strains'>> & { strains: Partial<Strain>[] };

/**
 * A strain as a link holds it. The rules of thick trail and of crowds (SHARED_CELL_KEYS in params.ts, ADR 0109) are in it only
 * when they are not 0, and Thick trail and Look ahead only while Extra sensor distance or Extra step is not 0, as they
 * act on nothing else. So a link of a strain without these rules is the link of before them, and a link without them
 * runs without them. The strain itself does not change.
 */
function linkStrain(st: Strain): Partial<Strain> {
  const held: Partial<Strain> = { ...st };
  if (!st.sensorAdd) delete held.sensorAdd;
  if (!st.stepAdd) delete held.stepAdd;
  if (!st.stepNoise) delete held.stepNoise;
  if (!st.crowdLimit) delete held.crowdLimit;
  if (!st.sensorAdd && !st.stepAdd) {
    delete held.thickTrail;
    delete held.lookAhead;
  }
  return held;
}

/**
 * The settings as a link holds them. The mean window is in it only when it is not 3 × 3 (ADR 0046), and the electrode
 * strength only when it is not 1 (ADR 0047), and Light stops growth only when it is not 0 (ADR 0050), and Slime life
 * time only when it is not 0 (ADR 0055): a link made before these settings holds none of them, and sanitize() reads a
 * link without them as 3 × 3, 1, 0 and 0, so the link runs as it was made. The defaults of Light stops growth and of
 * Slime life time are 1 and 144, so a link of the extended model made now holds them; a link of the Jones model holds
 * none: the model has neither rule. The rules of stage 4 are in it only when they are on (ADR 0068), and so are their
 * drift (ADR 0070), the flux of their front (ADR 0086), their weight on slime and their reach to fresh ground (ADR
 * 0088), so a link without them is the link of before them. The neighbours and the base conductance of the flow are
 * in it only while the flow is on (ADR 0086): a link without them runs with 4 neighbours and 0.02, as it was made.
 * Light shuts the way is in it only when it is on, and the full level of a tube and the supply reach only while the
 * flow is on and they are not at their defaults (ADR 0132), so a link without them is the link of before them. So with
 * Growth on the trail, only with the flow and above 0 (ADR 0133), and with Slime repels, only above 0 (ADR 0134).
 * linkStrain() says what a link holds of each strain. The settings of the looks are in it only when they are not at
 * their defaults (ADR 0113): a link without them draws the picture of before them.
 */
function linkSettings(s: Settings): Held {
  const held: Held = { ...s, strains: s.strains.map(linkStrain) };
  const start = defaultSettings();
  if (s.meanWindow === MEAN_WINDOW) delete held.meanWindow;
  if (!s.flow) {
    delete held.flowEdges;
    delete held.flowBase;
  }
  if (!s.lightShuts) delete held.lightShuts;
  if (!s.flow || s.flowFull === start.flowFull) delete held.flowFull;
  if (!s.flow || s.supplyReach === start.supplyReach) delete held.supplyReach;
  // The joined rules need the flow (ADR 0133), and slime that repels needs slime (ADR 0134).
  if (!s.flow || !s.trailGrowth) delete held.trailGrowth;
  if (!s.slimeRepels) delete held.slimeRepels;
  if (!s.territory) {
    delete held.territory;
    delete held.drift;
    delete held.frontFlux;
    delete held.slimeWeight;
    delete held.freshReach;
  }
  if (s.electrodeStrength === start.electrodeStrength) delete held.electrodeStrength;
  if (s.lightGrowth === 0 || s.model === 'jones') delete held.lightGrowth;
  if (s.slimeLife === 0 || s.model === 'jones') delete held.slimeLife;
  // The settings of the looks (LOOK_KEYS) only when they are not at the values that draw the picture of before them.
  for (const k of LOOK_KEYS) if (s[k] === start[k]) Reflect.deleteProperty(held, k);
  return held;
}

/**
 * The `s` part of a link: the settings as linkSettings() gives them, and the mark `rules` (LINK_RULES in params.ts)
 * that tells sanitize() which rules the link was made with. `rules`: the mark; a test passes 0 for a link made before
 * the mark (ADR 0044).
 */
export async function encodeSettings(s: Settings, rules = LINK_RULES): Promise<string> {
  const held = linkSettings(s);
  return toB64url(await deflate(JSON.stringify(rules > 0 ? { ...held, rules } : held), MAX_JSON));
}

/** Untrusted input: the settings as a link holds them, or undefined for anything malformed. */
async function decodeHeld(encoded: string): Promise<unknown> {
  try {
    return JSON.parse(new TextDecoder().decode(await inflate(encoded)));
  } catch {
    return undefined;
  }
}

/**
 * Untrusted input: returns sanitized settings, or undefined for anything malformed. `drawn`: what the link's drawing
 * holds, for a link made before the model switch; `order`: the step order of a link that names none (sanitize()).
 */
export async function decodeSettings(encoded: string, drawn?: Drawn, order?: StepOrder): Promise<Settings | undefined> {
  const held = await decodeHeld(encoded);
  return held === undefined ? undefined : sanitize(held, drawn, order);
}

/** What a shared link holds: the settings, and the scene with its food, light and walls when it names them. */
export interface Link {
  settings: Settings;
  drawing?: Drawing;
  /** The link has a drawing (`e`) that this app cannot read: the settings load alone, and the app says so. */
  drawingLost?: true;
}

/**
 * The drawing as the `e` part of the hash in at most `room` characters: '' when there is nothing to hold (no scene,
 * no stroke), undefined when it does not fit (or the receiver could not inflate it).
 */
async function drawingPart(d: Drawing, room: number): Promise<string | undefined> {
  if (!d.scene && d.strokes.length === 0) return '';
  const bytes = packDrawing(d);
  if (!bytes || bytes.length > MAX_JSON) return undefined;
  try {
    const packed = await deflate(bytes, Math.floor((room * 3) / 4));
    return toB64url(packed);
  } catch {
    return undefined; // longer than the room
  }
}

/**
 * The page address hash of a link: `s=<settings>`, `&e=<drawing>` for a scene or strokes, and `&v=<version>` for a scene
 * with earlier versions or on a model that is not its own (ADR 0138, ADR 0144). When the drawing does
 * not fit in MAX_HASH characters or the caps of link.ts, the link holds the settings and the scene as it loads, with
 * no part of the drawing, and `dropped` is true. `rules`: the mark of the link (encodeSettings()).
 */
export async function encodeLink(
  settings: Settings,
  drawing?: Drawing,
  rules = LINK_RULES,
): Promise<{ hash: string; dropped: boolean }> {
  const s = `s=${await encodeSettings(settings, rules)}`;
  const v = drawing?.rules ? `&v=${drawing.rules}` : '';
  const room = MAX_HASH - s.length - '&e='.length - v.length;
  const join = (e: string | undefined) => (e ? `${s}&e=${e}${v}` : s);
  const whole = drawing && (await drawingPart(drawing, room));
  if (!drawing || whole !== undefined) return { hash: join(whole), dropped: false };
  const scene = sceneOnly(drawing);
  return { hash: join(scene && (await drawingPart(scene, room))), dropped: true };
}

/**
 * Untrusted input: the hash of a shared link without its '#'. Undefined unless it holds valid settings (`s`). A
 * drawing (`e`) that is malformed, names an unknown scene or exceeds the caps is left out: the settings load alone, as
 * from a link that holds only settings, and `drawingLost` is true. The drawing is read first: what it holds decides
 * the model of a link made before the model switch (ADR 0022), and its scene the step order of a link made before the
 * step orders (ADR 0027). A link from before the step orders is older than every move of a scene to another model, so it
 * belongs to the oldest version of its scene (ADR 0138).
 */
export async function decodeLink(hash: string): Promise<Link | undefined> {
  if (hash.length > MAX_HASH) return undefined;
  const parts = new Map<string, string>();
  for (const part of hash.split('&')) {
    const [key = '', value = ''] = part.split('=', 2);
    if (!parts.has(key)) parts.set(key, value);
  }
  const [s, e] = [parts.get('s'), parts.get('e')];
  if (s === undefined) return undefined;
  const drawing = e === undefined ? undefined : await decodeDrawing(e);
  const held = await decodeHeld(s);
  if (held === undefined) return undefined;
  const settings = sanitize(held, drawing && kindsOf(drawing), stepOrderOf(drawing?.scene));
  if (e === undefined) return { settings };
  if (!drawing) return { settings, drawingLost: true };
  // Each strain's origin, checked against the settings: one per strain, else none known.
  if (drawing.scene && drawing.origins.length !== settings.strains.length)
    drawing.origins = Array.from({ length: settings.strains.length }, () => -1);
  const scene = presetById(drawing.scene);
  if (scene) {
    const { stepOrder }: { stepOrder?: unknown } = held ?? {};
    const before = stepOrder === undefined ? oldestVersion(scene) : undefined;
    const rules = RULE_SETS.find((r) => r === parts.get('v')) ?? before;
    if (rules) drawing.rules = rules;
  }
  return { settings, drawing };
}

/** The `e` part, or undefined for anything malformed. */
async function decodeDrawing(encoded: string): Promise<Drawing | undefined> {
  try {
    return unpackDrawing(await inflate(encoded));
  } catch {
    return undefined;
  }
}
