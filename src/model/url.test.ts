import { describe, expect, it } from 'vitest';
import type { EnvEdit } from '../engine/environment';
import { beforeMove } from './before';
import { packDrawing, unpackDrawing, type Drawing } from './link';
import {
  constrain,
  defaultSettings,
  defaultStrain,
  LINK_RULES,
  LOOK_KEYS,
  sanitize,
  SHARED_CELL_KEYS,
  type Settings,
  type Strain,
} from './params';
import { presetById, PRESETS, shapeRevision } from './presets';
import { decodeLink, decodeSettings, encodeLink, encodeSettings } from './url';

/** Bytes or text as a part of the hash: deflate-raw and base64url, as url.ts makes it, but without its limits. */
async function hashPart(data: Uint8Array<ArrayBuffer> | string): Promise<string> {
  const deflated = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(deflated).arrayBuffer());
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** The JSON of a link: what its `s` part holds. */
async function heldBy(s: Settings) {
  const bytes = Uint8Array.from(atob((await encodeSettings(s)).replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );
  const inflated = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(inflated).text()) as { strains: Record<string, unknown>[] };
}

/** Settings without those of ADR 0132 to ADR 0134, which a link holds only when they are not at their defaults. */
const withoutDoors = <T extends Partial<Settings>>(s: T) => {
  const { lightShuts: _s, flowFull: _f, supplyReach: _r, trailGrowth: _t, slimeRepels: _e, ...rest } = s;
  return rest;
};
/** Settings without the looks of ADR 0113 while they are at their defaults, as a link of before them holds them. */
const withoutLooks = (s: object) =>
  Object.fromEntries(
    Object.entries(s).filter(
      ([k, v]) =>
        !(
          (LOOK_KEYS as readonly string[]).includes(k) &&
          v === (defaultSettings() as unknown as Record<string, unknown>)[k]
        ),
    ),
  );

/** A strain without the settings of shared cells, as a link of before them holds it. */
const withoutShared = (st: Strain) =>
  Object.fromEntries(Object.entries(st).filter(([k]) => !(SHARED_CELL_KEYS as readonly string[]).includes(k)));

describe('URL settings', () => {
  it('round-trips settings', async () => {
    const s = defaultSettings();
    s.strains = [defaultStrain(0), { ...defaultStrain(1), sensorOffset: 33, color: '#123456' }];
    s.boundary = 'dish';
    Object.assign(s, { model: 'extended', coveredFood: true, coveredFoodFactor: 0.01, trailSaturation: 40 });
    s.showScent = true; // a setting of the look, as the style: the link shows what the sender sees
    s.showTubes = false; // so is the picture of the tubes (ADR 0034)
    s.showSlime = false; // and the film of the slime (ADR 0055)
    s.gelColor = 'strong'; // and the colour of the gel (ADR 0009)
    const encoded = await encodeSettings(s);
    expect(encoded).toMatch(/^[\w-]+$/);
    expect(await decodeSettings(encoded)).toEqual(s);
  });

  // ADR 0046: a link holds the mean window only when it is not 3 × 3, so a link without the larger window has the
  // bytes of a link made before the setting.
  it('holds the mean window only when it is not 3 × 3, and round-trips it', async () => {
    const network = presetById('network')?.settings() ?? defaultSettings();
    for (const s of [defaultSettings(), network]) {
      // The rules of stage 4 are in a link only while they are on (ADR 0068), and so are their drift (ADR 0070), the
      // flux of their front (ADR 0086), their weight on slime and their reach to fresh ground (ADR 0088); the
      // neighbours and the base conductance of the flow only while it is on (ADR 0086).
      const { meanWindow: _, electrodeStrength: _e, territory: _t, drift: _d, ...rest } = s;
      const { frontFlux: _k, flowEdges: _n, flowBase: _b, slimeWeight: _w, freshReach: _r, ...held } = rest;
      // Light stops growth is in a link of the extended model, and in none of the Jones model (ADR 0050). So is Slime
      // life time (ADR 0055).
      const { lightGrowth: _l, slimeLife: _s, ...none } = held;
      // The rules of thick trail and of crowds are in a link only while they are on.
      const strains = s.strains.map(withoutShared);
      const before = { ...withoutLooks(withoutDoors(s.model === 'jones' ? none : held)), strains };
      // A link made now also holds the mark `rules` of ADR 0044.
      expect(await encodeSettings(s)).toBe(await hashPart(JSON.stringify({ ...before, rules: LINK_RULES })));
      expect(await decodeSettings(await encodeSettings(s))).toEqual(s);
    }
    const wide = { ...network, meanWindow: 15 };
    expect(await encodeSettings(wide)).not.toBe(await encodeSettings(network));
    expect(await decodeSettings(await encodeSettings(wide))).toEqual(wide);
    // The extended model has no window but 3 × 3: its link holds none.
    const extended = { ...defaultSettings(), meanWindow: 7 };
    expect((await decodeSettings(await encodeSettings(extended)))?.meanWindow).toBe(3);
  });

  // ADR 0047: a link holds the electrode strength only when it is not 1 (the test above: without it the link has the
  // bytes of a link made before the setting), and a link without it opens with 1, the ±255 of Tsuda et al. 2011.
  it('holds the electrode strength only when it is not 1, and round-trips it in both models', async () => {
    const network = presetById('network')?.settings() ?? defaultSettings();
    for (const s of [defaultSettings(), network]) {
      const weak = { ...s, electrodeStrength: 0.25 };
      expect(await encodeSettings(weak)).not.toBe(await encodeSettings(s));
      expect(await decodeSettings(await encodeSettings(weak))).toEqual(weak);
      expect((await decodeSettings(await encodeSettings(s)))?.electrodeStrength).toBe(1);
    }
    expect(sanitize({ electrodeStrength: 7 }).electrodeStrength).toBe(1);
    expect(sanitize({ electrodeStrength: -1 }).electrodeStrength).toBe(0);
  });

  // ADR 0050: a link of the extended model holds Light stops growth when it is not 0, so a link made now holds the
  // default 1. A link without it, as every link made before the rule, opens with 0 and runs as it was made. The Jones
  // model does not have the rule: its link holds none, and it opens with the default.
  it('holds Light stops growth in a link of the extended model, and opens a link without it with 0', async () => {
    const s = defaultSettings();
    expect(s.lightGrowth).toBe(1);
    for (const lightGrowth of [1, 0.75, 0]) {
      const shade = { ...s, lightGrowth };
      expect(await decodeSettings(await encodeSettings(shade))).toEqual(shade);
    }
    const { lightGrowth: _, ...old } = s;
    expect(sanitize(old).lightGrowth).toBe(0);
    // A link with 0, and with a Slime life time of 0 (ADR 0055), has the bytes of a link made before the rule.
    const { meanWindow: _m, electrodeStrength: _e, slimeLife: _s, territory: _t, drift: _d, ...rest } = old;
    const { frontFlux: _k, flowEdges: _n, flowBase: _b, slimeWeight: _w, freshReach: _r, ...made } = rest;
    expect(await encodeSettings({ ...s, lightGrowth: 0, slimeLife: 0 })).toBe(
      await hashPart(
        JSON.stringify({
          ...withoutLooks(withoutDoors(made)),
          strains: s.strains.map(withoutShared),
          rules: LINK_RULES,
        }),
      ),
    );
    expect(sanitize({ lightGrowth: 7 }).lightGrowth).toBe(1);
    expect(sanitize({ lightGrowth: -1 }).lightGrowth).toBe(0);
    const network = presetById('network')?.settings() ?? s;
    expect(network.model).toBe('jones');
    expect(sanitize({ ...network, lightGrowth: 0.75 }).lightGrowth).toBe(1);
    expect(await encodeSettings({ ...network, lightGrowth: 0.75 })).toBe(await encodeSettings(network));
  });

  // ADR 0055, decision 10: a link of the extended model holds Slime life time when it is not 0, so a link made now
  // holds the default of 144 hours. A link without it, as every link made before the slime field, opens with 0: it has
  // no slime, and its starved ground keeps the time of ADR 0054, so it runs as it was made. The Jones model has no
  // slime: its link holds none, and it opens with the default.
  it('holds Slime life time in a link of the extended model, and opens a link without it with 0', async () => {
    const s = defaultSettings();
    expect(s.slimeLife).toBe(144);
    for (const slimeLife of [144, 18, 240, 1, 0]) {
      const slimy = { ...s, slimeLife };
      expect(await decodeSettings(await encodeSettings(slimy))).toEqual(slimy);
    }
    expect(await encodeSettings({ ...s, slimeLife: 18 })).not.toBe(await encodeSettings(s));
    const { slimeLife: _, ...old } = s;
    expect(sanitize(old).slimeLife).toBe(0);
    // A link with 0 has the bytes of a link made before the slime field.
    const { meanWindow: _m, electrodeStrength: _e, territory: _t, drift: _d, ...rest } = old;
    const { frontFlux: _k, flowEdges: _n, flowBase: _b, slimeWeight: _w, freshReach: _r, ...made } = rest;
    expect(await encodeSettings({ ...s, slimeLife: 0 })).toBe(
      await hashPart(
        JSON.stringify({
          ...withoutLooks(withoutDoors(made)),
          strains: s.strains.map(withoutShared),
          rules: LINK_RULES,
        }),
      ),
    );
    // Whole hours from 0 to 240, and 0 for anything that is no number.
    expect(sanitize({ slimeLife: 700 }).slimeLife).toBe(240);
    expect(sanitize({ slimeLife: -1 }).slimeLife).toBe(0);
    expect(sanitize({ slimeLife: 17.6 }).slimeLife).toBe(18);
    expect(sanitize({ slimeLife: 1e-300 }).slimeLife).toBe(0);
    for (const junk of ['144', null, true, [144], {}, Number.NaN, Infinity])
      expect(sanitize({ slimeLife: junk }).slimeLife, JSON.stringify(junk)).toBe(0);
    const network = presetById('network')?.settings() ?? s;
    expect(network.model).toBe('jones');
    expect(sanitize({ ...network, slimeLife: 18 }).slimeLife).toBe(144);
    expect(await encodeSettings({ ...network, slimeLife: 18 })).toBe(await encodeSettings(network));
    const { slimeLife: __, ...jonesLink } = network;
    expect(await decodeSettings(await encodeSettings(network))).toEqual(network);
    expect(sanitize(jonesLink)).toEqual(network);
  });

  // ADR 0025: growth, its values and the capacity travel with the link.
  it('round-trips growth, shrinkage and the capacity', async () => {
    const s = { ...defaultSettings(), collisions: true, density: 0.05, model: 'jones' as const, growth: true };
    Object.assign(s, { capacity: 0.8, growthEvery: 5, growthMax: 15, shrinkEvery: 10, shrinkWindow: 9, shrinkMax: 80 });
    const decoded = await decodeSettings(await encodeSettings(s));
    expect(decoded).toEqual(constrain(s));
    expect(decoded?.growth).toBe(true);
    expect(decoded?.capacity).toBe(0.8);
  });

  // ADR 0026: a link holds the lattice, and a link made before lattices opens on the grid shaped like the screen of
  // its resolution, as it was made.
  it('round-trips the lattice, and opens a link without one on a grid shaped like the screen', async () => {
    const shrinking = beforeMove('shrinking').settings();
    expect(shrinking.lattice).toEqual([300, 300]);
    expect(await decodeSettings(await encodeSettings(shrinking))).toEqual(shrinking);
    const old: Record<string, unknown> = { ...shrinking };
    delete old.lattice;
    const opened = await decodeSettings(await hashPart(JSON.stringify(old)));
    expect(opened).toEqual({ ...shrinking, lattice: null });
  });

  // ADR 0022: a link made before the model switch holds no model, covered food or trail saturation. It opens with the
  // Jones model if its values fit Jones' rules, and with the extended model else: then it runs as it was made.
  it('opens links made before the model switch with the Jones model only if they fit it', async () => {
    const strip = (s: Settings) => {
      const { model, coveredFood, coveredFoodFactor, trailSaturation, ...old } = s;
      expect([coveredFood, coveredFoodFactor, trailSaturation]).toEqual([false, 0.001, 0]);
      return { model, old };
    };
    const ext = strip({ ...defaultSettings(), scentDecay: 0.01 });
    expect(ext.model).toBe('extended');
    expect(await decodeSettings(await hashPart(JSON.stringify(ext.old)))).toEqual({
      ...defaultSettings(),
      scentDecay: 0.01,
    });
    const network = presetById('network')?.settings();
    if (!network) throw new Error('no preset network');
    const jones = strip(network);
    expect(jones.model).toBe('jones');
    expect(await decodeSettings(await hashPart(JSON.stringify(jones.old)))).toEqual(network);
  });

  // The reviewer's case: Extended, K 30, then back to Jones. A Jones link holds no K.
  it('drops trail saturation from a Jones link', async () => {
    const network = presetById('network')?.settings();
    if (!network) throw new Error('no preset network');
    const s = await decodeSettings(await hashPart(JSON.stringify({ ...network, trailSaturation: 30 })));
    expect(s).toEqual(network);
  });

  it('rejects malformed, oversized and non-base64url input', async () => {
    expect(await decodeSettings('not base64!')).toBeUndefined();
    expect(await decodeSettings('AAAA')).toBeUndefined();
    expect(await decodeSettings('a'.repeat(10_000))).toBeUndefined();
  });

  it('stops a decompression bomb at 64 KiB, also one that would decode', async () => {
    // JSON.parse takes the whitespace after the settings: only the limit on the inflated size refuses the second.
    const json = JSON.stringify(defaultSettings());
    expect(await decodeSettings(await hashPart(json + ' '.repeat(60_000)))).toEqual(defaultSettings());
    const bomb = await hashPart(json + ' '.repeat(5_000_000));
    expect(bomb.length).toBeLessThan(8192);
    expect(await decodeSettings(bomb)).toBeUndefined();
  });

  it('sanitizes hostile values', async () => {
    const hostile = { ...defaultSettings(), density: 1e9, strains: [{ color: 'javascript:alert(1)' }] };
    const encoded = await encodeSettings(hostile as never);
    const s = await decodeSettings(encoded);
    expect(s?.density).toBe(8);
    expect(s?.strains[0]?.color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

/** A seeded random source, so a failure repeats (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const maze = presetById('maze');
const mazeShapes = maze?.env?.map(() => true) ?? [];
const dab = (x: number, y: number, kind: EnvEdit['kind'] = 'food'): EnvEdit => ({
  kind,
  from: [x, y],
  to: [x, y],
  radius: 3,
  grid: [512, 320],
  boundary: 'box',
});

describe('URL links with food, light and walls', () => {
  it('round-trip the settings, the scene, its shapes and the strokes', async () => {
    const s = maze?.settings() ?? defaultSettings();
    const drag: EnvEdit = { ...dab(10, 10, 'wall'), to: [40.5, 12.25] };
    const drawings: Drawing[] = [
      { scene: 'maze', revision: 0, origins: [0], shapes: mazeShapes, strokes: [] },
      {
        scene: 'maze',
        revision: 0,
        origins: [-1],
        shapes: mazeShapes.map((_, i) => i > 0),
        strokes: [dab(100, 50), drag],
      },
      { scene: '', revision: 0, origins: [], shapes: [], strokes: [dab(1, 2, 'erase')] },
    ];
    for (const d of drawings) {
      const { hash, dropped } = await encodeLink(s, d);
      expect(dropped).toBe(false);
      expect(hash).toMatch(/^s=[\w-]+&e=[\w-]+$/);
      expect(await decodeLink(hash)).toEqual({ settings: s, drawing: d });
    }
    // Without a scene and strokes, the link holds the settings alone, as links did before.
    const plain = await encodeLink(s, { scene: '', revision: 0, origins: [], shapes: [], strokes: [] });
    expect(plain).toEqual({ hash: `s=${await encodeSettings(s)}`, dropped: false });
    expect(await decodeLink(plain.hash)).toEqual({ settings: s });
  });

  // ADR 0027 (owner, 2026-11-12): a link from before the step orders gets the order of its scene's paper, and one
  // without a scene, or with a scene this app does not know, senses first as the code before did. A link that names
  // its order keeps it.
  it("give a link without a step order its scene's order, and sense first without a scene", async () => {
    // A link of `scene` with its newest shapes, from before the step orders: its settings hold no step order.
    const old = async (scene: string, settings: Settings) => {
      const { stepOrder: _, ...raw } = settings;
      const p = presetById(scene);
      const drawing = p && { scene, revision: shapeRevision(p), origins: [0], shapes: (p.env ?? []).map(() => true) };
      const bytes = packDrawing({ scene: '', revision: 0, origins: [], shapes: [], ...drawing, strokes: [] });
      const e = scene && bytes ? `&e=${await hashPart(bytes)}` : '';
      const link = await decodeLink(`s=${await hashPart(JSON.stringify(raw))}${e}`);
      return [link?.drawing?.scene ?? '', link?.settings.stepOrder];
    };
    // A link without a step order is older than every move, so it holds the settings of before (ADR 0147).
    const scene = (id: string) => beforeMove(id).settings();
    for (const id of ['network', 'shortest-path', 'steiner', 'wound', 'closed-rim', 'siege'])
      expect(await old(id, scene(id)), id).toEqual([id, 'move-first']);
    for (const id of ['three-strains', 'maze', 'foraging-maze', 'dunes'])
      expect(await old(id, scene(id)), id).toEqual([id, 'sense-first']);
    // Without a scene, or with one this app does not know (the drawing is lost), sense first.
    expect(await old('', scene('network'))).toEqual(['', 'sense-first']);
    expect(await old('', defaultSettings())).toEqual(['', 'sense-first']);
    // A link that names its order keeps it, whatever its scene.
    for (const stepOrder of ['move-first', 'sense-first'] as const) {
      const d = { scene: 'network', revision: 0, origins: [0], shapes: [], strokes: [] };
      const { hash } = await encodeLink({ ...scene('maze'), stepOrder }, d);
      expect((await decodeLink(hash))?.settings.stepOrder).toBe(stepOrder);
    }
  });

  it('still open links with settings only', async () => {
    const s = { ...defaultSettings(), boundary: 'dish' as const };
    expect(await decodeLink(`s=${await encodeSettings(s)}`)).toEqual({ settings: s });
  });

  it('keep the settings and the scene without a part of a drawing that is too large', async () => {
    const r = random(5);
    // Dabs at random places on a large grid do not compress: about 4,000 do not fit in 8,192 characters.
    const strokes = Array.from({ length: 4000 }, () => ({
      ...dab(Math.floor(r() * 4096 * 16) / 16, Math.floor(r() * 2304 * 16) / 16),
      grid: [4096, 2304] as [number, number],
    }));
    const s = maze?.settings() ?? defaultSettings();
    const { hash, dropped } = await encodeLink(s, {
      scene: 'maze',
      revision: 0,
      origins: [0],
      shapes: mazeShapes,
      strokes,
    });
    expect(dropped).toBe(true);
    expect(hash.length).toBeLessThanOrEqual(8192);
    expect(await decodeLink(hash)).toEqual({
      settings: s,
      drawing: { scene: 'maze', revision: 0, origins: [0], shapes: mazeShapes, strokes: [] },
    });
    // Without a scene, the settings alone.
    const none = await encodeLink(s, { scene: '', revision: 0, origins: [], shapes: [], strokes });
    expect(none).toEqual({ hash: `s=${await encodeSettings(s)}`, dropped: true });
    // 4,096 strokes of 16 bytes each, which compress well: the receiver would refuse more than 64 KiB inflated.
    const far = Array.from({ length: 4096 }, (_, i): EnvEdit => {
      const at = i % 2 ? 1e6 : -1e6;
      return {
        ...dab(at, at),
        to: [at + 1, at],
        radius: i % 2 ? 0.8125 : 0.75,
        grid: i % 2 ? [4095, 4095] : [4096, 4096],
      };
    });
    expect((await encodeLink(s, { scene: '', revision: 0, origins: [], shapes: [], strokes: far })).dropped).toBe(true);
    // A list that cannot go in a link at all (a value off the steps) is dropped the same way, without an error.
    const off = await encodeLink(s, {
      scene: 'maze',
      revision: 0,
      origins: [0],
      shapes: mazeShapes,
      strokes: [dab(NaN, 1)],
    });
    expect(off.dropped).toBe(true);
  });

  it('fill the hash up to its 8,192 characters, and the longest link opens exactly', async () => {
    const s = maze?.settings() ?? defaultSettings();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = random(seed);
      // Dabs and short drags at random places on a grid shaped like the screen: a few characters each, far below the caps.
      const strokes = Array.from({ length: 4096 }, (): EnvEdit => {
        const at: [number, number] = [Math.floor(r() * 512 * 16) / 16, Math.floor(r() * 288 * 16) / 16];
        const to: [number, number] = r() < 0.5 ? [at[0] + 3, at[1] + 1.5] : at;
        return { ...dab(...at), to, radius: 3 + (seed % 3), grid: [512, 288] };
      });
      const drawing = (n: number) => ({
        scene: 'maze',
        revision: 0,
        origins: [0],
        shapes: mazeShapes,
        strokes: strokes.slice(0, n),
      });
      let [fits, over] = [0, strokes.length];
      expect((await encodeLink(s, drawing(over))).dropped).toBe(true);
      while (over - fits > 1) {
        const mid = (fits + over) >> 1;
        if ((await encodeLink(s, drawing(mid))).dropped) over = mid;
        else fits = mid;
      }
      const { hash } = await encodeLink(s, drawing(fits));
      expect(hash.length, `seed ${seed}`).toBeLessThanOrEqual(8192);
      expect(hash.length, `seed ${seed}`).toBeGreaterThan(8192 - 64);
      expect(await decodeLink(hash)).toEqual({ settings: s, drawing: drawing(fits) });
    }
  });

  it('refuse a drawing that inflates to more than 64 KiB, even a valid one', async () => {
    // 4,096 strokes of 16 bytes each, far apart, on two grids: within the caps, and 4 bytes above 64 KiB.
    const strokes = Array.from({ length: 4096 }, (_, i): EnvEdit => {
      const at = i % 2 ? 1e6 : -1e6;
      return {
        ...dab(at, at),
        to: [at + 1, at],
        radius: i % 2 ? 0.8125 : 0.75,
        grid: i % 2 ? [4095, 4095] : [4096, 4096],
      };
    });
    const bytes = packDrawing({ scene: '', revision: 0, origins: [], shapes: [], strokes }) ?? new Uint8Array();
    expect(bytes.length).toBeGreaterThan(64 * 1024);
    expect(unpackDrawing(bytes)?.strokes).toHaveLength(4096);
    const s = defaultSettings();
    const hash = `s=${await encodeSettings(s)}&e=${await hashPart(bytes)}`;
    expect(hash.length).toBeLessThan(8192);
    expect(await decodeLink(hash)).toEqual({ settings: s, drawingLost: true });
    // A bomb in the drawing part: the settings alone.
    const bomb = `s=${await encodeSettings(s)}&e=${await hashPart(new Uint8Array(4 * 1024 * 1024))}`;
    expect(bomb.length).toBeLessThan(8192);
    expect(await decodeLink(bomb)).toEqual({ settings: s, drawingLost: true });
  });

  it('give each strain no scene role when the origins do not match the strains', async () => {
    const s = { ...defaultSettings(), strains: [defaultStrain(0), defaultStrain(1)] };
    const { hash } = await encodeLink(s, { scene: 'maze', revision: 0, origins: [0], shapes: mazeShapes, strokes: [] });
    expect((await decodeLink(hash))?.drawing?.origins).toEqual([-1, -1]);
  });

  it('decode hostile hashes without throwing: settings or nothing, and a drawing only when it is valid', async () => {
    const s = maze?.settings() ?? defaultSettings();
    const good = await encodeLink(s, {
      scene: 'maze',
      revision: 0,
      origins: [0],
      shapes: mazeShapes,
      strokes: [dab(100, 50), { ...dab(30, 40, 'light'), boundary: 'wrap' }],
    });
    const r = random(6);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=&%.';
    const results: (Awaited<ReturnType<typeof decodeLink>> | 'threw')[] = [];
    const tryDecode = async (hash: string) => {
      results.push(await decodeLink(hash).catch(() => 'threw' as const));
    };
    for (let i = 0; i < 200; i++) {
      await tryDecode(
        Array.from({ length: Math.floor(r() * 200) }, () => alphabet[Math.floor(r() * alphabet.length)]).join(''),
      );
    }
    for (let n = 0; n < good.hash.length; n += 3) await tryDecode(good.hash.slice(0, n));
    for (let i = 0; i < 200; i++) {
      const chars = good.hash.split(''); // base64url and '&', '=': ASCII only
      chars[Math.floor(r() * chars.length)] = alphabet[Math.floor(r() * 64)] ?? 'A';
      await tryDecode(chars.join(''));
    }
    expect(results).not.toContain('threw');
    for (const link of results) {
      if (!link || link === 'threw' || !link.drawing) continue;
      expect(presetById(link.drawing.scene)?.id ?? '').toBe(link.drawing.scene);
      for (const e of link.drawing.strokes)
        for (const v of [...e.from, ...e.to, e.radius]) expect(Number.isFinite(v)).toBe(true);
    }
    // The settings part alone still loads when the drawing part is broken, and the link says it lost its drawing.
    const [settingsPart = ''] = good.hash.split('&');
    expect(await decodeLink(`${settingsPart}&e=AAAA`)).toEqual({ settings: s, drawingLost: true });
    expect(await decodeLink(`${settingsPart}&e=`)).toEqual({ settings: s, drawingLost: true });
    // Too long, or no settings.
    expect(await decodeLink(`${good.hash}&x=${'A'.repeat(8192)}`)).toBeUndefined();
    expect(await decodeLink(good.hash.split('&')[1] ?? '')).toBeUndefined();
  });

  it('sanitize settings with NaN, Infinity and prototype keys, and leave Object.prototype alone', async () => {
    const json =
      '{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"density":1e999,"speed":"NaN"}';
    const link = await decodeLink(`__proto__=x&constructor=y&s=${await hashPart(json)}`);
    expect(link?.settings.density).toBe(defaultSettings().density);
    expect(link?.settings.speed).toBe(defaultSettings().speed);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(link?.drawing).toBeUndefined();
  });
});

// Owner rule of 2026-11-11 (ADR 0022): a link from before the model switch opens as Jones only if the Jones model runs
// it as it was made, and a link that claims Jones cannot run rules that are not Jones' under that label.
describe('URL links and the model', () => {
  const network = presetById('network')?.settings() ?? defaultSettings();
  const spots = presetById('spots')?.settings() ?? defaultSettings();
  /** A link made before the model switch: no model, covered food or trail saturation, and food weighed +1. */
  const before = (s: Settings, patch: Partial<Settings> = {}) => {
    const { model: _, coveredFood: __, coveredFoodFactor: ___, trailSaturation: ____, ...old } = { ...s, ...patch };
    return { ...old, strains: old.strains.map((st) => ({ ...st, food: 1 })) } as unknown as Settings;
  };
  const open = async (s: Settings, strokes: EnvEdit[] = [], scene = '') => {
    const p = presetById(scene);
    const shapes = p?.env?.map(() => true) ?? [];
    const revision = p ? shapeRevision(p) : 0;
    const origins = scene ? s.strains.map((_, i) => i) : [];
    // A link without a model is older than the mark `rules` too (ADR 0044).
    const rules = 'model' in s ? LINK_RULES : 0;
    const { hash } = await encodeLink(s, { scene, revision, origins, shapes, strokes }, rules);
    const link = await decodeLink(hash);
    if (!link) throw new Error('no link');
    return link.settings;
  };
  const wrap = (kind: EnvEdit['kind']): EnvEdit => ({ ...dab(30, 40, kind), boundary: 'wrap' });

  it('from before the switch open as Jones when the Jones model runs them as they were made', async () => {
    expect(await open(before(network))).toEqual(network);
    expect(await open(before(network), [wrap('food')], 'network')).toEqual(network);
    // Light without an effect, and a trail decay of its own without food: the scent is 0, and Jones binds it.
    expect((await open(before(network, { lightStrength: 0 }), [wrap('light')])).model).toBe('jones');
    // Light that the strain ignored: Jones with a repellent strength of 0, so the drawn light still does nothing.
    const ignored = before(network, { strains: [{ ...network.strains[0], light: 0 } as never] });
    const blind = await open(ignored, [wrap('light')]);
    expect([blind.model, blind.lightStrength]).toEqual(['jones', 0]);
    const slow = await open(before(network, { strains: [{ ...network.strains[0], decay: 0.05 } as never] }));
    expect([slow.model, slow.scentDecay]).toEqual(['jones', 0.05]);
    // Chemorepulsion without food: Jones weighs food as the own trail, −1, and the run has no food.
    expect(await open(before(spots), [], 'spots')).toEqual(spots);
    expect((await open(before(spots), [wrap('erase')], 'spots')).model).toBe('jones');
  });

  it('from before the switch open as Extended when the Jones model would run them otherwise', async () => {
    const extended = async (s: Settings, strokes: EnvEdit[] = [], scene = '') => (await open(s, strokes, scene)).model;
    // Walls: only the extended model's sensors check walls on their way (ADR 0020). The Maze has walls.
    expect(await extended(before(network), [wrap('wall')])).toBe('extended');
    expect(await extended(before(beforeMove('maze').settings()), [], 'maze')).toBe('extended');
    // Light with an effect: Fleeing light, and light painted on a scene of Jones.
    expect(await extended(before(beforeMove('light').settings()), [], 'light')).toBe('extended');
    expect(await extended(before(network), [wrap('light')], 'network')).toBe('extended');
    // Food with a scent decay of its own, or weighed other than the own trail.
    expect(await extended(before(network, { scentDecay: 0.01 }), [wrap('food')], 'network')).toBe('extended');
    expect(await extended(before(spots), [wrap('food')], 'spots')).toBe('extended');
    // Values that the Jones model does not have.
    for (const patch of [{ collisions: false }, { diffusion: 0 }, { diffusion: 2 }])
      expect(await extended(before(network, patch)), JSON.stringify(patch)).toBe('extended');
    // No link before the switch held K, but a link without a model can.
    expect(await extended({ ...before(network), trailSaturation: 30 })).toBe('extended');
    const own = (w: number) => ({ strains: [{ ...network.strains[0], attraction: [w, 0, 0, 0] } as never] });
    expect(await extended(before(network, own(0.5)))).toBe('extended');
    expect(await extended(before(network, own(-0.5)))).toBe('extended');
    // And it runs as it was made: the extended model keeps the values.
    const kept = await open(before(network, { scentDecay: 0.01 }), [wrap('food')], 'network');
    expect([kept.scentDecay, kept.strains[0]?.food]).toEqual([0.01, 1]);
  });

  it('that claims Jones runs Jones’ rules only: Extended for what changes the run, Jones’ values for the rest', async () => {
    const claims = (patch: Record<string, unknown>) => open({ ...network, ...patch });
    for (const patch of [
      { strains: [network.strains[0], defaultStrain(1)] },
      { collisions: false },
      { diffusion: 0 },
      { diffusion: 2 },
      { strains: [{ ...network.strains[0], attraction: [0.5, 0, 0, 0] }] },
    ])
      expect((await claims(patch)).model, JSON.stringify(patch)).toBe('extended');
    const bound = await claims({
      trailSaturation: 30,
      lightStrength: 0.3,
      scentDecay: 0.01,
      strains: [{ ...network.strains[0], attraction: [-1, 0, 0, 0], food: 0.4, light: 2, share: 0.5 }],
    });
    // The strength of the repellent is the link's, and the strain weighs it as its own trail (ADR 0044).
    expect(bound).toEqual({
      ...network,
      lightStrength: 0.3,
      strains: [{ ...network.strains[0], attraction: [-1, 0, 0, 0], food: -1, light: -1 }],
    });
    // Its walls and light stay drawn: Jones' obstacles, and a repellent source of Jones' map.
    const drawn = await open({ ...network, lightStrength: 0.3 }, [wrap('wall'), wrap('light')]);
    expect([drawn.model, drawn.lightStrength]).toEqual(['jones', 0.3]);
  });

  // ADR 0044: until then the Jones model drew light without an effect (ADR 0022, decision 8), and bound Light strength
  // to its default. A Jones link from that time holds no mark `rules`: with drawn light it opens with a repellent
  // strength of 0 and runs as it was made. A link made since holds the mark and keeps its strength.
  it('that claims Jones from before ADR 0044 keeps its drawn light without an effect', async () => {
    const old = async (s: Settings, strokes: EnvEdit[], scene = '') => {
      const p = presetById(scene);
      const drawing = {
        scene,
        revision: p ? shapeRevision(p) : 0,
        origins: scene ? [0] : [],
        shapes: p?.env?.map(() => true) ?? [],
        strokes,
      };
      return (await decodeLink((await encodeLink(s, drawing, 0)).hash))?.settings;
    };
    expect((await encodeLink(network)).hash).not.toBe((await encodeLink(network, undefined, 0)).hash);
    const lit = await old(network, [wrap('light')]);
    expect([lit?.model, lit?.lightStrength]).toEqual(['jones', 0]);
    // The light of a scene counts as drawn: Fleeing light, switched to Jones and shared.
    const lamp = await old({ ...network, lightStrength: defaultSettings().lightStrength }, [], 'light');
    expect([lamp?.model, lamp?.lightStrength]).toEqual(['jones', 0]);
    // Without drawn light nothing ran otherwise: the link keeps its values.
    expect(await old(network, [wrap('food'), wrap('wall')])).toEqual(network);
    expect(await old(network, [])).toEqual(network);
    // The extended model is as it was: its light keeps its strength.
    const ext = { ...network, model: 'extended' as const, lightStrength: 0.2 };
    expect((await old(ext, [wrap('light')]))?.lightStrength).toBe(0.2);
    // A mark that is no number of an ADR from 0044 on counts as none.
    const strokes = { scene: '', revision: 0, origins: [], shapes: [], strokes: [wrap('light')] };
    const e = (await encodeLink(network, strokes, 0)).hash.split('&e=')[1] ?? '';
    const marked = async (rules: unknown) =>
      (await decodeLink(`s=${await hashPart(JSON.stringify({ ...network, rules }))}&e=${e}`))?.settings.lightStrength;
    for (const rules of ['44', 43, null, true]) expect(await marked(rules), String(rules)).toBe(0);
    for (const rules of [LINK_RULES, 45]) expect(await marked(rules), String(rules)).toBe(network.lightStrength);
  });

  it('keeps a scent decay that the Jones model bound below 0.001 in the extended model', async () => {
    const strain = { ...defaultStrain(0), decay: 0.0005 };
    const s = { ...network, model: 'extended' as const, scentDecay: 0.0005, strains: [strain] };
    expect(await open(s)).toEqual(s);
  });
});

// ADR 0068: a link holds the rules of stage 4 only while they are on, so a link without them has the bytes of a link
// made before the setting, and a link without it opens with them off.
describe('the rules of stage 4 in a link (ADR 0068)', () => {
  it('holds the setting only while it is on, and round-trips it', async () => {
    const s = { ...defaultSettings(), flow: true, growth: true, collisions: true, density: 0.15 };
    const on = { ...s, territory: true };
    expect(await encodeSettings(on)).not.toBe(await encodeSettings(s));
    expect(await decodeSettings(await encodeSettings(on))).toEqual(on);
    expect((await decodeSettings(await encodeSettings(s)))?.territory).toBe(false);
    const { territory: _, ...before } = s;
    expect(sanitize(before).territory).toBe(false);
  });

  // ADR 0070: so with the drift of the rules, and a link without it opens with its default.
  it('holds the drift only while the rules are on, and round-trips it', async () => {
    const s = { ...defaultSettings(), flow: true, growth: true, collisions: true, density: 0.15, drift: 3 };
    const on = { ...s, territory: true };
    expect(await decodeSettings(await encodeSettings(on))).toEqual(on);
    expect(await encodeSettings(on)).not.toBe(await encodeSettings({ ...on, drift: 1.5 }));
    // Off: the link holds no drift, and opens with the default.
    expect(await encodeSettings(s)).toBe(await encodeSettings({ ...s, drift: 1.5 }));
    expect((await decodeSettings(await encodeSettings(s)))?.drift).toBe(defaultSettings().drift);
  });

  // ADR 0086: so with the flux to the front, and a link without it opens with 1.
  it('holds the flux to the front only while the rules are on, and round-trips it', async () => {
    const s = { ...defaultSettings(), flow: true, growth: true, collisions: true, density: 0.15, frontFlux: 2 };
    const on = { ...s, territory: true };
    expect(await decodeSettings(await encodeSettings(on))).toEqual(on);
    expect(await encodeSettings(on)).not.toBe(await encodeSettings({ ...on, frontFlux: 1 }));
    // Off: the link holds no flux to the front, and opens with the default.
    expect(await encodeSettings(s)).toBe(await encodeSettings({ ...s, frontFlux: 1 }));
    expect((await decodeSettings(await encodeSettings(s)))?.frontFlux).toBe(1);
  });

  // ADR 0088: so with the weight on slime and the reach to fresh ground, and a link without them opens with 0.025 and
  // 6, the constants of before: a link made before the settings runs as it was made.
  it('holds the weight on slime and the reach to fresh ground only while the rules are on, and round-trips them', async () => {
    const s = { ...defaultSettings(), flow: true, growth: true, collisions: true, density: 0.15 };
    const on = { ...s, territory: true, slimeWeight: 0.3, freshReach: 3 };
    expect(await decodeSettings(await encodeSettings(on))).toEqual(on);
    expect(await encodeSettings(on)).not.toBe(await encodeSettings({ ...on, slimeWeight: 0.025 }));
    expect(await encodeSettings(on)).not.toBe(await encodeSettings({ ...on, freshReach: 6 }));
    // Off: the link holds neither, and opens with the defaults.
    const off = { ...on, territory: false };
    expect(await encodeSettings(off)).toBe(await encodeSettings({ ...off, slimeWeight: 0.025, freshReach: 6 }));
    const back = await decodeSettings(await encodeSettings(off));
    expect([back?.slimeWeight, back?.freshReach]).toEqual([0.025, 6]);
    const { slimeWeight: _w, freshReach: _r, ...old } = on;
    expect([sanitize(old).slimeWeight, sanitize(old).freshReach]).toEqual([0.025, 6]);
  });
});

// ADR 0086: a link holds the neighbours and the base conductance of the flow only while the flow is on, so a link
// without the flow has the bytes of a link made before the settings, and a link without them opens with 4 and 0.02.
describe('the neighbours and the base conductance of the flow in a link (ADR 0086)', () => {
  it('holds them only while the flow is on, and round-trips them', async () => {
    const s: Settings = { ...defaultSettings(), flow: true, flowEdges: 8, flowBase: 0.002 };
    expect(await decodeSettings(await encodeSettings(s))).toEqual(s);
    expect(await encodeSettings(s)).not.toBe(await encodeSettings({ ...s, flowEdges: 4 }));
    expect(await encodeSettings(s)).not.toBe(await encodeSettings({ ...s, flowBase: 0.02 }));
    // Off: the link holds neither, and opens with the defaults.
    const off = { ...s, flow: false };
    expect(await encodeSettings(off)).toBe(await encodeSettings({ ...off, flowEdges: 4, flowBase: 0.02 }));
    const back = await decodeSettings(await encodeSettings(off));
    expect([back?.flowEdges, back?.flowBase]).toEqual([4, 0.02]);
    // A link made before the settings, with the flow on, runs with 4 neighbours and 0.02, as it was made.
    const { flowEdges: _n, flowBase: _b, ...old } = s;
    expect([sanitize(old).flowEdges, sanitize(old).flowBase]).toEqual([4, 0.02]);
  });
});

// ADR 0132: a link holds Light shuts the way only when it is on, and the full level of a tube and the supply reach only
// with the flow and away from their defaults, so every other link keeps its bytes.
describe('the rules of the light switches in a link (ADR 0132)', () => {
  const on: Settings = { ...defaultSettings(), flow: true, lightShuts: true, flowFull: 0.5, supplyReach: 1800 };
  const off: Settings = { ...on, lightShuts: false, flowFull: 1, supplyReach: 0 };
  it('are in it only while they are on, and round-trip', async () => {
    expect(await decodeSettings(await encodeSettings(on))).toEqual(on);
    const links = await Promise.all(
      [on, { ...on, lightShuts: false }, { ...on, flowFull: 1 }, { ...on, supplyReach: 0 }, off].map(encodeSettings),
    );
    expect(new Set(links).size).toBe(links.length);
    expect(await decodeSettings(links.at(-1) ?? '')).toEqual(off);
    // Without the flow neither setting of it does anything, and Light shuts the way stays.
    const still = await decodeSettings(await encodeSettings({ ...on, flow: false }));
    expect([still?.lightShuts, still?.flowFull, still?.supplyReach]).toEqual([true, 1, 0]);
  });
  it('open with the rules off from a link made before them', () => {
    const { lightShuts: _s, flowFull: _f, supplyReach: _r, ...old } = on;
    expect(sanitize(old)).toMatchObject({ lightShuts: false, flowFull: 1, supplyReach: 0 });
    for (const junk of [1, 'true', null, {}]) expect(sanitize({ ...on, lightShuts: junk }).lightShuts).toBe(false);
    expect(sanitize({ ...on, supplyReach: 1e9 }).supplyReach).toBe(6000);
    expect(sanitize({ ...on, supplyReach: -5 }).supplyReach).toBe(0);
    expect(sanitize({ ...on, flowFull: 0 }).flowFull).toBe(0.25);
  });
});

// ADR 0133 and ADR 0134: a link holds Growth on the trail only with the flow and above 0, and Slime repels only above 0, so
// every other link keeps its bytes.
describe('the joined rules and slime that repels in a link', () => {
  const on: Settings = { ...defaultSettings(), flow: true, supplyReach: 2200, trailGrowth: 0.01, slimeRepels: 0.08 };
  const off: Settings = { ...on, trailGrowth: 0, slimeRepels: 0 };
  it('are in it only while they are on, and round-trip', async () => {
    const all = [on, { ...on, trailGrowth: 0 }, { ...on, slimeRepels: 0 }, off];
    for (const s of all) expect(await decodeSettings(await encodeSettings(s))).toEqual(s);
    expect(new Set(await Promise.all(all.map(encodeSettings))).size).toBe(all.length);
    // Without the flow Growth on the trail does nothing.
    const still = await decodeSettings(await encodeSettings({ ...on, flow: false }));
    expect([still?.trailGrowth, still?.slimeRepels]).toEqual([0, 0.08]);
  });
  it('open with the rules off from a link made before them, and stay in their range', () => {
    const { trailGrowth: _t, slimeRepels: _r, ...old } = on;
    expect(sanitize(old)).toMatchObject({ trailGrowth: 0, slimeRepels: 0 });
    for (const junk of ['1', null, {}, Number.NaN])
      expect(sanitize({ ...on, trailGrowth: junk, slimeRepels: junk })).toMatchObject({
        trailGrowth: 0,
        slimeRepels: 0,
      });
    expect(sanitize({ ...on, trailGrowth: 9, slimeRepels: 9 })).toMatchObject({ trailGrowth: 0.02, slimeRepels: 0.3 });
    expect(sanitize({ ...on, trailGrowth: -1, slimeRepels: -1 })).toMatchObject({ trailGrowth: 0, slimeRepels: 0 });
  });
});

// A link holds the rules of thick trail and of crowds only while they are on, so a link of a scene without them has the
// bytes of a link made before the settings, and a link without them runs without the rules.
describe('the rules of thick trail and of crowds in a link', () => {
  const RULES = { sensorAdd: 30, stepAdd: 4.55, thickTrail: 55, lookAhead: 4, stepNoise: 0.5, crowdLimit: 16 };
  const OFF = { sensorAdd: 0, stepAdd: 0, thickTrail: 40, lookAhead: 0, stepNoise: 0, crowdLimit: 0 };
  const settings = (...strains: Partial<Strain>[]): Settings => ({
    ...defaultSettings(),
    model: 'extended',
    collisions: false,
    strains: strains.map((st, i) => ({ ...defaultStrain(i), ...st })),
  });
  /** The settings of shared cells that a link holds of a strain with these values. */
  const keysOf = async (st: Partial<Strain>) => {
    const held = (await heldBy(settings(st))).strains[0] ?? {};
    return SHARED_CELL_KEYS.filter((k) => k in held);
  };

  it('are not in the link of a scene without them, and its strains are those of before', async () => {
    // Most scenes on Slime mold were without them before they moved (ADR 0147).
    const without = PRESETS.map(({ id }) => ({ id, s: beforeMove(id).settings() })).filter(({ s }) =>
      s.strains.every((st) => SHARED_CELL_KEYS.every((k) => st[k] === OFF[k])),
    );
    expect(without.length).toBe(PRESETS.length - 3); // all but Living dish, Closed rim and Siege
    for (const { id, s } of without) {
      // As text, so that the order of the keys counts too: the link then has the same characters.
      expect(JSON.stringify((await heldBy(s)).strains), id).toBe(JSON.stringify(s.strains.map(withoutShared)));
      expect((await decodeSettings(await encodeSettings(s)))?.strains, id).toEqual(s.strains);
    }
  });

  it('round-trip for 1 and for 4 strains, each with its own values', async () => {
    for (const s of [settings(RULES), settings(RULES, {}, { crowdLimit: 1 }, { stepAdd: 2, thickTrail: 7 })])
      expect(await decodeSettings(await encodeSettings(s))).toEqual(s);
  });

  it('are in it one by one, and Thick trail and Look ahead only with one of the two extras', async () => {
    expect(await keysOf(RULES)).toEqual([...SHARED_CELL_KEYS]);
    expect(await keysOf({ ...RULES, sensorAdd: 0 })).toEqual(SHARED_CELL_KEYS.filter((k) => k !== 'sensorAdd'));
    expect(await keysOf({ ...RULES, stepAdd: 0 })).toEqual(SHARED_CELL_KEYS.filter((k) => k !== 'stepAdd'));
    expect(await keysOf({ ...RULES, sensorAdd: 0, stepAdd: 0 })).toEqual(['stepNoise', 'crowdLimit']);
    expect(await keysOf({ stepNoise: 0.5, thickTrail: 55, lookAhead: 4 })).toEqual(['stepNoise']);
    expect(await keysOf({ crowdLimit: 16, thickTrail: 55, lookAhead: 4 })).toEqual(['crowdLimit']);
    const s = settings({ ...RULES, sensorAdd: 0, stepAdd: 0 });
    const back = (await decodeSettings(await encodeSettings(s)))?.strains[0];
    expect([back?.thickTrail, back?.lookAhead]).toEqual([OFF.thickTrail, OFF.lookAhead]);
  });

  it('stay in the live settings when a link is made', async () => {
    const s = settings({ thickTrail: 55, lookAhead: 4 }, RULES);
    const before = structuredClone(s);
    await encodeSettings(s);
    expect(s).toEqual(before);
  });

  it('are off when a link does not have them', () => {
    const s = settings(RULES);
    const old = sanitize({ ...s, strains: s.strains.map(withoutShared), rules: LINK_RULES });
    expect(old.strains[0]).toMatchObject(OFF);
  });

  it('are kept with one agent per cell, where they do not act, and are in no link of the Jones model', async () => {
    const one = { ...settings(RULES), collisions: true, density: 0.15 };
    expect((await decodeSettings(await encodeSettings(one)))?.strains[0]).toMatchObject(RULES);
    const jones = constrain({ ...one, model: 'jones' });
    expect(jones.model).toBe('jones');
    const held = (await heldBy(jones)).strains[0] ?? {};
    expect(SHARED_CELL_KEYS.filter((k) => k in held)).toEqual([]);
  });
});

// ADR 0113: the looks are in a link only while they differ from their defaults, so a link without them has the bytes
// of a link made before them, and such a link opens with the looks off, as it looked when it was made.
describe('the looks in a link', () => {
  it('holds a look only when it is not its default, and round-trips it', async () => {
    const d = defaultSettings();
    for (const k of LOOK_KEYS) expect(Object.keys(await heldBy(d))).not.toContain(k);
    const rim = presetById('closed-rim')?.settings() ?? d;
    expect([rim.clearGel, rim.gelDepth, rim.fineTraces, rim.relief]).toEqual([1, 1, 1, 1]);
    const held = (await heldBy(rim)) as Record<string, unknown>;
    expect([held.clearGel, held.fineTraces, held.relief, 'gelDepth' in held, 'balance' in held]).toEqual([
      1,
      1,
      1,
      false,
      false,
    ]);
    const looks = { ...d, balance: 0.75, gelDepth: 1.5, clearGel: 0.25, fineTraces: 0.5, relief: 0.35 };
    expect(await decodeSettings(await encodeSettings(looks))).toEqual(looks);
    expect(await decodeSettings(await encodeSettings(rim))).toEqual(rim);
  });

  it('opens a link without the looks with the looks off', () => {
    const rim = presetById('closed-rim')?.settings() ?? defaultSettings();
    const { clearGel: _c, gelDepth: _g, fineTraces: _f, relief: _r, ...old } = rim;
    const opened = sanitize(JSON.parse(JSON.stringify(old)));
    expect(LOOK_KEYS.map((k) => opened[k])).toEqual([0, 1, 0, 0, 0]);
  });
});
