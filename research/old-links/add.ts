// Adds links to src/model/old-links.json, the links that src/model/old-links.test.ts opens.
//
//   node research/old-links/add.ts            adds a link of every scene, and of every revision of its shapes, that has none
//   node research/old-links/add.ts maze       adds a link of the scene Maze as it is now, beside its older links
//
// It only adds at the end. It never changes or removes an entry: an entry says what a link of its day gives, and the
// code of today cannot tell that any more. An entry that is wrong or lost comes back from git, not from here.
//
// The first entries were made on 2026-12-27, when the file did not exist: firstLinks() below. The links of the older
// forms come from the code of their day, which `git archive` takes out of the history. One of them is not made here: the
// app wrote it before Tokyo with light got a revision for its shapes of 2026-11-16 (LATE_REVISION in src/model/link.ts).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { format, resolveConfig } from 'prettier';
import { createServer } from 'vite';
import type { EnvEdit } from '../../src/engine/environment';
import type { Drawing } from '../../src/model/link';
import type { Settings, Strain } from '../../src/model/params';
import type { EnvShape, Preset } from '../../src/model/presets';
import type { Entry, Fixture } from './open';

const SEED = 1;
const FILE = 'src/model/old-links.json';
const root = join(import.meta.dirname, '../..');
const file = join(root, FILE);
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

// Vite runs the modules as the unit tests do: src/ui/state.svelte.ts needs the compiler of Svelte. It opens no port.
const server = await createServer({
  root,
  configFile: join(root, 'vite.config.ts'),
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const load = async <T>(path: string) => (await server.ssrLoadModule(path)) as T;
/** The state of the page as after a load. */
const page = () => {
  server.moduleGraph.invalidateAll();
  return load<typeof import('../../src/ui/state.svelte')>('/src/ui/state.svelte.ts');
};
const { differences, expected, open, shapesText } = await load<typeof import('./open')>('/research/old-links/open.ts');
const params = await load<typeof import('../../src/model/params')>('/src/model/params.ts');
const presets = await load<typeof import('../../src/model/presets')>('/src/model/presets.ts');
const { encodeLink } = await load<typeof import('../../src/model/url')>('/src/model/url.ts');

const { strains: _strains, ...base } = params.defaultSettings();
/** The file, or undefined when it does not exist. */
const read = () => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Fixture;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
};
const held = read();
const fixture: Fixture = held ?? { base, baseStrain: params.defaultStrain(0), shapes: {}, links: [] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Adds what the app of now makes of a link. */
async function add(name: string, link: string) {
  if (fixture.links.some((l) => l.name === name))
    throw new Error(`${FILE} has "${name}" already. An entry never changes.`);
  const { lost, ...opened } = await open(await page(), link);
  if (lost) throw new Error(`The app cannot read the drawing in the link "${name}".`);
  const { scene, revision, settings, strains, origins, arena, shapes, strokes } = opened;
  const missing = [
    ...Object.keys(settings).filter((k) => !(k in fixture.base)),
    ...Object.keys(strains[0] ?? {}).filter((k) => !(k in fixture.baseStrain)),
  ];
  if (missing.length)
    throw new Error(
      `"base" or "baseStrain" in ${FILE} has no value for ${missing.join(', ')}. Add it there by hand: the value with which a link of before the setting runs as it was made.`,
    );
  const p = presets.presetById(scene);
  const all = p && presets.shapesAt(p, revision);
  if (all) fixture.shapes[`${scene} ${revision}`] ??= shapesText(all);
  const entry: Entry = {
    name,
    link,
    scene,
    ...(arena && { arena }),
    settings: differences(settings, fixture.base),
    strains: strains.map((st) => differences(st, fixture.baseStrain)),
    ...(revision > 0 && { revision }),
    ...(!same(origins, scene ? strains.map((_, i) => i) : []) && { origins }),
    ...(!same(shapes, scene ? fixture.shapes[`${scene} ${revision}`] : []) && { shapes }),
    ...(strokes.length > 0 && { strokes }),
  };
  if (!isDeepStrictEqual(expected(fixture, entry), JSON.parse(JSON.stringify(opened))))
    throw new Error(`"${name}" does not read back from the file.`);
  fixture.links.push(entry);
  console.log(`added ${name} (${link.length} characters)`);
}

/** The link of a scene as the page writes it right after the scene loads. */
async function addScene(p: Preset) {
  const state = await page();
  state.setScene(p);
  // Every load of a scene takes a new seed. A link here has a fixed one, so the same scene gives the same link.
  const { hash } = await encodeLink({ ...state.app.settings, seed: SEED }, state.currentDrawing());
  for (let k = 0; k <= presets.shapeRevision(p); k++)
    fixture.shapes[`${p.id} ${k}`] ??= shapesText(presets.shapesAt(p, k) ?? []);
  // The day here, as 2026-12-27.
  await add(`${p.id}, ${new Date().toLocaleDateString('sv-SE')}`, hash);
}

/** The first entries: a link of each older form, of every scene, and of scenes that a user changed. */
async function firstLinks() {
  // By the commit that made the form; the scenes whose links show it.
  const FORMS: [commit: string, ...scenes: string[]][] = [
    // Settings alone: no scene, no model, no step order.
    ['bc7d90c', 'three-strains', 'network', 'maze'],
    // Version 1: the first links that name their scene. No model, no step order. Every scene of that day.
    ['9c1f56a'],
    // With the model, still without a step order: the last such code.
    ['8e720bb', 'foraging-maze', 'maze', 'shortest-path', 'light'],
    // Version 2, with the step order and new foods in three scenes.
    ['494132c', 'shortest-path'],
    // Version 3. The scene Tokyo with light had 501 shapes for a day.
    ['dfafaf5', 'tokyo-light', 'light'],
    // The mark `rules` and the mean window.
    ['e3f5c30', 'coarsening'],
    // Version 4: the electrodes.
    ['83d5fc2', 'electrotaxis'],
    // Growth that reads light, before the slime.
    ['02c3772', 'snail-maze'],
    // With the slime, and with the new start scenes.
    ['3ae887a', 'three-networks'],
    ['ff85398', 'y-maze'],
    ['b71488f', 'crown'],
    // With the rules of agents that share cells.
    ['10a2cb4', 'closed-rim'],
    // The circuits with their first shapes.
    ['a6e8455', 'stair-light', 'two-of-three', 'one-plus-one', 'adds-0-to-3'],
  ];
  for (const [commit, ...scenes] of FORMS) {
    const dir = mkdtempSync(join(tmpdir(), 'old-links-'));
    const tar = execFileSync('git', ['archive', commit, 'src/model', 'src/engine'], { cwd: root, maxBuffer: 2 ** 28 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
    const old = await load<typeof presets>(join(dir, 'src/model/presets.ts'));
    const url = await load<{ encodeLink?: typeof encodeLink; encodeSettings: (s: Settings) => Promise<string> }>(
      join(dir, 'src/model/url.ts'),
    );
    const day = git('log', '-1', '--format=%as', commit);
    for (const p of old.PRESETS.filter(({ id }) => !scenes.length || scenes.includes(id))) {
      const settings = { ...p.settings(), seed: SEED };
      const revision = p.envHistory?.length ?? 0;
      // A circuit's list also has the light of the switches that are off, which the scene does not load.
      const all: EnvShape[] = (p.circuit ? old.shapesAt(p, revision) : p.env) ?? [];
      const loads = new Set((p.env ?? []).map((e) => JSON.stringify(e)));
      const shapes = all.map((e) => loads.has(JSON.stringify(e)));
      const drawing = { scene: p.id, revision, origins: settings.strains.map((_, i) => i), shapes, strokes: [] };
      const hash = url.encodeLink
        ? (await url.encodeLink(settings, drawing)).hash
        : `s=${await url.encodeSettings(settings)}`;
      await add(`${p.id}, ${day}, commit ${commit}`, hash);
    }
    rmSync(dir, { recursive: true });
  }

  for (const p of presets.PRESETS) await addScene(p);

  const changed = (name: string, settings: Settings, drawing?: Drawing) =>
    encodeLink(params.constrain(settings), drawing).then(({ hash, dropped }) => {
      if (dropped) throw new Error(`The drawing of "${name}" does not fit in a link.`);
      return add(name, hash);
    });
  const settingsOf = (id: string) => ({
    ...(presets.presetById(id)?.settings() ?? params.defaultSettings()),
    seed: SEED,
  });
  /** The drawing of a scene as it loads, but for the shapes `off`, with strokes after it. */
  const drawn = (id: string, strokes: EnvEdit[], off: number[] = [], origins?: number[]): Drawing => {
    const p = presets.presetById(id);
    const revision = p ? presets.shapeRevision(p) : 0;
    const shapes = ((p && presets.shapesAt(p, revision)) ?? []).map((_, i) => !off.includes(i));
    return { scene: id, revision, origins: origins ?? settingsOf(id).strains.map((_, i) => i), shapes, strokes };
  };
  /** Strokes of each kind: a dab, a drag from it, and one on another grid. */
  const strokes = (boundary: EnvEdit['boundary'], ...kinds: EnvEdit['kind'][]): EnvEdit[] =>
    kinds.flatMap((kind, i) => [
      { kind, from: [40 + 30 * i, 60], to: [40 + 30 * i, 60], radius: 6, grid: [384, 240], boundary },
      { kind, from: [40 + 30 * i, 60], to: [55.5 + 30 * i, 120.0625], radius: 6, grid: [384, 240], boundary },
      { kind, from: [700, 90 + 50 * i], to: [820.25, 90 + 50 * i], radius: 11.5, grid: [1536, 960], boundary },
    ]);
  /** Every number of a table off its default, on a value that its slider can have. */
  const moved = <K extends string>(table: Record<K, import('../../src/model/params').Spec>) =>
    Object.fromEntries(
      Object.entries<import('../../src/model/params').Spec>(table).map(([k, s]) => [
        k,
        params.snap(s.log ? s.min * (s.max / s.min) ** 0.37 : s.min + 0.37 * (s.max - s.min), s),
      ]),
    ) as Record<K, number>;

  await changed('no scene, the settings of the app', params.defaultSettings());
  await changed(
    'no scene, four strains and strokes',
    { ...settingsOf('siege'), seed: 4294967295, layout: 'sectors' },
    {
      ...drawn('', strokes('dish', 'food', 'wall')),
      origins: [],
    },
  );
  await changed(
    'three-networks, a food and a rival gone, a strain added',
    (() => {
      const s = settingsOf('three-networks');
      const [a, , c] = s.strains as [Strain, Strain, Strain];
      return { ...s, seed: 77, strains: [a, c, params.strainLike(a, 2)], style: 'paper' };
    })(),
    drawn('three-networks', strokes('dish', 'erase', 'food'), [0, 5], [0, 2, -1]),
  );
  await changed(
    'maze, every tool',
    { ...settingsOf('maze'), boundary: 'dish', lattice: [300, 200] },
    drawn('maze', strokes('box', 'erase', 'wall', 'food', 'light', 'anode', 'cathode', 'slime'), [2]),
  );
  await changed(
    'network, the model of Jones with a wide mean window',
    { ...settingsOf('network'), meanWindow: 5, stepOrder: 'sense-first', resolution: 768 },
    drawn('network', strokes('wrap', 'food', 'light')),
  );
  await changed(
    'foraging-maze, every number and every switch moved',
    {
      ...settingsOf('foraging-maze'),
      ...moved(params.globalSpec),
      ...{ lightShuts: true, flowEdges: 8, territory: true, coveredFood: true, stepOrder: 'move-first' },
      ...{ gelColor: 'strong', showScent: true, showTubes: false, showSlime: false, showFront: false },
    },
    drawn('foraging-maze', strokes('box', 'slime')),
  );
  await changed(
    'closed-rim, every number of two strains moved',
    (() => {
      const s = settingsOf('closed-rim');
      const st = {
        ...params.defaultStrain(0),
        ...moved(params.strainSpec),
        color: '#123abc',
        attraction: [1, -0.5, 0, 0],
      };
      return { ...s, strains: [st, { ...params.strainLike(st, 1), sensorAngle: 30 }] };
    })(),
    drawn('closed-rim', [], [], [0, -1]),
  );
  await changed('living-dish, the slime painted and a food gone', settingsOf('living-dish'), {
    ...drawn('living-dish', strokes('dish', 'slime', 'light'), [3]),
  });
  await changed('light, the scene cleared', settingsOf('light'), drawn('light', [], [0, 1, 2, 3, 4, 5, 6]));
  await changed('gate-or-and, the input y off', settingsOf('gate-or-and'), {
    ...drawn('gate-or-and', []),
    shapes: (await load<typeof import('../../src/model/gate')>('/src/model/gate.ts')).withInputs(
      drawn('gate-or-and', []).shapes,
      '10',
    ),
  });
  const circuits = await load<typeof import('../../src/model/circuits')>('/src/model/circuits.ts');
  const votes = circuits.circuitOf('two-of-three');
  await changed('two-of-three, other switches on', settingsOf('two-of-three'), {
    ...drawn('two-of-three', []),
    shapes: circuits.keptFor(votes, drawn('two-of-three', []).shapes, '110'),
  });
}

const before = fixture.links.length;
const named = process.argv.slice(2);
if (!held) await firstLinks();
else if (named.length)
  for (const id of named) {
    const p = presets.presetById(id);
    if (!p) throw new Error(`There is no scene "${id}".`);
    await addScene(p);
  }
else
  for (const p of presets.PRESETS)
    if (!fixture.links.some((l) => l.scene === p.id && (l.revision ?? 0) === presets.shapeRevision(p)))
      await addScene(p);

if (fixture.links.length > before) {
  const options = await resolveConfig(file);
  writeFileSync(file, await format(JSON.stringify(fixture), { ...options, filepath: file }));
}
console.log(`${FILE}: ${fixture.links.length - before} added, ${fixture.links.length} in all.`);
await server.close();
