// What the card Video says and does without an engine (ADR 0123).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Engine } from '../../engine/engine';
import type { Settings } from '../../model/params';

async function fresh() {
  vi.resetModules();
  const [card, state] = [await import('./state.svelte'), await import('../state.svelte')];
  return { ...card, ...state };
}
beforeEach(() => {
  vi.stubGlobal('location', { href: 'https://example.org/#s=1', search: '', hash: '', pathname: '/' });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('says why there is no export: no place on the disk, no encoder, or none for this size', async () => {
  const { film, noExport } = await fresh();
  expect(noExport()).toMatch(/^This browser cannot export\. Use Chrome or Edge/);
  vi.stubGlobal('showSaveFilePicker', () => undefined);
  expect(noExport()).toBeUndefined(); // the browser has not answered yet
  film.can = { uhd: false, hd: false, shorts: false, square: false };
  expect(noExport()).toMatch(/^This browser cannot export/);
  film.can = { uhd: false, hd: true, shorts: true, square: false };
  expect(noExport()).toBe('This computer cannot encode this size. Try Full HD.');
  film.size = 'hd';
  expect(noExport()).toBeUndefined();
});

it('names the file after the scene, the seed and the size, and says the length and the size of the film', async () => {
  const { app, film, fileName, loadPreset, planned } = await fresh();
  loadPreset('closed-rim');
  app.settings.seed = 12;
  expect(fileName()).toBe('physarum-closed-rim-seed12-2160p60.mp4');
  film.size = 'square';
  expect(fileName()).toBe('physarum-closed-rim-seed12-square-2160x2160p60.mp4');
  film.size = 'uhd';
  expect(planned()).toEqual({ film: '60 pictures per second, 3,600 steps', file: 'MP4, at most about 450 MB' });
  film.start = 'now';
  expect(planned().film).toBe('60 pictures per second, 3,598 steps');
});

it('gives a text for YouTube, with the credit of the map, and of the rails while they show', async () => {
  const { app, loadPreset, youTubeText } = await fresh();
  loadPreset('city-paris');
  app.settings.seed = 7;
  expect(youTubeText().split('\n')).toEqual([
    'Paris, a simulation of the slime mold Physarum polycephalum',
    'Source of the scene: After Tero et al. 2010',
    'Seed 7, 2 steps per picture, 60 pictures per second',
    'https://example.org/#s=1',
    'Map: © OpenStreetMap contributors (ODbL 1.0)',
  ]);
  app.rails = true;
  expect(youTubeText()).toContain('Map and rails: © OpenStreetMap contributors (ODbL 1.0)');
  // The walls of this one are no coast: only its rails come from OpenStreetMap.
  loadPreset('country-germany');
  expect(youTubeText()).toContain('\nRails: © OpenStreetMap contributors (ODbL 1.0)');
  app.rails = false;
  expect(youTubeText()).not.toContain('OpenStreetMap');
});

it('claims no slime mold for a look, and names its source', async () => {
  const { app, loadPreset, youTubeText } = await fresh();
  loadPreset('closed-rim');
  expect(youTubeText()).toMatch(/^Closed rim, made with a simulation inspired by the slime mold/);
  expect(youTubeText()).toContain('Source of the scene: made for this app\n');
  // It stays a look with one agent per cell, and with the rules of the joined model.
  app.settings.collisions = true;
  expect(youTubeText()).toContain('inspired by');
  Object.assign(app.settings, { collisions: false, flow: true, trailGrowth: 0.01 });
  expect(youTubeText()).toContain('inspired by');
  // Agents share cells in the joined model too, and there they are the model of the organism (ADR 0138).
  loadPreset('living-dish');
  expect(youTubeText()).toMatch(/^Living dish, a simulation of the slime mold/);
  app.settings.trailGrowth = 0;
  expect(youTubeText()).toContain('inspired by');
  loadPreset('dunes');
  expect(youTubeText()).toContain('Source of the scene: Fogleman 2020\n');
  app.settings.density /= 2;
  expect(youTubeText()).toContain('Source of the scene: Fogleman 2020, with changes\n');
});

// The source is a paper, and its authors did not choose the settings that the app made for another model (ADR 0144).
it('says when the app made the settings of the scene', async () => {
  const { app, loadPreset, youTubeText } = await fresh();
  loadPreset('spots', 'joined');
  const made = 'on the model Slime mold with settings that the app made';
  expect(youTubeText()).toContain(`Fig. 16 (top), ${made}\n`);
  app.settings.density /= 2;
  expect(youTubeText()).toContain(`, ${made}, with changes\n`);
});

it('starts with the speed of the scene, and keeps the steps that the user chose for it', async () => {
  const { closeVideo, film, loadPreset, openVideo } = await fresh();
  loadPreset('closed-rim'); // 60 steps per second
  openVideo();
  expect(film.steps).toBe(1);
  film.steps = 3;
  closeVideo();
  openVideo();
  expect(film.steps).toBe(3);
  closeVideo();
  loadPreset('tokyo'); // 120
  openVideo();
  expect(film.steps).toBe(2);
});

it('offers speeds in times of the scene, in whole steps per picture, and says what each one is', async () => {
  const { app, film, loadPreset, openVideo, speeds, STEPS } = await fresh();
  loadPreset('tokyo'); // 120 steps per second
  openVideo();
  const texts = () => speeds().map((s) => s.text);
  expect(texts().slice(0, 5)).toEqual([
    '0.5 × (1 step per picture)',
    '1 ×, as the scene (2 steps per picture)',
    '1.5 × (3 steps per picture)',
    '2 × (4 steps per picture)',
    '3 × (6 steps per picture)',
  ]);
  expect(texts().at(-1)).toBe('60 × (120 steps per picture)');
  // One step per picture is the slowest film. It is faster than a slow scene, and the text says so.
  app.settings.speed = 30;
  film.steps = 1;
  expect(texts()[0]).toBe('2 × (1 step per picture)');
  // The fastest scene keeps its speed too: before, a film showed it at half of it.
  app.settings.speed = 960;
  openVideo();
  expect(film.steps).toBe(16);
  expect(texts()).toContain('1 ×, as the scene (16 steps per picture)');
  expect(speeds().at(-1)?.steps).toBe(STEPS.max);
  // A choice from another speed stays in the list, once.
  film.steps = 7;
  expect(speeds().filter((s) => s.steps === 7)).toHaveLength(1);
});

it('takes music: a tune of the app with its credit, or files, and says which it cannot read', async () => {
  vi.stubGlobal('showSaveFilePicker', () => undefined);
  const { film, noExport } = await fresh();
  const { music, musicCredit, musicOf, takeFiles } = await import('./music.svelte');
  film.can = { uhd: true };
  film.canSound = true;
  expect(musicOf()).toBeUndefined();
  music.id = 'dark';
  music.tune = 3;
  expect(musicOf()).toBeDefined();
  expect(musicCredit()).toEqual(['Music: made by the app, dark, tune 3']);
  music.id = 'files';
  expect(musicCredit()).toEqual([]);
  expect(musicOf()).toBeUndefined();
  expect(noExport()).toBe('Choose a file for the music, or take other music.');
  const read = (file: Blob) =>
    file.size === 3
      ? Promise.resolve([new Float32Array(96_000), new Float32Array(96_000)] as const)
      : Promise.reject(new Error('made up'));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await takeFiles([new File(['abc'], 'a.mp3'), new File(['x'], 'b.txt')], read);
  expect(music.tracks.map((t) => [t.name, t.seconds])).toEqual([['a.mp3', 2]]);
  expect(music.said).toBe('The browser cannot read b.txt.');
  expect(noExport()).toBeUndefined();
  // A choice of which nothing can be read keeps the last one.
  await takeFiles([new File(['x'], 'c.txt')], read);
  expect(music.tracks).toHaveLength(1);
  const sound = await musicOf(read)?.read(10);
  expect(sound?.[0]).toHaveLength(10);
  // Without an encoder for sound the film has none, and nothing asks for a file.
  music.tracks = [];
  film.canSound = false;
  expect(noExport()).toBeUndefined();
});

/**
 * What the card asks of an engine. `most`: the most cells on the long side that it holds; `full`: with Full power;
 * `maxAgents`: the most agents that it runs.
 */
function anEngine(width: number, height: number, most = 4096, full = most, maxAgents = 2 ** 24) {
  const canvas = { width: 1920, height: 1080 };
  return {
    busy: false,
    backend: { maxAgents },
    sim: { width, height },
    canvas,
    view: { center: [0, 0], scale: Math.max(width / canvas.width, height / canvas.height) },
    untouched: true,
    stop: () => undefined,
    load: () => undefined,
    apply: () => Promise.resolve(),
    fit: (s: Settings, power = false) =>
      s.lattice && Math.max(...s.lattice) <= (power ? full : most) ? s : { ...s, lattice: null },
  };
}

it('offers a run that is sharp in the film, as large as the graphics card holds, and says why there is none', async () => {
  const { app, film, loadPreset, setEngine, setFullPower, shapeGrid, sharpGrid, sharpness } = await fresh();
  const use = (e: ReturnType<typeof anEngine>) => {
    setEngine(e as unknown as Engine);
  };
  loadPreset('closed-rim');
  use(anEngine(1536, 1536));
  expect(sharpness()).toBe('1,536 × 1,536 cells: soft in 4K. A finer grid grows another network.');
  expect(sharpGrid()).toEqual({ text: 'New run, sharp in 4K (3,072 × 1,728)', lattice: [3072, 1728] });
  shapeGrid(sharpGrid()?.lattice);
  expect([app.settings.lattice, app.gridPicked]).toEqual([[3072, 1728], true]);
  film.size = 'shorts';
  expect(sharpGrid()).toBeUndefined();

  film.size = 'uhd';
  use(anEngine(1536, 1536, 2048));
  expect(sharpGrid()?.text).toBe('New run, sharper in 4K (2,048 × 1,152)');
  use(anEngine(1536, 1536, 1536));
  expect(sharpGrid()).toBeUndefined();
  expect(sharpness()).toMatch(/holds no finer grid\.$/);
  // With the joined rules the engine gives a smaller lattice in place of one that does not fit (ADR 0143): that is no offer.
  use({ ...anEngine(1536, 1536), fit: (s: Settings) => ({ ...s, lattice: [1600, 904] }) });
  expect(sharpGrid()).toBeUndefined();

  // ADR 0124: Full power has more memory, and one cell for each pixel.
  use(anEngine(1536, 1536, 1536, 4096));
  expect(sharpGrid()).toBeUndefined();
  expect(sharpness()).toMatch(/Full power, under Scene, holds a sharp grid\.$/);
  use(anEngine(1536, 1536, 1536, 2048));
  expect(sharpness()).toMatch(/Full power, under Scene, holds a finer grid\.$/);
  use(anEngine(1536, 1536, 1536, 4096));
  setFullPower(true);
  expect(sharpGrid()).toEqual({ text: 'New run, sharpest in 4K (3,840 × 2,160)', lattice: [3840, 2160] });
  use(anEngine(3072, 1728, 1536, 4096));
  expect([sharpness(), sharpGrid()?.text]).toEqual([
    '3,072 × 1,728 cells: sharp in 4K',
    'New run, sharpest in 4K (3,840 × 2,160)',
  ]);
  use(anEngine(1536, 864, 1536, 3072));
  expect(sharpGrid()?.text).toBe('New run, sharp in 4K (3,072 × 1,728)');
  use(anEngine(3840, 2160, 1536, 4096));
  expect(sharpGrid()).toBeUndefined();
  setFullPower(false);

  // The check at the start found this computer slow. Only Full power goes above its grid.
  use(anEngine(1536, 1536, 2048, 4096));
  app.maxResolution = 1536;
  expect(sharpGrid()).toBeUndefined();
  expect(sharpness()).toMatch(/cells: soft in 4K\. Full power, under Scene, holds a sharp grid\.$/);
  app.maxResolution = 4096;
  // The button offers less than the switch would.
  expect(sharpGrid()?.lattice).toEqual([2048, 1152]);
  expect(sharpness()).toMatch(/grows another network\. Full power, under Scene, holds a sharp grid\.$/);
  use(anEngine(1536, 1536, 3072, 4096));
  expect(sharpness()).toMatch(/grows another network\.$/);

  // Sharp enough, but the user looks at a part of it.
  const near = anEngine(3072, 1728);
  use(near);
  expect(sharpness()).toBe('3,072 × 1,728 cells: sharp in 4K');
  near.view.scale /= 4;
  near.untouched = false;
  expect(sharpness()).toMatch(/The picture is zoomed in\.$/);

  loadPreset('tokyo');
  use(anEngine(1024, 1024));
  expect(sharpGrid()).toBeUndefined();
  expect(sharpness()).toBe('1,024 × 1,024 cells: soft in 4K. This scene has a fixed grid. Try Full HD.');
});

it('offers no grid whose agents would be cut, and says so', async () => {
  const { loadPreset, setEngine, setFullPower, sharpGrid, sharpness } = await fresh();
  const use = (e: ReturnType<typeof anEngine>) => {
    setEngine(e as unknown as Engine);
  };
  loadPreset('three-strains'); // 3 agents per cell
  setFullPower(true);
  use(anEngine(1536, 864));
  // 3,840 × 2,160 cells would ask for 24.9 million.
  expect(sharpGrid()).toEqual({ text: 'New run, sharp in 4K (3,072 × 1,728)', lattice: [3072, 1728] });
  use(anEngine(3072, 1728));
  expect([sharpGrid(), sharpness()]).toEqual([undefined, '3,072 × 1,728 cells: sharp in 4K']);
  setFullPower(false);
  use(anEngine(1536, 864, 4096, 4096, 2 ** 22)); // WebGL2
  expect(sharpGrid()).toBeUndefined();
  expect(sharpness()).toMatch(/A finer grid asks for more agents than the app runs\.$/);
  use(anEngine(1536, 864, 1536, 1536, 2 ** 22));
  expect(sharpness()).toMatch(/This graphics card holds no finer grid\.$/);
});

it('opens one dialog for two clicks, and says in its own words why there is no file', async () => {
  const { app, exportFilm, film, setEngine } = await fresh();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  setEngine(anEngine(256, 144) as unknown as Engine);
  film.can = { uhd: true };
  let answer: (err: Error) => void = () => undefined;
  const pick = vi.fn(() => new Promise((_, no) => (answer = no)));
  vi.stubGlobal('showSaveFilePicker', pick);
  app.hideUi = true;
  const first = exportFilm();
  expect([app.filming, app.hideUi]).toEqual([true, false]);
  await exportFilm();
  expect(pick).toHaveBeenCalledTimes(1);
  answer(new DOMException('closed', 'AbortError'));
  await first;
  expect([app.filming, film.said]).toEqual([false, undefined]);

  const second = exportFilm();
  answer(new DOMException('no', 'NotAllowedError'));
  await second;
  expect(film.said?.text).toMatch(/^The browser did not open the dialog/);

  const file = { createWritable: () => Promise.reject(new DOMException('no', 'NotAllowedError')) };
  vi.stubGlobal('showSaveFilePicker', () => Promise.resolve(file));
  await exportFilm();
  expect(film.said).toEqual({ text: expect.stringMatching(/^The browser cannot write to this file/) as string });
  expect(app.filming).toBe(false);
  vi.restoreAllMocks();
});

it('keeps the computer awake, and asks again after the tab was hidden', async () => {
  const { film, setEngine } = await fresh();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', page);
  const release = vi.fn(() => Promise.resolve());
  const request = vi.fn(() => Promise.resolve({ release }));
  vi.stubGlobal('navigator', { wakeLock: { request } });
  const sink = { write: () => Promise.resolve(), close: () => Promise.resolve() };
  vi.stubGlobal('showSaveFilePicker', () =>
    Promise.resolve({ createWritable: () => Promise.resolve(sink), remove: () => Promise.resolve() }),
  );
  film.can = { uhd: true };
  vi.stubGlobal(
    'VideoEncoder',
    class {
      state = 'unconfigured';
      configure() {
        this.state = 'closed';
      }
    },
  );
  // The film waits for this engine until the test lets it go, and fails then.
  let go: () => void = () => undefined;
  const prepared = () => new Promise<void>((done) => (go = done));
  const engine = { ...anEngine(256, 144), prepared, backend: { maxAgents: 1, lost: new Promise(() => undefined) } };
  setEngine(engine as unknown as Engine);
  const { exportFilm } = await import('./state.svelte');
  const made = exportFilm();
  await vi.waitFor(() => {
    expect(request).toHaveBeenCalledTimes(1);
  });
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(request).toHaveBeenCalledTimes(1);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => {
    expect(request).toHaveBeenCalledTimes(2);
  });
  go();
  await made;
  expect(release).toHaveBeenCalledTimes(1);
  page.dispatchEvent(new Event('visibilitychange'));
  expect(request).toHaveBeenCalledTimes(2);
  vi.restoreAllMocks();
});

it('keeps the grid once the card is open, and stays open while a film is made', async () => {
  const { app, closeVideo, hideControls, openVideo } = await fresh();
  openVideo();
  expect([app.video, app.gridPicked]).toEqual([true, true]);
  app.filming = true;
  closeVideo();
  hideControls();
  expect([app.video, app.hideUi]).toEqual([true, false]);
  app.filming = false;
  closeVideo();
  expect(app.video).toBe(false);
});

it('tells the time that is left from the work of the pictures, when the source knows it', async () => {
  const { exportTo, film } = await fresh();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal('navigator', {});
  vi.stubGlobal(
    'VideoEncoder',
    class {
      state = 'configured';
      encodeQueueSize = 0;
      configure = () => undefined;
      encode = () => undefined;
      flush = () => Promise.resolve();
      close = () => undefined;
    },
  );
  vi.stubGlobal(
    'VideoFrame',
    class {
      close = () => undefined;
    },
  );
  const sink = { write: () => Promise.resolve(), close: () => Promise.resolve() };
  vi.stubGlobal('showSaveFilePicker', () => Promise.resolve({ createWritable: () => Promise.resolve(sink) }));
  // 31 pictures of one second each, then 9 that take ten times as long.
  const cost = (i: number) => (i < 31 ? 1 : 10);
  let time = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => 1000 * time);
  const left: (number | undefined)[] = [];
  const source = {
    canvas: {} as HTMLCanvasElement,
    lost: new Promise(() => undefined),
    begin: () => Promise.resolve(),
    picture: (i: number) => {
      left.push(film.run?.left);
      time += cost(i);
      return Promise.resolve(true);
    },
    done: () => Promise.resolve(),
    end: () => undefined,
  };
  const subject = { name: 'a.mp4', youTube: '', size: 'hd', pictures: 40, fade: 'none', source: () => source } as const;
  const work = (n: number) => Array.from({ length: n }, (_, i) => cost(i)).reduce((a, b) => a + b, 0);
  await exportTo({ ...subject, work });
  expect([left[30], left[31], left[39]]).toEqual([undefined, 90, 10]);
  expect(film.run).toBeUndefined();
  // Without it every picture counts the same.
  left.length = 0;
  await exportTo(subject);
  expect(left[31]).toBe(9);
  vi.restoreAllMocks();
});
