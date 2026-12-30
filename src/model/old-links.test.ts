// Links that people have saved must open as they did on 2026-12-27, whatever the scenes and the defaults of the app
// become. old-links.json holds 101 links and what each must give: the settings, the strains, the scene, its shapes and
// its strokes. 36 of them are links of older forms, made by the code of their day (research/old-links/add.ts).
//
// A test here fails: the change breaks links that people have. Change the code, not the file. The file only grows:
//   node research/old-links/add.ts
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  expected,
  heldBy,
  open,
  shapesText,
  type Entry,
  type Fixture,
  type Opened,
} from '../../research/old-links/open';
import { defaultSettings, defaultStrain, sanitize } from './params';
import { mostStrains, presetById, PRESETS, shapeRevision, shapesAt } from './presets';

const file = JSON.parse(readFileSync('src/model/old-links.json', 'utf8')) as Fixture;

const KEEP =
  'Links that people have saved open differently now. Change the code so that this link gives what it gave. Do not write new values into src/model/old-links.json.';
const ADD = 'Run `node research/old-links/add.ts`: it adds what is missing and changes no old entry.';

/** Each link opens once, in a page of its own. */
const pages = new Map<string, Promise<Opened>>();
const opened = ({ name, link }: Entry) => {
  const page =
    pages.get(name) ??
    (async () => {
      vi.resetModules();
      return open(await import('../ui/state.svelte'), link);
    })();
  pages.set(name, page);
  return page;
};

/** Without the settings that the file does not know: the test "has a value for every setting" names them, once. */
const known = (page: Opened) => {
  const only = <T extends object>(table: T, of: T) =>
    Object.fromEntries(Object.entries(table).filter(([k]) => k in of)) as T;
  return {
    ...page,
    settings: only(page.settings, file.base),
    strains: page.strains.map((s) => only(s, file.baseStrain)),
  };
};

describe('a link of before gives what it gave', () => {
  for (const l of file.links)
    it(l.name, async () => {
      expect(known(await opened(l)), KEEP).toEqual(expected(file, l));
    });
});

/** Settings as text, one line each. */
const lines = (table: object) => Object.entries(table).map(([k, v]) => `${k}: ${JSON.stringify(v)}`);

// H1: sanitize() fills what a link leaves out from defaultSettings() and defaultStrain(). So a new value there changes
// old links. The values that a scene or a new model wants belong in a table of their own.
describe('the values that fill a link', () => {
  const FILL =
    'defaultSettings() and defaultStrain() fill what old links leave out, so their values never change. Put new values for scenes in a table of their own. Only a new setting may add a line here, with the value that leaves an old link as it was.';

  it('are those of 2026-12-27 for the settings', () => {
    const { strains, ...settings } = defaultSettings();
    expect(lines(settings), FILL).toEqual([
      'seed: 1',
      'resolution: 1536',
      'lattice: null',
      'layout: "mixed"',
      'boundary: "wrap"',
      'collisions: false',
      'model: "extended"',
      'coveredFood: false',
      'growth: false',
      'stepOrder: "sense-first"',
      'flow: false',
      'lightShuts: false',
      'flowEdges: 4',
      'territory: false',
      'style: "gel"',
      'gelColor: "mild"',
      'showScent: false',
      'showTubes: true',
      'showSlime: true',
      'showFront: true',
      'density: 1',
      'diffusion: 1',
      'meanWindow: 3',
      'foodStrength: 0.05',
      'lightStrength: 0.05',
      'electrodeStrength: 1',
      'lightGrowth: 1',
      'scentDecay: 0.1',
      'coveredFoodFactor: 0.001',
      'trailSaturation: 0',
      'shrink: 0',
      'capacity: 0',
      'growthEvery: 3',
      'growthWindow: 9',
      'growthMin: 1',
      'growthMax: 10',
      'shrinkEvery: 3',
      'shrinkWindow: 5',
      'shrinkMin: 0',
      'shrinkMax: 20',
      'slimeLife: 144',
      'flowStrength: 8',
      'flowBase: 0.02',
      'flowFull: 1',
      'supplyReach: 0',
      'trailGrowth: 0',
      'slimeRepels: 0',
      'drift: 1.5',
      'frontFlux: 1',
      'slimeWeight: 0.025',
      'freshReach: 6',
      'speed: 120',
      'exposure: 0',
      'bloom: 1',
      'balance: 0',
      'gelDepth: 1',
      'clearGel: 0',
      'fineTraces: 0',
      'relief: 0',
    ]);
    expect(strains, FILL).toEqual([defaultStrain(0)]);
  });

  it('are those of 2026-12-27 for each strain', () => {
    expect(lines(defaultStrain(0)), FILL).toEqual([
      'color: "#f2c14e"',
      'share: 1',
      'sensorAngle: 22.5',
      'sensorOffset: 9',
      'sensorAdd: 0',
      'rotationAngle: 45',
      'stepSize: 1',
      'stepAdd: 0',
      'thickTrail: 40',
      'lookAhead: 0',
      'stepNoise: 0',
      'deposit: 5',
      'crowdLimit: 0',
      'decay: 0.1',
      'randomTurn: 0',
      'food: 1',
      'light: 1',
      'attraction: [1,-1,-1,-1]',
    ]);
    // The other strains differ in the colour and in whom they follow.
    const others = [1, 2, 3].map((i) => lines(defaultStrain(i)).filter((l) => !lines(defaultStrain(0)).includes(l)));
    expect(others, FILL).toEqual([
      ['color: "#3fc1c9"', 'attraction: [-1,1,-1,-1]'],
      ['color: "#f25f5c"', 'attraction: [-1,-1,1,-1]'],
      ['color: "#9b7fe6"', 'attraction: [-1,-1,-1,1]'],
    ]);
  });

  it('are the default settings, but for two rules that are off in a link without them', () => {
    const empty = lines(sanitize({})).filter((l) => !lines(defaultSettings()).includes(l));
    expect(empty, FILL).toEqual(['lightGrowth: 0', 'slimeLife: 0']);
  });
});

// H2: a link from before 2026-11-12 names no step order and takes the one of its scene (ADR 0027).
describe('the step order of a link that names none', () => {
  // The scenes of that day. No later scene has such a link.
  const ORDERS = {
    'move-first': ['network', 'hexagons', 'spots', 'stripes', 'shortest-path', 'steiner', 'shrinking', 'wound'],
    'sense-first': ['three-strains', 'two-strains', 'cyclones', 'dunes', 'dot-grid', 'light', 'maze', 'foraging-maze'],
  };
  const none = file.links.filter((l) => !('stepOrder' in heldBy(l.link)));

  it('stays that of its scene of 2026-12-27, and sense first without a scene', async () => {
    const KEEP_ORDER =
      'A link without a step order runs in another order now. When a scene gets another step order, its old links must keep the old one (stepOrderOf() in presets.ts).';
    for (const [order, scenes] of Object.entries({ ...ORDERS, 'sense-first': [...ORDERS['sense-first'], ''] }))
      for (const scene of scenes) {
        const links = none.filter((l) => l.scene === scene);
        expect(links.length, `old-links.json has no link without a step order for "${scene}"`).toBeGreaterThan(0);
        for (const l of links) expect((await opened(l)).settings.stepOrder, `${l.name}: ${KEEP_ORDER}`).toBe(order);
      }
  });
});

describe('a scene that links name', () => {
  const named = file.links.filter((l) => l.scene);

  // H5: a link of an unknown scene loses its drawing.
  it('never goes', () => {
    const gone = [...new Set(file.links.map((l) => l.scene))].filter((id) => id && !presetById(id));
    expect(
      gone,
      'A scene is gone, so links to it lose their food, light, walls and strokes. Keep the scene and its id. It can leave the lists of the panel.',
    ).toEqual([]);
  });

  // H3: unpackDrawing() refuses a drawing whose strains the scene does not have.
  it('never has fewer strains', () => {
    for (const l of named) {
      const most = Math.max(...expected(file, l).origins) + 1;
      const p = presetById(l.scene);
      expect(
        p && mostStrains(p),
        `${l.name}: the scene has fewer strains than its links name, so they lose their food, light, walls and strokes. Keep the settings of before in \`earlier\` (presets.ts, ADR 0138), or give the new scene an id of its own.`,
      ).toBeGreaterThanOrEqual(most);
    }
  });

  // H4: the shapes of a scene lie in the frame of its arena, which is not in the link.
  it('keeps its arena under the shapes of its links', async () => {
    for (const l of named)
      expect(
        (await opened(l)).arena,
        `${l.name}: the scene has another arena, so the shapes of this old link move or stretch. Give old links the arena of before (openLink() and startScene() in state.svelte.ts).`,
      ).toBe(l.arena);
  });

  // ADR 0027: a link holds the number of the list of shapes, and not the shapes.
  it('keeps every list of its shapes', () => {
    for (const [list, shapes] of Object.entries(file.shapes)) {
      const [id = '', revision] = list.split(' ');
      const p = presetById(id);
      expect(
        p && shapesText(shapesAt(p, Number(revision)) ?? []),
        `The shapes of revision ${revision} of the scene ${id} changed. Put the list of before at the end of \`envHistory\` (presets.ts, ADR 0027). Then: ${ADD}`,
      ).toEqual(shapes);
    }
  });
});

describe('the file of old links', () => {
  it('keeps what it held on 2026-12-27', () => {
    const links = file.links.slice(0, 101);
    const lists = links.map((l) => file.shapes[`${l.scene} ${l.revision ?? 0}`]);
    const tables = [Object.entries(file.base).slice(0, 59), Object.entries(file.baseStrain).slice(0, 18)];
    const digest = createHash('sha256')
      .update(JSON.stringify([tables, links, lists]))
      .digest('hex');
    expect(
      digest,
      `An old entry of src/model/old-links.json changed, moved or is gone. Take the file from main: git checkout origin/main -- src/model/old-links.json. New entries and new settings come last. ${ADD}`,
    ).toBe('be992def39231d919b8fcbe213c37f2095afba90d4a3a80dd376631e49b206dc');
  });

  it('has a value for every setting', () => {
    const missing = [
      ...Object.keys(defaultSettings()).filter((k) => k !== 'strains' && !(k in file.base)),
      ...Object.keys(defaultStrain(0)).filter((k) => !(k in file.baseStrain)),
    ];
    expect(
      missing,
      'A new setting. Add it by hand at the end of "base" or "baseStrain" in src/model/old-links.json, with the value with which a link of before it runs as it was made: a new rule is off.',
    ).toEqual([]);
  });

  it('has a link of every scene with its newest shapes', () => {
    const has = (id: string, revision: number) =>
      `${id} ${revision}` in file.shapes && file.links.some((l) => l.scene === id && (l.revision ?? 0) === revision);
    const without = PRESETS.filter((p) => !has(p.id, shapeRevision(p))).map((p) => p.id);
    expect(without, `These scenes have no link in src/model/old-links.json. ${ADD}`).toEqual([]);
  });
});
