import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CpuBackend } from '../engine/cpu-backend';
import { Engine } from '../engine/engine';
import type { EnvEdit } from '../engine/environment';
import { decodeLink, encodeLink } from '../model/url';
import { beforeMove } from '../model/before';
import { derive } from '../model/derive';
import { circuitOf, keptAtStart, keptFor, rowOf } from '../model/circuits';
import { constrain, defaultSettings, ruleSet, toJoined, type Boundary, type Settings } from '../model/params';
import { presetById, PRESETS, shapeRevision, shapesAt, type EnvShape } from '../model/presets';
import { gridOf } from './show/show';
import type { GridTuner } from './tune';

// A fresh module per test: the app state and the once-per-page-load notice live in the module.
async function fresh() {
  vi.resetModules();
  return import('./state.svelte');
}

/** An engine on the CPU, on a square canvas. */
const cpuEngine = (s: Settings, patch: Partial<CpuBackend> = {}) =>
  Engine.create(
    { width: 800, height: 800 } as HTMLCanvasElement,
    structuredClone(s),
    undefined,
    Object.assign(new CpuBackend(), patch),
  );

beforeEach(() => {
  vi.useFakeTimers(); // notices hide themselves after a few seconds
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// The switch of the rule of one agent per cell (ADR 0008, ADR 0063). With the rule, Agents per cell is the share of
// the cells that hold an agent: at 1 every cell is full, and no agent can move.
describe('the switch of the rule of one agent per cell', () => {
  it('gives a scene with several agents per cell Jones’ population, and says so', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('dunes');
    expect([app.settings.collisions, app.settings.density]).toEqual([false, 4]);
    setRule(true);
    expect([app.settings.collisions, app.settings.density, app.densityBeforeRule]).toEqual([true, 0.15, 4]);
    expect(app.notice).toContain('It changed from 4 to 0.15, Jones’ value');
  });

  it('puts the Agents per cell of before back when the rule goes off again', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('dunes');
    setRule(true);
    setRule(false);
    expect([app.settings.collisions, app.settings.density, app.densityBeforeRule]).toEqual([false, 4, undefined]);
  });

  it('keeps a share of the cells below 1, without a notice', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('dunes');
    app.settings.density = 0.5;
    setRule(true);
    expect([app.settings.collisions, app.settings.density, app.densityBeforeRule]).toEqual([true, 0.5, undefined]);
    expect(app.notice).toBe('');
    setRule(false);
    expect(app.settings.density).toBe(0.5);
  });

  it('keeps an Agents per cell that the user set while the rule was on', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('dunes');
    setRule(true);
    app.settings.density = 0.3;
    setRule(false);
    expect([app.settings.density, app.densityBeforeRule]).toEqual([0.3, undefined]);
  });

  it('forgets the Agents per cell of before when another scene loads', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('dunes');
    setRule(true);
    loadPreset('network');
    expect([app.settings.density, app.densityBeforeRule]).toEqual([0.15, undefined]);
    setRule(false);
    // The scene's own 0.15 stays: it is not the value that a switch set.
    expect(app.settings.density).toBe(0.15);
  });

  it('forgets the Agents per cell of before when a link opens', async () => {
    const { app, loadPreset, openLink, setRule } = await fresh();
    loadPreset('dunes');
    setRule(true);
    expect(app.densityBeforeRule).toBe(4);
    // A link with the rule and Jones' population: the value is the link's own.
    openLink({ settings: presetById('network')?.settings() ?? defaultSettings() });
    expect([app.settings.density, app.densityBeforeRule]).toEqual([0.15, undefined]);
    setRule(false);
    expect(app.settings.density).toBe(0.15);
  });

  it('does nothing when the rule is as asked already', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('network');
    const before = JSON.stringify(app.settings);
    setRule(true);
    expect([JSON.stringify(app.settings), app.notice]).toEqual([before, '']);
  });

  it('says what a scene made for the rule loses without it, and that growth is off', async () => {
    const { app, loadPreset, setRule } = await fresh();
    loadPreset('network');
    setRule(false);
    expect(app.notice).toContain('Without one agent per cell, agents pile up');
    expect(app.notice).not.toContain('Growth and shrinkage');
    loadPreset('foraging-maze', 'extended');
    expect(app.settings.growth).toBe(true);
    setRule(false);
    expect(app.notice).toContain('Without one agent per cell');
    expect(app.notice).toContain('Growth and shrinkage need one agent per cell, so they are off now.');
    // A scene without the rule that got it and growth from the user: only the notice of growth.
    loadPreset('dunes');
    setRule(true);
    app.settings.growth = true;
    setRule(false);
    expect(app.notice).toBe(
      'Growth and shrinkage need one agent per cell, so they are off now. Switch them on again after you tick the rule.',
    );
  });
});

// The switch of the rules of the growth front (ADR 0098): on, it also sets the levers of the Crown of veins, so that a
// colony grows faster and forms veins; off, it changes no lever. A scene keeps its own values.
describe('the switch of the rules of the growth front', () => {
  it('sets the levers of the Crown of veins when it turns the rules on', async () => {
    const { app, loadPreset, setRules } = await fresh();
    loadPreset('food-ring', 'extended');
    const s = app.settings;
    expect([s.territory, s.flowEdges, s.flowBase, s.frontFlux, s.flowStrength]).toEqual([false, 4, 0.02, 1, 2]);
    setRules(true);
    expect([s.territory, s.flowEdges, s.flowBase, s.frontFlux, s.flowStrength]).toEqual([true, 8, 0.002, 2, 8]);
  });

  it('keeps a Flow strength above 8', async () => {
    const { app, loadPreset, setRules } = await fresh();
    loadPreset('food-ring', 'extended');
    app.settings.flowStrength = 16;
    setRules(true);
    expect(app.settings.flowStrength).toBe(16);
  });

  it('changes no lever when it turns the rules off', async () => {
    const { app, loadPreset, setRules } = await fresh();
    loadPreset('y-maze', 'extended');
    const s = app.settings;
    Object.assign(s, { flowEdges: 4, flowBase: 0.05, frontFlux: 3, flowStrength: 1 });
    setRules(false);
    expect([s.territory, s.flowEdges, s.flowBase, s.frontFlux, s.flowStrength]).toEqual([false, 4, 0.05, 3, 1]);
  });

  it('changes nothing when the rules are as asked already', async () => {
    const { app, loadPreset, setRules } = await fresh();
    loadPreset('y-maze', 'extended');
    const before = JSON.stringify(app.settings);
    expect(app.settings.territory).toBe(true);
    setRules(true);
    expect(JSON.stringify(app.settings)).toBe(before);
  });
});

describe('the current scene', () => {
  it('is the loaded preset, unchanged until a model parameter changes', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('network');
    expect(app.scene).toBe('network');
    expect(sceneChanged()).toBe(false);
    app.settings.seed = 42;
    app.settings.style = 'paper';
    expect(sceneChanged()).toBe(false);
    const a = app.settings.strains[0];
    if (!a) throw new Error('no strain');
    a.sensorAngle = 30;
    expect(sceneChanged()).toBe(true);
    loadPreset('network');
    expect(sceneChanged()).toBe(false);
  });

  // The scent view is the user's, not the scene's (ADR 0009, amendment 2026-11-11): it survives a new scene, so two
  // scenes compare, and it is no change to a scene.
  it('keeps the scent view on a new scene, and does not count it as a change', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('network');
    app.settings.showScent = true;
    expect(sceneChanged()).toBe(false);
    loadPreset('light');
    expect(app.settings.showScent).toBe(true);
    expect(app.sceneBase?.showScent).toBe(true);
    expect(sceneChanged()).toBe(false);
    app.settings.showScent = false;
    loadPreset('maze');
    expect(app.settings.showScent).toBe(false);
  });

  // So is the colour of the gel (ADR 0009, amendment 2026-11-14): the style is the scene's, the colour of its gel is
  // the user's.
  it('keeps the colour of the gel on a new scene, and does not count it as a change', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('network');
    expect(app.settings.gelColor).toBe('mild');
    app.settings.gelColor = 'strong';
    expect(sceneChanged()).toBe(false);
    loadPreset('maze');
    expect(app.settings.gelColor).toBe('strong');
    expect(app.sceneBase?.gelColor).toBe('strong');
    expect(sceneChanged()).toBe(false);
  });

  // So is the picture of the tubes (ADR 0034): a switch of the view, not of a scene.
  it('keeps the picture of the tubes on a new scene, and does not count it as a change', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('crown');
    expect(app.settings.showTubes).toBe(true);
    app.settings.showTubes = false;
    expect(sceneChanged()).toBe(false);
    loadPreset('two-networks');
    expect(app.settings.showTubes).toBe(false);
    expect(app.sceneBase?.showTubes).toBe(false);
    expect(sceneChanged()).toBe(false);
    app.settings.showTubes = true;
    loadPreset('crown');
    expect(app.settings.showTubes).toBe(true);
  });

  // So is the film of the slime (ADR 0055, decision 8).
  it('keeps the film of the slime on a new scene, and does not count it as a change', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('crown');
    expect(app.settings.showSlime).toBe(true);
    app.settings.showSlime = false;
    expect(sceneChanged()).toBe(false);
    loadPreset('two-networks');
    expect(app.settings.showSlime).toBe(false);
    expect(app.sceneBase?.showSlime).toBe(false);
    expect(sceneChanged()).toBe(false);
    app.settings.showSlime = true;
    loadPreset('crown');
    expect(app.settings.showSlime).toBe(true);
  });

  it('does not count a grid the device lowered as a change', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('three-strains');
    app.maxResolution = 768; // as the startup check or the memory fit set it
    app.settings.resolution = 768;
    expect(sceneChanged()).toBe(false);
    app.settings.resolution = 512; // the user's choice
    expect(sceneChanged()).toBe(true);
  });

  // ADR 0026: a scene of Jones runs on the lattice of its figure. Another grid is the user's choice: the scene changed,
  // and the panel names the lattice with a way back (latticeLeft(), useSceneLattice()).
  it('counts another grid of a scene of Jones as a change, and its way back restores the lattice', async () => {
    const { app, latticeLeft, latticeValue, loadPreset, pickGrid, sceneChanged, useSceneLattice } = await fresh();
    loadPreset('shrinking', 'jones');
    expect(app.settings.lattice).toEqual([300, 300]);
    expect([sceneChanged(), latticeLeft()]).toEqual([false, undefined]);
    // On its lattice the resolution sets nothing: no change.
    app.settings.resolution = 1024;
    expect(sceneChanged()).toBe(false);
    // A grid shaped like the screen is a change, also at the scene's own resolution.
    pickGrid('512');
    expect([sceneChanged(), latticeLeft()]).toEqual([true, [300, 300]]);
    pickGrid('768');
    expect([app.settings.lattice, app.settings.resolution, app.gridPicked]).toEqual([null, 768, true]);
    expect([sceneChanged(), latticeLeft()]).toEqual([true, [300, 300]]);
    // Another change stays when the lattice comes back.
    app.settings.foodStrength = 0.1;
    useSceneLattice();
    expect(app.settings.lattice).toEqual([300, 300]);
    expect(latticeLeft()).toBeUndefined();
    expect(sceneChanged()).toBe(true);
    app.settings.foodStrength = 0.05;
    expect(sceneChanged()).toBe(false);
    // The grid choice takes the lattice's own value too, and ignores what it does not know.
    pickGrid('512');
    pickGrid(latticeValue([300, 300]));
    expect([app.settings.lattice, sceneChanged()]).toEqual([[300, 300], false]);
    pickGrid('evil');
    pickGrid('0');
    expect([app.settings.lattice, app.settings.resolution]).toEqual([[300, 300], 512]);
    // This scene has no lattice, so no hint and nothing to restore.
    loadPreset('dunes');
    pickGrid('256');
    useSceneLattice();
    expect([app.settings.lattice, latticeLeft(), sceneChanged()]).toEqual([null, undefined, true]);
  });

  it('gives a slime circuit a Supply reach that fits its grid, and keeps one that the user has set (ADR 0132)', async () => {
    const { app, latticeValue, loadPreset, pickGrid, sceneChanged, useSceneLattice } = await fresh();
    loadPreset('stair-light');
    const reach = () => app.settings.supplyReach;
    expect([app.settings.lattice, reach()]).toEqual([[270, 100], 900]);
    // 1,024 cells on the long side are 3.8 times as many as 270.
    pickGrid('1024');
    expect(reach()).toBe(3450);
    // The end of the slider.
    pickGrid('2048');
    expect(reach()).toBe(6000);
    useSceneLattice();
    expect([reach(), sceneChanged()]).toEqual([900, false]);
    pickGrid('512');
    pickGrid(latticeValue([270, 100]));
    expect([reach(), sceneChanged()]).toEqual([900, false]);
    app.settings.supplyReach = 1500;
    pickGrid('1024');
    expect(reach()).toBe(1500);
    // A scene without a Supply reach gets none.
    loadPreset('crown');
    pickGrid('1024');
    expect(reach()).toBe(0);
  });

  it('opens Living dish without the film of the slime and the drawn tubes, and gives the next scene the view of the user (ADR 0133)', async () => {
    const { app, loadPreset, keepScene, returnTo } = await fresh();
    const view = () => [app.settings.showTubes, app.settings.showSlime];
    loadPreset('crown');
    expect(view()).toEqual([true, true]);
    loadPreset('living-dish');
    expect(view()).toEqual([false, false]);
    loadPreset('living-dish');
    loadPreset('crown');
    expect(view()).toEqual([true, true]);
    // A view that the user turned off stays off after the scene, also when it was on there for a while.
    app.settings.showSlime = false;
    loadPreset('living-dish');
    loadPreset('crown');
    expect(view()).toEqual([true, false]);
    loadPreset('living-dish');
    app.settings.showSlime = true;
    loadPreset('crown');
    expect(view()).toEqual([true, true]);
    // The way back takes the view of now too, not the one of then.
    app.settings.showTubes = false;
    const visit = keepScene();
    loadPreset('living-dish');
    app.settings.showTubes = true;
    void returnTo(visit);
    expect(view()).toEqual([true, true]);
    // The way back to Living dish keeps what the user turned on there, and a new start of the scene does not.
    loadPreset('living-dish');
    app.settings.showSlime = true;
    const dish = keepScene();
    loadPreset('crown');
    void returnTo(dish);
    expect(view()).toEqual([false, true]);
    loadPreset('living-dish');
    expect(view()).toEqual([false, false]);
  });

  it('fits the Supply reach of Living dish to its grid too (ADR 0133)', async () => {
    const { app, loadPreset, pickGrid, sceneChanged, useSceneLattice } = await fresh();
    loadPreset('living-dish');
    const reach = () => app.settings.supplyReach;
    expect([app.settings.lattice, reach()]).toEqual([[896, 896], 2200]);
    pickGrid('2048');
    expect(reach()).toBe(5050); // 2,200 · 2,048 / 896 = 5,029, up to the next step of the slider
    pickGrid('512');
    expect(reach()).toBe(1300);
    useSceneLattice();
    expect([reach(), sceneChanged()]).toEqual([2200, false]);
    // The ways of the Corn maze are longer than its grid, and so is its reach (ADR 0147).
    loadPreset('corn-maze');
    expect([app.settings.lattice, reach()]).toEqual([[960, 640], 4450]);
    pickGrid('512');
    expect(reach()).toBe(2400); // 4,450 · 512 / 960 = 2,373
    pickGrid('2048');
    expect(reach()).toBe(6000); // the end of the slider
    useSceneLattice();
    expect([reach(), sceneChanged()]).toEqual([4450, false]);
  });

  it('opens an old link of a scene of Jones as it was made, on the grid shaped like the screen', async () => {
    const { app, latticeLeft, linkUnchanged, loadPreset, openLink, sceneChanged, useSceneLattice } = await fresh();
    const old = { ...beforeMove('steiner').settings(), lattice: null, resolution: 256 };
    const link = await decodeLink(
      (
        await encodeLink(old, {
          scene: 'steiner',
          revision: 0,
          origins: [0],
          shapes: [true, true, true, true],
          strokes: [],
        })
      ).hash,
    );
    if (!link) throw new Error('no link');
    openLink(link);
    expect([app.scene, app.settings.lattice, app.settings.resolution]).toEqual(['steiner', null, 256]);
    expect([sceneChanged(), latticeLeft()]).toEqual([true, [200, 200]]);
    // The receiver changed nothing: the card says that the link changes the scene, until the receiver changes it.
    expect(linkUnchanged()).toBe(true);
    app.settings.density = 0.03;
    expect(linkUnchanged()).toBe(false);
    app.settings.density = 0.02;
    expect(linkUnchanged()).toBe(true);
    // The way back is no change made by the link. The link holds revision 0 of the foods (ADR 0027). In the version of
    // before that is no change, and the scene of today has its foods of Fig. 19.
    useSceneLattice();
    expect([sceneChanged(), linkUnchanged(), app.sceneRevision, app.sceneVersion]).toEqual([false, false, 0, 'jones']);
    loadPreset('steiner');
    expect(app.linkBase).toBeUndefined();
    expect([sceneChanged(), app.sceneRevision, app.settings.lattice]).toEqual([false, 1, [416, 416]]);
  });

  // ADR 0026: the scene's own lattice is no pick of a grid size, so the startup check goes on for later scenes.
  it('stops the startup check for a picked grid size, not for the scene’s own lattice', async () => {
    const { app, loadPreset, pickGrid, useSceneLattice } = await fresh();
    loadPreset('wound');
    pickGrid('300x300');
    expect(app.gridPicked).toBe(false);
    app.settings.lattice = null;
    useSceneLattice();
    expect([app.settings.lattice, app.gridPicked]).toEqual([[300, 300], false]);
    pickGrid('512');
    expect(app.gridPicked).toBe(true);
    app.gridPicked = false;
    pickGrid('640x480');
    expect([app.settings.lattice, app.gridPicked]).toEqual([[640, 480], true]);
  });

  // ADR 0026: what the app does when the engine cannot hold a grid (Engine.onAdjust).
  it('drops a lattice the device cannot hold, and counts the scene’s own lattice as no change', async () => {
    const { app, deviceAdjusted, latticeLeft, loadPreset, sceneChanged } = await fresh();
    loadPreset('wound');
    deviceAdjusted('no room', 256, [300, 300]);
    expect([app.settings.lattice, app.settings.resolution, app.maxResolution]).toEqual([null, 256, 4096]);
    expect([app.lostLattice, sceneChanged(), latticeLeft(), app.notice]).toEqual([
      [300, 300],
      false,
      undefined,
      'no room',
    ]);
    // A new load tries the lattice again.
    loadPreset('wound');
    expect([app.settings.lattice, app.lostLattice]).toEqual([[300, 300], null]);
    // A lattice from a link that the device cannot hold: the scene's own lattice stays the way back.
    app.settings.lattice = [3000, 3000];
    deviceAdjusted('no room', 512, [3000, 3000]);
    expect([app.settings.lattice, app.lostLattice, sceneChanged(), latticeLeft()]).toEqual([
      null,
      null,
      true,
      [300, 300],
    ]);
    // A scene chosen meanwhile keeps its lattice.
    loadPreset('network');
    deviceAdjusted('no room', 256, [300, 300]);
    expect(app.settings.lattice).toEqual([200, 200]);
    // A grid shaped like the screen: the device's largest grid caps it and later scenes.
    loadPreset('three-strains');
    deviceAdjusted('lowered', 768);
    expect([app.settings.resolution, app.maxResolution, sceneChanged()]).toEqual([768, 768, false]);
  });

  // ADR 0143: with the joined rules the grid keeps the shape of the scene, and the Supply reach follows it.
  it('takes a smaller lattice of the same shape with the joined rules, and counts it as no change', async () => {
    const {
      app,
      currentDrawing,
      deviceAdjusted,
      latticeLeft,
      linkUnchanged,
      loadPreset,
      openLink,
      pickGrid,
      sceneChanged,
      setFullPower,
    } = await fresh();
    const now = () => [app.settings.lattice, app.settings.supplyReach, app.lostLattice, sceneChanged(), latticeLeft()];
    const whole = [[896, 896], 2200, null, false, undefined];
    loadPreset('living-dish');
    deviceAdjusted('no room', 1024, [896, 896], [800, 800]);
    // 2,200 · 800 / 896 = 1,964, up to the next step of the slider.
    expect(now()).toEqual([[800, 800], 2000, [896, 896], false, undefined]);
    expect(app.settings.resolution).toBe(presetById('living-dish')?.settings().resolution);
    expect(app.maxResolution).toBe(4096);
    // The card ran out of memory after that: the way back is the first grid.
    deviceAdjusted('still no room', 1024, [800, 800], [688, 688]);
    expect(now()).toEqual([[688, 688], 1700, [896, 896], false, undefined]);
    setFullPower(true);
    expect(now()).toEqual(whole);
    setFullPower(false);

    // Below 256 cells a grid shaped like the screen runs, and the reach follows that one too.
    deviceAdjusted('no room', 256, [896, 896]);
    expect(now()).toEqual([null, 650, [896, 896], false, undefined]);
    setFullPower(true);
    expect(now()).toEqual(whole);
    setFullPower(false);

    // A grid that the user picks is a change, and the way back is the lattice that runs here.
    deviceAdjusted('no room', 1024, [896, 896], [800, 800]);
    pickGrid('512');
    expect(now()).toEqual([null, 1300, [896, 896], true, [800, 800]]);

    // A reach that the user or a link set stays.
    const settings = { ...(presetById('living-dish')?.settings() ?? defaultSettings()), supplyReach: 500 };
    const link = await decodeLink((await encodeLink(settings, currentDrawing())).hash);
    if (!link) throw new Error('no link');
    openLink(link);
    deviceAdjusted('no room', 1024, [896, 896], [800, 800]);
    expect([app.settings.lattice, app.settings.supplyReach, linkUnchanged()]).toEqual([[800, 800], 500, true]);
    setFullPower(true);
    expect([app.settings.lattice, app.settings.supplyReach, linkUnchanged()]).toEqual([[896, 896], 500, true]);
  });

  it('gives a scene on Slime mold, which is not its own model, the reach of its smaller lattice', async () => {
    const { app, deviceAdjusted, loadPreset, sceneChanged, setModel } = await fresh();
    loadPreset('siege');
    setModel('joined');
    expect([app.settings.lattice, app.settings.supplyReach]).toEqual([[704, 704], 1750]);
    deviceAdjusted('no room', 1024, [704, 704], [600, 600]);
    expect([app.settings.lattice, app.settings.supplyReach, sceneChanged()]).toEqual([[600, 600], 1500, false]);
  });

  // The engine and the app together: one notice, and the engine runs what the app shows.
  it('runs the lattice of the engine, and gives the whole one back with Full power', async () => {
    const { app, deviceAdjusted, loadPreset, sceneChanged, setEngine, setFullPower, startScene } = await fresh();
    vi.stubGlobal('navigator', { deviceMemory: 2 });
    loadPreset('living-dish');
    const engine = await cpuEngine(app.settings);
    engine.onAdjust = deviceAdjusted;
    setEngine(engine);
    await startScene(engine);
    expect(app.notice.replaceAll('\u00a0', ' ')).toBe(
      'Without Full power the app cannot hold a lattice of 896 × 896 cells. The scene runs on 800 × 800 cells. The switch is under Scene.',
    );
    expect([engine.sim.width, app.settings.lattice, app.settings.supplyReach]).toEqual([800, [800, 800], 2000]);
    await engine.apply(structuredClone(app.settings));
    expect([engine.settings.supplyReach, sceneChanged()]).toEqual([2000, false]);
    setFullPower(true);
    expect([app.settings.lattice, app.settings.supplyReach, sceneChanged()]).toEqual([[896, 896], 2200, false]);
    await engine.apply(structuredClone(app.settings));
    expect(engine.sim.width).toBe(896);
    // Off again: the engine finds the lattice that fits.
    setFullPower(false);
    await engine.apply(structuredClone(app.settings));
    expect([engine.sim.width, app.settings.lattice, app.settings.supplyReach]).toEqual([800, [800, 800], 2000]);
    setEngine(undefined);
  });

  // ADR 0026: the startup check never lowers the scene's own lattice and counts none of its time; a larger lattice from
  // a link counts as the grid shaped like the screen with at least its cells, and goes.
  it('lowers a link’s lattice but never the scene’s own in the startup check', async () => {
    const { app, autoTune, loadPreset } = await fresh();
    const { GridTuner } = await import('./tune');
    /** An engine that runs `fps` frames and half the steps the speed asks for: too slow for the check. */
    const slow = (fps: number) => {
      const e = {
        settings: app.settings,
        canvas: { width: 1280, height: 720 },
        busy: false,
        restarts: 0,
        frames: 0,
        sim: { step: 0 },
        budget: { requested: 0, idleFrames: 0, idleMs: 0 },
      };
      return (tuner: InstanceType<typeof GridTuner>, ms: number) => {
        for (let t = 0; t < ms; t += 500) {
          e.settings = app.settings;
          e.frames += fps / 2;
          e.sim.step += 30;
          e.budget.requested += 60;
          autoTune(tuner, e as unknown as Parameters<typeof autoTune>[1], t, true);
        }
      };
    };
    loadPreset('wound');
    let tuner = new GridTuner();
    slow(10)(tuner, 20_000);
    expect([app.settings.lattice, tuner.running, app.notice]).toEqual([[300, 300], true, '']);
    // A link's lattice of 2048 × 2048 cells (4.2 million): it counts as 3072 on 16:9 and goes to 2048 × 1152.
    app.settings.lattice = [2048, 2048];
    tuner = new GridTuner();
    slow(10)(tuner, 4000);
    expect([app.settings.lattice, app.settings.resolution, app.maxResolution]).toEqual([null, 2048, 2048]);
    expect(app.notice).toMatch(/^Lowered the grid to 2048 cells/);
  });

  it('keeps the rule off without the backend feature, and says so once per page load', async () => {
    const { app, loadPreset, ruleUnavailable, sceneChanged } = await fresh();
    loadPreset('three-strains'); // made without the rule: no notice
    ruleUnavailable();
    expect(app.notice).toBe('');
    loadPreset('spots');
    expect(app.settings.collisions).toBe(false);
    expect(sceneChanged()).toBe(false);
    expect(app.notice).toMatch(/cannot run one agent per cell/);
    app.notice = '';
    loadPreset('network');
    expect(app.settings.collisions).toBe(false);
    expect(app.notice).toBe('');
  });

  it('gives the notice for a scene chosen before the engine found the rule missing', async () => {
    const { app, loadPreset, ruleUnavailable, sceneChanged } = await fresh();
    loadPreset('crown'); // the panel works while the engine starts
    expect(app.settings.collisions).toBe(true);
    ruleUnavailable();
    expect(app.settings.collisions).toBe(false);
    expect(sceneChanged()).toBe(false);
    expect(app.notice).toMatch(/cannot run one agent per cell/);
  });

  // The rules of shared cells rest behind the rule. Here they would act for the first time (ADR 0109).
  it('drops the resting rules of shared cells of a link with the rule, and that is no change of the link', async () => {
    const { app, linkUnchanged, openLink, ruleUnavailable } = await fresh();
    const s = defaultSettings();
    for (const st of s.strains) Object.assign(st, { crowdLimit: 16, stepAdd: 4 });
    openLink({ settings: { ...structuredClone(s), collisions: true } });
    ruleUnavailable();
    expect(app.settings.collisions).toBe(false);
    expect(app.settings.strains.map((st) => [st.crowdLimit, st.stepAdd])).toEqual(s.strains.map(() => [0, 0]));
    expect(linkUnchanged()).toBe(true);
    // The agents of this link shared their cells already, so its rules act here as they did there.
    const { app: other, openLink: open, ruleUnavailable: missing } = await fresh();
    open({ settings: structuredClone(s) });
    missing();
    expect(other.settings.strains.map((st) => [st.crowdLimit, st.stepAdd])).toEqual(s.strains.map(() => [16, 4]));
  });

  it('points the inoculate tool at a strain the new scene has', async () => {
    const { app, loadPreset } = await fresh();
    loadPreset('dot-grid');
    app.strain = 2;
    loadPreset('network');
    expect(app.strain).toBe(0);
    loadPreset('three-strains');
    app.strain = 1;
    loadPreset('two-strains');
    expect(app.strain).toBe(1);
  });
});

// The owner: painting counts too. The card offers Reload scene when the food, light or walls are not the scene's.
describe('food, light and walls of the scene', () => {
  it('count as a change once they differ from the scene, and not once the sweep took a stroke back', async () => {
    const { app, clearEnvironment, loadPreset, sceneChanged, setEngine, startScene } = await fresh();
    loadPreset('maze');
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    expect(sceneChanged()).toBe(false);
    engine.paint({ kind: 'food', from: [100, 100], to: [100, 100], radius: 5 });
    expect(sceneChanged()).toBe(true);
    // Erased completely: the sweep deletes the food and the erase, and the list is the scene's again.
    engine.paint({ kind: 'erase', from: [100, 100], to: [100, 100], radius: 10 });
    expect(sceneChanged()).toBe(false);
    // Over a wall of the maze: the wall goes, and so does the scene.
    engine.paint({ kind: 'erase', from: [192, 0], to: [192, 345], radius: 18 });
    expect(sceneChanged()).toBe(true);
    loadPreset('maze');
    expect(sceneChanged()).toBe(false);
    clearEnvironment();
    expect(sceneChanged()).toBe(true);
    loadPreset('three-strains');
    clearEnvironment(); // nothing to clear
    expect(sceneChanged()).toBe(false);
    setEngine(undefined);
  });

  it('count a Clear before the engine exists as a change of a scene with shapes, until a preset loads', async () => {
    const { app, clearEnvironment, loadPreset, sceneChanged, setEngine, startScene } = await fresh();
    loadPreset('three-strains');
    clearEnvironment();
    expect(sceneChanged()).toBe(false);
    loadPreset('maze');
    clearEnvironment();
    expect(sceneChanged()).toBe(true);
    // The engine then starts without the shapes, and says so too.
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    expect(engine.matches([], 'box')).toBe(true);
    expect(sceneChanged()).toBe(true);
    loadPreset('maze');
    expect(sceneChanged()).toBe(false);
    setEngine(undefined);
  });
});

describe('the scene flag', () => {
  // loadPreset resets it: a scene chosen after a Clear before the engine exists is that scene unchanged (mutant ST1 of
  // the review of ADR 0019).
  it('is clear for a preset chosen after a Clear before the engine exists', async () => {
    const { clearEnvironment, loadPreset, sceneChanged } = await fresh();
    loadPreset('maze');
    clearEnvironment();
    expect(sceneChanged()).toBe(true);
    loadPreset('steiner');
    expect(sceneChanged()).toBe(false);
  });

  // The list is judged in the scene's own arena, not the one on screen (mutant ST3).
  it('is clear after a stroke and its erase in another arena, back in the scene arena', async () => {
    const { app, loadPreset, sceneChanged, setEngine, startScene } = await fresh();
    loadPreset('steiner'); // a dish scene
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    app.settings.boundary = 'box';
    await engine.apply(structuredClone(app.settings));
    engine.paint({ kind: 'food', from: [20, 20], to: [20, 20], radius: 4 });
    expect(sceneChanged()).toBe(true);
    engine.paint({ kind: 'erase', from: [20, 20], to: [20, 20], radius: 9 });
    app.settings.boundary = 'dish';
    await engine.apply(structuredClone(app.settings));
    expect(sceneChanged()).toBe(false);
    setEngine(undefined);
  });
});

describe('adding and removing strains', () => {
  it('keeps the scene index of every strain, so each keeps its role', async () => {
    const { app, addStrain, loadPreset, removeStrain } = await fresh();
    loadPreset('dot-grid');
    expect(app.strainOrigin).toEqual([0, 1, 2]);
    removeStrain(0);
    expect(app.strainOrigin).toEqual([1, 2]);
    addStrain();
    expect(app.settings.strains).toHaveLength(3);
    expect(app.strainOrigin).toEqual([1, 2, -1]);
    loadPreset('dot-grid');
    expect(app.strainOrigin).toEqual([0, 1, 2]);
  });

  it('keeps the inoculate tool on its strain when an earlier one goes', async () => {
    const { app, loadPreset, removeStrain } = await fresh();
    loadPreset('dot-grid');
    const c = app.settings.strains[2]?.color;
    app.strain = 2;
    removeStrain(0);
    expect(app.strain).toBe(1);
    expect(app.settings.strains[app.strain]?.color).toBe(c);
    removeStrain(1); // the selected strain itself
    expect(app.strain).toBe(0);
  });

  it('counts adding a strain as a change, and removing it again as none', async () => {
    const { app, addStrain, loadPreset, removeStrain, sceneChanged } = await fresh();
    for (const id of ['three-strains', 'two-strains', 'cyclones', 'network']) {
      loadPreset(id);
      addStrain();
      expect(sceneChanged(), id).toBe(true);
      removeStrain(app.settings.strains.length - 1);
      expect(sceneChanged(), id).toBe(false);
    }
  });
});

// ADR 0118. Without an engine the grid counts as square: Closed rim has a lattice of 1536 × 1536 cells.
describe('presets of single strains', () => {
  const weights = (s: Settings) => s.strains.map((st) => st.attraction.slice(0, s.strains.length));
  const LODGER = 'Lodger: it lives in the holes of the others, and they do not notice it.';
  /** The page opens its own address again: a link. */
  const reload = async ({ app, currentDrawing, openLink }: Awaited<ReturnType<typeof fresh>>) => {
    const link = await decodeLink((await encodeLink(structuredClone(app.settings), currentDrawing())).hash);
    if (!link) throw new Error('no link');
    openLink(link);
  };

  it('adds a strain with its agents, the level of strain A and the weights of the tested pair', async () => {
    const { addStrain, app, loadPreset } = await fresh();
    loadPreset('closed-rim');
    const a = structuredClone(app.settings.strains[0]);
    addStrain('wild-scouts');
    const [first, second] = app.settings.strains;
    expect(app.settings.density).toBe(1.5); // 1.2 + 0.3
    expect([first?.share, second?.share]).toEqual([1, 0.25]);
    expect({ ...first, attraction: a?.attraction }).toEqual(a);
    expect(weights(app.settings)).toEqual([
      [1, 0],
      [-1.5, 1],
    ]);
    expect(second).toMatchObject({ sensorOffset: 8, crowdLimit: 8, deposit: 12.5 }); // 37 / 3
    expect(app.notice).toBe(
      'Strain B is Wild scouts. Lodger: it lives in the holes of the others, and they do not notice it.',
    );
    expect(app.strainOrigin).toEqual([0, -1]);
  });

  it('takes the agents away again with the strain, and leaves the scene as it was', async () => {
    const { addStrain, app, loadPreset, removeStrain, sceneChanged } = await fresh();
    for (const [id, preset] of [
      ['closed-rim', 'cables'],
      ['two-strains', 'soft-net'],
      ['dot-grid', 'whirls'],
      ['siege', 'coral'],
      ['rival-networks', 'islands'],
    ] as const) {
      loadPreset(id);
      if (id === 'siege') removeStrain(3);
      const before = structuredClone(app.settings);
      addStrain(preset);
      expect(app.settings.strains, id).toHaveLength(before.strains.length + 1);
      removeStrain(before.strains.length);
      expect(app.settings, id).toEqual({ ...before, strains: app.settings.strains });
      expect(
        app.settings.strains.map((st) => st.share),
        id,
      ).toEqual(before.strains.map((st) => st.share));
      if (id !== 'siege') expect(sceneChanged(), id).toBe(false);
    }
  });

  it('cuts all strains by one factor at the limit, says so, and gives the agents back', async () => {
    const { addStrain, app, loadPreset, removeStrain } = await fresh();
    loadPreset('closed-rim');
    addStrain('cables'); // 1.2 + 2 of at most 2^22 / 1536²
    expect(app.settings.density).toBe(1.77);
    expect(app.settings.strains.map((st) => st.share)).toEqual([0.6, 1]);
    expect(app.notice).toContain('every strain gets 55 % of its agents.');
    addStrain('wild-scouts'); // the wants count, not what the cut left: 1.2, 2 and 0.3
    expect(app.settings.strains.map((st) => st.share)).toEqual([0.6, 1, 0.15]);
    removeStrain(1);
    expect(app.settings.density).toBe(1.5);
    expect(app.settings.strains.map((st) => st.share)).toEqual([1, 0.25]);
    // After a change by hand the agents of now count.
    app.settings.density = 1;
    removeStrain(1);
    expect([app.settings.density, app.settings.strains[0]?.share]).toEqual([0.8, 1]);
  });

  it('never cuts a scene that runs more agents than the limit', async () => {
    const { addStrain, app, loadPreset } = await fresh();
    loadPreset('cyclones'); // 8 agents per cell; the limit on 1024 × 1024 cells is 4
    addStrain('whirls');
    expect(app.settings.density).toBe(8);
  });

  it('stays below the limit of one agent per cell', async () => {
    const { addStrain, app, loadPreset, setModel } = await fresh();
    loadPreset('network');
    setModel('extended');
    addStrain('film-with-holes'); // 0.15 + 0.3
    expect(app.settings.density).toBe(0.35);
    expect(weights(app.settings)).toEqual([
      [1, -1.5],
      [0, 1],
    ]);
  });

  it('leaves the agents to the rule in a scene with growth', async () => {
    const { addStrain, app, loadPreset, pickPreset } = await fresh();
    loadPreset('rival-networks');
    const { density, capacity } = app.settings;
    addStrain('labyrinth');
    pickPreset(0, 'fine-net');
    expect([app.settings.density, app.settings.capacity]).toEqual([density, capacity]);
    expect(app.settings.strains.map((st) => st.share)).toEqual([1, 1, 1]);
    addStrain('wide-net'); // not good with growth: the panel does not offer it
    expect(app.settings.strains).toHaveLength(3);
    // Without one agent per cell growth does not run, so a preset brings its agents.
    loadPreset('rival-networks');
    app.settings.collisions = false;
    addStrain('coral');
    expect(app.settings.density).toBe(0.61);
  });

  it('picks a preset for a strain: behaviour and amount change, color, letter and weights stay', async () => {
    const { app, loadPreset, pickPreset, removeStrain } = await fresh();
    loadPreset('dunes');
    const [a, b] = structuredClone(app.settings.strains);
    pickPreset(1, 'honeycomb');
    expect(app.settings.strains[0]?.attraction).toEqual(a?.attraction);
    expect(app.settings.strains[1]).toMatchObject({ color: b?.color, sensorOffset: 30, share: 0.25 });
    expect(app.settings.strains[1]?.attraction.slice(0, 2)).toEqual([b?.attraction[0], -1]);
    expect(app.settings.density).toBe(2.5);
    expect([app.settings.layout, app.notice]).toEqual(['mixed', 'Strain B is Honeycomb.']);
    removeStrain(1);
    expect(app.settings.density).toBe(2);
  });

  it('changes the start only where the preset needs it, and says so', async () => {
    const { app, loadPreset, pickPreset } = await fresh();
    loadPreset('closed-rim');
    pickPreset(0, 'coral');
    expect([app.settings.layout, app.settings.density]).toEqual(['center', 0.6]);
    expect(app.notice).toBe('Strain A is Coral.');
    // The only strain takes the stored level.
    expect(app.settings.strains[0]?.deposit).toBe(22.5);
    pickPreset(0, 'whirls');
    expect(app.settings.layout).toBe('mixed');
    expect(app.notice).toContain('the start layout is now Mixed everywhere');
  });

  it('uses a tested pair only with strain A of the scene', async () => {
    const { addStrain, app, loadPreset, pickPreset } = await fresh();
    loadPreset('closed-rim');
    addStrain('soft-net');
    expect(weights(app.settings)[1]).toEqual([-1, 1]);
    loadPreset('closed-rim');
    pickPreset(0, 'coral');
    addStrain('soft-net');
    expect(weights(app.settings)[1]).toEqual([-1.5, 1]);
  });

  it('has none in the Jones model, and none of the other world', async () => {
    const { addStrain, app, loadPreset, pickPreset } = await fresh();
    loadPreset('network');
    const before = structuredClone(app.settings);
    addStrain('living-net');
    pickPreset(0, 'islands');
    expect(app.settings).toEqual(before);
    loadPreset('closed-rim');
    pickPreset(0, 'islands');
    expect(app.settings.strains[0]?.sensorAngle).toBe(37);
  });

  it('gives a new strain a color that no other has', async () => {
    const { addStrain, app, loadPreset, removeStrain } = await fresh();
    loadPreset('dot-grid');
    removeStrain(0);
    addStrain(); // the color of the third slot is that of strain B now
    addStrain('coral');
    expect(new Set(app.settings.strains.map((st) => st.color)).size).toBe(4);
  });

  it('keeps names and amounts through a link', async () => {
    const { addStrain, app, currentDrawing, loadPreset, openLink, removeStrain, sceneChanged } = await fresh();
    const { presetOf } = await import('../model/strain-presets');
    loadPreset('closed-rim');
    addStrain('coral');
    const link = await decodeLink((await encodeLink(structuredClone(app.settings), currentDrawing())).hash);
    if (!link) throw new Error('no link');
    loadPreset('dunes');
    openLink(link);
    expect(app.settings.strains.map((_, i) => presetOf(app.settings, i)?.id)).toEqual(['closed-rim', 'coral']);
    expect(app.strainBrought).toEqual([false, true]);
    removeStrain(1);
    // The link holds the agents after the cut to the limit (1.77 for 1.8). The scene and the preset tell the rest.
    expect(app.settings.density).toBe(1.2);
    expect(sceneChanged()).toBe(false);
  });

  it('says when a new strain has a food to start on, and when not', async () => {
    const { addStrain, app, loadPreset, setEngine, startScene } = await fresh();
    loadPreset('rival-networks');
    const engine = await cpuEngine(app.settings);
    setEngine(engine);
    await startScene(engine);
    addStrain('islands'); // the third strain, and the scene has more foods
    expect(app.notice).toBe(`Strain C is Islands. ${LODGER}`);
    setEngine(undefined);
  });

  // A preset keeps its amount, whichever strain goes: 1.5 would be 5 times what was tested.
  it('keeps the agents of a preset when strain A goes', async () => {
    const { addStrain, app, loadPreset, removeStrain } = await fresh();
    loadPreset('closed-rim');
    addStrain('wild-scouts');
    removeStrain(0);
    expect([app.settings.density, app.settings.strains[0]?.share]).toEqual([0.3, 1]);
    // The agents of a strain of the scene go to the others of the scene.
    loadPreset('dunes');
    addStrain('wild-scouts');
    removeStrain(0);
    expect([app.settings.density, app.settings.strains.map((st) => st.share)]).toEqual([4, [1, 0.05]]); // 4 is the limit
  });

  it('gives the scene its agents back, also with copies', async () => {
    const { addStrain, app, loadPreset, pickPreset, removeStrain, sceneChanged } = await fresh();
    const back = (name: string) => {
      expect([app.settings.density, app.settings.strains[0]?.share], name).toEqual([1.2, 1]);
      expect(sceneChanged(), name).toBe(false);
    };
    loadPreset('closed-rim');
    addStrain('cables');
    addStrain();
    expect(app.notice).toContain('It brings no agents of its own.');
    removeStrain(1);
    expect(app.settings.density).toBe(1.2);
    removeStrain(1);
    back('Cables, then a copy');

    loadPreset('closed-rim');
    addStrain();
    expect([app.settings.density, app.settings.strains[1]?.share]).toEqual([1.2, 1]);
    pickPreset(1, 'coral');
    removeStrain(1);
    back('a copy that became Coral');

    loadPreset('closed-rim');
    addStrain();
    addStrain('soft-net');
    removeStrain(1);
    expect(app.settings.density).toBe(1.77); // 1.2 and 1, cut to the limit
    removeStrain(1);
    back('a copy, then Soft net');
  });

  it('knows after a reload who brought agents', async () => {
    const first = await fresh();
    const { addStrain, app, loadPreset, removeStrain, sceneChanged } = first;
    loadPreset('closed-rim');
    addStrain('cables');
    addStrain('whirls');
    await reload(first);
    removeStrain(2);
    removeStrain(1);
    expect(app.settings.density).toBe(1.2);
    expect(sceneChanged()).toBe(false);

    // A strain of the scene that holds a preset takes its agents with it.
    loadPreset('dunes');
    first.pickPreset(1, 'honeycomb');
    await reload(first);
    removeStrain(1);
    expect(app.settings.density).toBe(2);

    // A copy brought none, also when the user changed the amount.
    loadPreset('closed-rim');
    app.settings.density = 1;
    addStrain();
    await reload(first);
    removeStrain(1);
    expect(app.settings.density).toBe(1);

    // A preset that the user changed after it brought its agents.
    loadPreset('closed-rim');
    addStrain('soft-net');
    if (app.settings.strains[1]) app.settings.strains[1].sensorOffset = 20;
    await reload(first);
    expect(app.strainBrought).toEqual([false, true]);

    // The same numbers as strain A, but it brought its agents.
    loadPreset('network');
    first.setModel('extended');
    addStrain('living-net');
    await reload(first);
    expect(app.strainBrought).toEqual([false, true]);
    removeStrain(1);
    expect(app.settings.density).toBe(0.15);
  });

  it('changes nothing for the preset that the strain holds, and gives the scene its own strain back', async () => {
    const { addStrain, app, loadPreset, pickPreset, sceneChanged } = await fresh();
    loadPreset('closed-rim');
    pickPreset(0, 'closed-rim');
    expect([sceneChanged(), app.notice]).toEqual([false, '']);
    for (const id of ['whirls', 'coral']) {
      pickPreset(0, id);
      expect(sceneChanged()).toBe(true);
      pickPreset(0, 'closed-rim');
      expect([app.settings.density, app.settings.layout, sceneChanged()], id).toEqual([1.2, 'center', false]);
      expect(app.strainBrought).toEqual([false]);
    }
    addStrain('soft-net');
    pickPreset(0, 'coral');
    pickPreset(0, 'closed-rim');
    expect(app.settings.strains.map((st) => st.share)).toEqual([1, 0.85]);
    expect(app.settings.density).toBe(1.77);
  });

  it('gives the start of before back after Mixed, and says so', async () => {
    const first = await fresh();
    const { addStrain, app, loadPreset, pickPreset } = first;
    loadPreset('closed-rim');
    pickPreset(0, 'whirls');
    addStrain('soft-net'); // Whirls keep the start that they need
    expect(app.settings.layout).toBe('mixed');
    loadPreset('closed-rim');
    pickPreset(0, 'whirls');
    pickPreset(0, 'coral');
    expect([app.settings.layout, app.notice]).toEqual([
      'center',
      'Strain A is Coral. The start layout is Center spot again.',
    ]);
    pickPreset(0, 'whirls');
    await reload(first);
    pickPreset(0, 'coral');
    expect(app.settings.layout).toBe('center');
    // A start that the user chose stays.
    pickPreset(0, 'whirls');
    app.settings.layout = 'ring';
    pickPreset(0, 'coral');
    expect(app.settings.layout).toBe('ring');
    app.settings.layout = 'mixed';
    pickPreset(0, 'silk');
    expect(app.settings.layout).toBe('mixed');
    loadPreset('dunes');
    pickPreset(0, 'whirls');
    pickPreset(0, 'coral');
    expect(app.settings.layout).toBe('mixed');
  });

  it('starts one agent per cell on the whole grid, alone and beside a strain', async () => {
    const { addStrain, app, loadPreset, pickPreset, setRule } = await fresh();
    loadPreset('closed-rim');
    setRule(true);
    pickPreset(0, 'labyrinth');
    expect([app.settings.layout, app.settings.density]).toEqual(['mixed', 0.2]);
    loadPreset('closed-rim');
    setRule(true);
    addStrain('labyrinth');
    expect([app.settings.layout, app.settings.density]).toEqual(['mixed', 0.35]);
    expect(app.notice).toContain('Mixed everywhere');
    // Back in shared cells, a preset that grows from a spot gets the spot again.
    setRule(false);
    pickPreset(0, 'coral');
    expect(app.settings.layout).toBe('center');
  });

  it('gives a preset on an added strain the relation of its own pair, unless the user changed the weights', async () => {
    const first = await fresh();
    const { addStrain, app, loadPreset, pickPreset, relateStrains } = first;
    const rivals = [
      [1, -1],
      [-1, 1],
    ];
    const lodger = [
      [1, 0],
      [-1.5, 1],
    ];
    loadPreset('closed-rim');
    addStrain('soft-net');
    expect(weights(app.settings)).toEqual(rivals);
    pickPreset(1, 'coral');
    expect(weights(app.settings)).toEqual(lodger);
    expect(app.notice).toContain(`Strain B is Coral. ${LODGER}`);
    await reload(first);
    pickPreset(1, 'soft-net');
    expect(weights(app.settings)).toEqual(rivals);
    // Without the strain A of the scene no pair was tested.
    pickPreset(0, 'wild-scouts');
    expect(weights(app.settings)).toEqual(lodger);
    expect(app.notice).toContain('Strain B changes to Lodger:');
    pickPreset(0, 'closed-rim');
    expect(weights(app.settings)).toEqual(rivals);

    loadPreset('closed-rim');
    addStrain();
    expect(weights(app.settings)).toEqual(rivals);
    pickPreset(0, 'coral'); // the weights of a copy stay
    expect(weights(app.settings)).toEqual(rivals);
    pickPreset(1, 'coral');
    expect(weights(app.settings)).toEqual(lodger);

    relateStrains(() => -0.3);
    expect(app.notice).toBe('');
    pickPreset(1, 'honeycomb');
    expect(weights(app.settings)).toEqual([
      [1, -0.3],
      [-0.3, -1],
    ]);
    expect(app.notice).not.toContain('Lodger');
  });

  it('takes the level of the other strain with a pick', async () => {
    const { addStrain, app, loadPreset, pickPreset } = await fresh();
    loadPreset('closed-rim');
    addStrain('soft-net');
    pickPreset(1, 'honeycomb');
    expect(app.settings.strains[1]).toMatchObject({ deposit: 8, food: 0.35 }); // 24 / 3
  });

  it('takes its notice away when it no longer holds', async () => {
    const { addStrain, app, loadPreset, removeStrain, showNotice } = await fresh();
    loadPreset('closed-rim');
    addStrain('coral');
    removeStrain(1);
    expect(app.notice).toBe('');
    addStrain('coral');
    loadPreset('dunes');
    expect(app.notice).toBe('');
    showNotice('another');
    removeStrain(1);
    expect(app.notice).toBe('another');
  });

  it('stays within the agents of the backend and the memory of the grid', async () => {
    const { addStrain, app, loadPreset, removeStrain, setEngine, startScene } = await fresh();
    loadPreset('closed-rim');
    const cells = 1536 ** 2;
    const engine = await cpuEngine(app.settings, { maxAgents: 1.5 * cells });
    setEngine(engine);
    await startScene(engine);
    addStrain('cables');
    expect(app.settings.density).toBe(1.5);
    removeStrain(1);
    Object.assign(engine.backend, { maxAgents: 2 ** 24 });
    // More than 1.4 agents per cell lower the grid.
    vi.spyOn(engine, 'fit').mockImplementation((s) => (s.density > 1.4 ? { ...s, lattice: null } : s));
    addStrain('cables');
    expect(app.settings.density).toBeLessThanOrEqual(1.4);
    expect(app.settings.density).toBeGreaterThan(1.3);
    expect(app.notice).toContain('more agents than this app runs here');
    setEngine(undefined);
  });

  it('gives presets of shared cells Jones’ population under the rule, and theirs back after it', async () => {
    const { app, loadPreset, pickPreset, setModel, setRule } = await fresh();
    loadPreset('closed-rim');
    pickPreset(0, 'coral');
    setRule(true);
    expect(app.settings.density).toBe(0.15);
    expect(app.notice).toContain('It changed from 0.6 to 0.15');
    expect(app.notice).toContain('The preset of strain A is made for shared cells: pick another one on its card.');
    setRule(false);
    expect([app.settings.density, app.notice.includes('preset')]).toEqual([0.6, false]);
    setRule(true);
    pickPreset(0, 'film-with-holes');
    expect(app.settings.density).toBe(0.3);
    setRule(false);
    expect(app.settings.density).toBe(0.6);
    expect(app.notice).toContain('The preset of strain A is made for one agent per cell');
    pickPreset(0, 'coral');
    setModel('jones');
    expect(app.settings.density).toBe(0.15);
  });

  it('keeps one flag for each strain in a switch to the Jones model', async () => {
    const { addStrain, app, loadPreset, setModel } = await fresh();
    loadPreset('closed-rim');
    addStrain('coral');
    setModel('jones');
    expect([app.strainBrought, app.strainRelation, app.strainOrigin]).toEqual([[false], [undefined], [0]]);
  });

  it('starts the run again, also when only the behaviour changed', async () => {
    const { addStrain, app, loadPreset, pickPreset, setEngine, startScene } = await fresh();
    loadPreset('rival-networks');
    const canvas = { width: 800, height: 800 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    const runs = engine.restarts;
    pickPreset(0, 'islands');
    await vi.waitFor(() => {
      expect(engine.restarts).toBe(runs + 1);
    });
    app.settings.strains.pop();
    addStrain('islands');
    await vi.waitFor(() => {
      expect(engine.restarts).toBe(runs + 2);
    });
    setEngine(undefined);
  });

  it('says when a new strain has no food to start on', async () => {
    const { addStrain, app, loadPreset, setEngine, startScene } = await fresh();
    loadPreset('light', 'extended'); // one strain on food
    const canvas = { width: 800, height: 800 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    engine.clearEnvironment();
    addStrain('islands');
    expect(app.notice).toContain('It has no food of its own to start on');
    setEngine(undefined);
  });
});

// App.svelte calls startScene() once the engine exists; the panel works before that.
describe('the start of the engine', () => {
  type Call = [string, string, number, (string | undefined)?];
  const recorder = () => {
    const calls: Call[] = [];
    const engine = {
      load: (s: Settings, env: readonly EnvShape[] = [], arena?: Boundary) => {
        calls.push(['load', s.boundary, env.length, arena]);
        return Promise.resolve();
      },
      // Not part of what startScene() may call: a second step there would undo a setting changed during the load.
      apply: (s: Settings) => {
        calls.push(['apply', s.boundary, 0]);
        return Promise.resolve();
      },
    };
    return { calls, engine };
  };

  it("loads once: the panel's settings, and the scene's shapes in the scene's own arena", async () => {
    const { app, loadPreset, startScene } = await fresh();
    loadPreset('steiner');
    app.settings.boundary = 'box';
    app.settings.speed = 3;
    const { calls, engine } = recorder();
    await startScene(engine);
    expect(calls).toEqual([['load', 'box', 4, 'dish']]);
  });

  it('starts without the shapes after a Clear before the engine existed, until a preset is chosen', async () => {
    const { clearEnvironment, loadPreset, startScene } = await fresh();
    loadPreset('maze');
    clearEnvironment();
    const first = recorder();
    await startScene(first.engine);
    expect(first.calls).toEqual([['load', 'box', 0, 'box']]);
    loadPreset('steiner');
    const second = recorder();
    await startScene(second.engine);
    expect(second.calls).toEqual([['load', 'dish', 4, 'dish']]);
  });

  it('starts settings from the page address without shapes, under their own boundary', async () => {
    const { app, startScene } = await fresh();
    app.settings.boundary = 'dish'; // a shared link names no scene
    const { calls, engine } = recorder();
    await startScene(engine);
    expect(calls).toEqual([['load', 'dish', 0, undefined]]);
  });
});

// A shared link names the scene, which of its shapes the list holds and the strokes after them (docs/adr/0021).
describe('a shared link', () => {
  const dab: EnvEdit = { kind: 'food', from: [100, 60], to: [100, 60], radius: 4, grid: [512, 320], boundary: 'box' };
  const mazeShapes = () => (presetById('maze')?.env ?? []).map(() => true);
  /** A link of the Maze of today names its version, because the scene has an earlier one (ADR 0138). */
  const maze = { rules: 'joined', scene: 'maze', revision: 0, origins: [0] } as const;
  const canvas = () => ({ width: 1600, height: 1000 }) as HTMLCanvasElement;
  const loads = () => {
    const calls: [number, number, (string | undefined)?][] = [];
    const engine = {
      load: (_s: Settings, env: readonly EnvShape[] = [], arena?: Boundary, strokes: readonly EnvEdit[] = []) => {
        calls.push([env.length, strokes.length, arena]);
        return Promise.resolve();
      },
    };
    return { calls, engine };
  };

  it('loads once with its settings, the shapes it kept and its strokes, and the card says the scene changed', async () => {
    const { app, currentDrawing, openLink, sceneChanged, setEngine, startScene } = await fresh();
    const settings = presetById('maze')?.settings() ?? defaultSettings();
    const shapes = mazeShapes().map((_, i) => i !== 1);
    const drawing = { ...maze, origins: [0], shapes, strokes: [dab] };
    openLink({ settings, drawing });
    expect(app.scene).toBe('maze');
    expect(app.strainOrigin).toEqual([0]);
    expect(sceneChanged()).toBe(true); // before the engine exists
    expect(currentDrawing()).toEqual(drawing);
    const { calls, engine } = loads();
    await startScene(engine);
    expect(calls).toEqual([[shapes.length - 1, 1, 'box']]);
    // With an engine: its list is the sender's, and the flag stays.
    openLink({ settings, drawing });
    const real = await Engine.create(canvas(), structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(real);
    await startScene(real);
    expect(real.envList().at(-1)).toEqual(dab);
    expect(real.envList()).toHaveLength(shapes.length);
    expect(sceneChanged()).toBe(true);
    expect(currentDrawing()).toEqual(drawing);
    setEngine(undefined);
  });

  // ADR 0087: a link holds the rules of the growth front and the levers of the crown while they are on (linkSettings()),
  // so a link of the Crown of veins opens the scene as it is.
  it('of the Crown of veins opens it with its rules and its levers, unchanged', async () => {
    const first = await fresh();
    first.loadPreset('crown');
    const { hash, dropped } = await encodeLink(structuredClone(first.app.settings), first.currentDrawing());
    expect(dropped).toBe(false);
    const { app, openLink, sceneChanged } = await fresh();
    const link = await decodeLink(hash);
    if (!link) throw new Error('no link');
    openLink(link);
    expect(app.scene).toBe('crown');
    expect(app.settings).toEqual(first.app.settings);
    expect(sceneChanged()).toBe(false);
    const s = app.settings;
    expect([s.territory, s.drift, s.flowEdges, s.flowBase, s.frontFlux]).toEqual([true, 1.5, 8, 0.002, 2]);
  });

  // ADR 0027: a link made before a scene's shapes changed paints the shapes it was made with, and says that it changes
  // the scene; Reload scene loads the scene's shapes of now.
  it("of an earlier revision of the scene's shapes paints those shapes, and Reload scene the newest", async () => {
    const { app, currentDrawing, linkUnchanged, loadPreset, openLink, sceneChanged, setEngine, startScene } =
      await fresh();
    const p = presetById('shrinking');
    if (!p) throw new Error('no Shrinking plasmodium');
    const old = shapesAt(p, 0) ?? [];
    // Such a link came from a choice of Slime mold before the scene moved (ADR 0144).
    const drawing = {
      rules: 'joined' as const,
      scene: 'shrinking',
      revision: 0,
      origins: [0],
      shapes: old.map(() => true),
      strokes: [],
    };
    // After the scene's newest shapes, the link's own revision.
    loadPreset('shrinking');
    expect(app.sceneRevision).toBe(1);
    openLink({ settings: p.settings(), drawing });
    expect([app.sceneRevision, sceneChanged(), linkUnchanged()]).toEqual([0, true, true]);
    expect(currentDrawing()).toEqual(drawing);
    // Before the engine exists, startScene() loads the 8 shapes of revision 0.
    const { calls, engine } = loads();
    await startScene(engine);
    expect(calls).toEqual([[8, 0, 'dish']]);
    // With an engine: the list holds them, the address keeps revision 0, and the card says that the link changes the
    // scene.
    openLink({ settings: p.settings(), drawing });
    const real = await Engine.create(canvas(), structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(real);
    await startScene(real);
    expect(real.envList()).toHaveLength(8);
    expect(real.matches(old, 'dish')).toBe(true);
    expect([sceneChanged(), linkUnchanged()]).toEqual([true, true]);
    expect(currentDrawing()).toEqual(drawing);
    // Reload scene: the 19 foods of Fig. 21, revision 1, and no change.
    loadPreset('shrinking');
    await vi.waitFor(() => {
      expect(real.envList()).toHaveLength(19);
    });
    expect([app.sceneRevision, sceneChanged(), currentDrawing().revision]).toEqual([1, false, 1]);
    expect(currentDrawing().shapes).toEqual(p.env?.map(() => true));
    setEngine(undefined);
  });

  it("gives each strain the role it had in the sender's scene", async () => {
    const { app, openLink } = await fresh();
    const s = presetById('dot-grid')?.settings() ?? defaultSettings();
    // The sender removed strain A and added one: B and C moved up a letter.
    const settings = { ...s, strains: [...s.strains.slice(1), s.strains[0] ?? s.strains[1]] } as Settings;
    openLink({ settings, drawing: { scene: 'dot-grid', revision: 0, origins: [1, 2, -1], shapes: [], strokes: [] } });
    expect(app.strainOrigin).toEqual([1, 2, -1]);
  });

  it('of the scene as it loads is the scene unchanged, until a model setting differs', async () => {
    const { app, openLink, sceneChanged, setEngine, startScene } = await fresh();
    const settings = presetById('maze')?.settings() ?? defaultSettings();
    openLink({ settings, drawing: { scene: 'maze', revision: 0, origins: [0], shapes: mazeShapes(), strokes: [] } });
    expect(sceneChanged()).toBe(false);
    const engine = await Engine.create(canvas(), structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    expect(sceneChanged()).toBe(false);
    setEngine(undefined);
    const other = { ...settings, diffusion: 3 };
    openLink({
      settings: other,
      drawing: { scene: 'maze', revision: 0, origins: [0], shapes: mazeShapes(), strokes: [] },
    });
    expect(sceneChanged()).toBe(true);
  });

  it('with settings only loads them alone, as before, and names no scene', async () => {
    const { app, currentDrawing, openLink, sceneChanged, startScene } = await fresh();
    const settings = { ...defaultSettings(), boundary: 'dish' as const };
    openLink({ settings });
    expect(app.scene).toBe('');
    expect(app.notice).toBe('');
    expect(sceneChanged()).toBe(false);
    expect(currentDrawing()).toEqual({ scene: '', revision: 0, origins: [], shapes: [], strokes: [] });
    const { calls, engine } = loads();
    await startScene(engine);
    expect(calls).toEqual([[0, 0, undefined]]);
  });

  it('with a drawing this app cannot read loads the settings alone, and says so', async () => {
    const { app, currentDrawing, openLink, startScene } = await fresh();
    const settings = { ...defaultSettings(), boundary: 'dish' as const };
    openLink({ settings, drawingLost: true });
    expect(app.notice).toBe('This app cannot read the scene and drawing in this link, so only its settings load.');
    expect(app.scene).toBe('');
    expect(currentDrawing()).toEqual({ scene: '', revision: 0, origins: [], shapes: [], strokes: [] });
    const { calls, engine } = loads();
    await startScene(engine);
    expect(calls).toEqual([[0, 0, undefined]]);
  });

  it('loses its drawing to a preset or a Clear chosen before the engine starts', async () => {
    const { clearEnvironment, currentDrawing, loadPreset, openLink, startScene } = await fresh();
    const settings = presetById('maze')?.settings() ?? defaultSettings();
    const drawing = { ...maze, origins: [0], shapes: mazeShapes(), strokes: [dab] };
    openLink({ settings, drawing });
    clearEnvironment();
    expect(currentDrawing()).toEqual({ ...drawing, shapes: mazeShapes().map(() => false), strokes: [] });
    const cleared = loads();
    await startScene(cleared.engine);
    expect(cleared.calls).toEqual([[0, 0, 'box']]);
    openLink({ settings, drawing });
    loadPreset('steiner');
    const loaded = loads();
    await startScene(loaded.engine);
    expect(loaded.calls).toEqual([[4, 0, 'dish']]);
  });

  it('counts every change of the food, light and walls for the page address', async () => {
    const { app, clearEnvironment, loadPreset, setEngine, startScene } = await fresh();
    const before = app.envVersion;
    loadPreset('maze');
    clearEnvironment();
    expect(app.envVersion).toBe(before + 2);
    const engine = await Engine.create(canvas(), structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    const loaded = app.envVersion;
    engine.paint(dab);
    expect(app.envVersion).toBe(loaded + 1);
    setEngine(undefined);
  });
});

// ADR 0138: a scene that moved to the joined model, made up here. It was Shortest path on the Jones model.
describe('an earlier version of a scene', () => {
  async function moved(more: { extended?: string; from?: string; today?: string } = {}) {
    const state = await fresh();
    const presets = await import('../model/presets');
    const { decodeLink, encodeLink } = await import('../model/url');
    // Each scene as it was before it moved itself: the made-up scene needs settings of Jones and of Extended.
    const [before, today] = [beforeMove(more.from ?? 'shortest-path'), beforeMove(more.today ?? 'living-dish')];
    const extended = more.extended ? beforeMove(more.extended) : undefined;
    const [was, joined] = [before.settings, () => ({ ...today.settings(), boundary: 'wrap' as const })];
    const env = [before.env ?? [], (before.env ?? []).slice(1)] as const;
    presets.PRESETS.push({
      ...today,
      id: 'moved',
      settings: joined,
      earlier: { [before.settings().model]: before.settings, ...(extended && { extended: extended.settings }) },
      env: env[1],
      envHistory: [env[0]],
    });
    /** Opens a link of the scene with these settings, through its text. A link from before the step orders names none. */
    const open = async (settings: Settings, revision: number, order = true) => {
      const { stepOrder, ...rest } = settings;
      const held = (order ? { ...rest, stepOrder } : rest) as Settings;
      const shapes = (env[revision] ?? []).map(() => true);
      const origins = settings.strains.map((_, i) => i);
      const { hash } = await encodeLink(held, { scene: 'moved', revision, origins, shapes, strokes: [] });
      const link = await decodeLink(hash);
      if (!link?.drawing) throw new Error('no link');
      state.openLink(link);
    };
    /** The page address of the state now, opened as after a reload of the page. */
    const again = async () => {
      const { hash, dropped } = await encodeLink(state.app.settings, state.currentDrawing());
      const link = await decodeLink(hash);
      if (!link?.drawing) throw new Error('no link');
      state.openLink(link);
      return { hash, dropped };
    };
    return { ...state, was: was(), joined: joined(), open, again };
  }
  const now = ({ app, currentDrawing, sceneChanged }: Awaited<ReturnType<typeof moved>>) => [
    app.sceneVersion,
    app.settings.model,
    app.sceneBase?.boundary,
    currentDrawing().shapes.length,
    sceneChanged(),
  ];

  it('runs for a link from before the scene moved, and the card offers the scene of today', async () => {
    const o = await moved();
    expect([o.was.boundary, o.was.stepOrder]).not.toEqual([o.joined.boundary, 'sense-first']);
    await o.open(o.was, 0, false);
    const was = [o.was.boundary, o.sceneShapes().length];
    expect(now(o)).toEqual(['jones', 'jones', ...was, false]);
    expect(o.app.settings.stepOrder).toBe(o.was.stepOrder);
    const arenas: unknown[] = [];
    await o.startScene({ load: (_s, _env, arena) => Promise.resolve(void arenas.push(arena)) });
    expect(arenas).toEqual([o.was.boundary]);
    // The rail network lies in the same arena (Rails.svelte).
    expect(o.sceneArena()).toBe(o.was.boundary);
    expect(o.sceneNote()).toEqual({
      text: 'This link runs an earlier version of the scene, made for the Jones model. The texts here are about the scene of today.',
      button: 'Load the scene of today',
      version: undefined,
    });
    // The receiver changes it: Reload scene brings the version back, with the shapes of the link and not the newest ones.
    o.app.settings.diffusion = 3;
    expect(o.sceneNote()).toEqual({ text: 'You changed the scene.', button: 'Reload scene', version: 'jones' });
    o.loadPreset('moved', 'jones');
    expect(now(o)).toEqual(['jones', 'jones', ...was, false]);
    o.loadPreset('moved');
    expect(o.sceneShapes()).toHaveLength(Number(was[1]) - 1);
    // The link itself changes it.
    await o.open({ ...o.was, density: 0.2 }, 0);
    expect(o.sceneNote()?.text).toBe(
      'This link runs an earlier version of the scene, made for the Jones model, with changes. The texts here are about the scene of today.',
    );
  });

  it('does not run for a link of the scene of today', async () => {
    const o = await moved();
    await o.open(o.joined, 1);
    expect(now(o)).toEqual([undefined, 'extended', 'wrap', o.sceneShapes().length, false]);
    expect(o.sceneNote()).toBeUndefined();
    o.app.settings.density /= 2;
    expect(o.sceneNote()).toEqual({ text: 'You changed the scene.', button: 'Reload scene', version: undefined });
  });

  it('loads by its name, comes back with Back, and goes with the next scene', async () => {
    const o = await moved();
    o.loadPreset('moved', 'jones');
    expect([o.app.sceneVersion, o.app.settings.model, o.sceneChanged()]).toEqual(['jones', 'jones', false]);
    expect(o.sceneNow()?.settings().lattice).toEqual(o.was.lattice);
    expect(o.was.lattice).not.toEqual(o.joined.lattice);
    expect(o.sceneNote()?.text).toMatch(/^This is an earlier version of the scene, made for the Jones model\./);
    const visit = o.keepScene();
    o.loadPreset('moved');
    expect([o.app.sceneVersion, o.app.settings.model, o.sceneNote()]).toEqual([undefined, 'extended', undefined]);
    // The app makes a version that the scene does not have, from the nearest one: that on Jones, with the same values.
    o.loadPreset('moved', 'extended');
    expect([o.app.sceneVersion, o.app.settings.model, o.app.settings.density]).toEqual([
      'extended',
      'extended',
      o.was.density,
    ]);
    expect(o.sceneNote()?.text).toMatch(/^This is the scene on the model Extended\./);
    void o.returnTo(visit);
    expect([o.app.sceneVersion, o.app.settings.model, o.sceneChanged()]).toEqual(['jones', 'jones', false]);
    o.loadPreset('living-dish');
    expect([o.app.scene, o.app.sceneVersion, o.sceneNote()]).toEqual(['living-dish', undefined, undefined]);
  });

  // The settings do not always tell the version, so the page address names it.
  it('stays the same after a reload of the page', async () => {
    // This device has no rule of one agent per cell, so the version of Jones runs on the extended model.
    const o = await moved({ extended: 'maze' });
    await o.open(o.was, 0);
    o.ruleUnavailable();
    const before = now(o);
    expect(before).toEqual(['jones', 'extended', o.was.boundary, o.sceneShapes().length, false]);
    expect((await o.again()).hash).toMatch(/&v=jones$/);
    o.ruleUnavailable();
    expect(now(o)).toEqual(before);
    // The scene of today without the flow reads as an extended one, and it stays the scene of today.
    o.loadPreset('moved');
    o.app.settings.flow = false;
    expect((await o.again()).hash).toMatch(/&v=joined$/);
    expect([o.app.sceneVersion, o.app.sceneBase?.boundary]).toEqual([undefined, 'wrap']);
  });

  // ADR 0138: the choice of the model loads the version of the scene, and the drawing of the user stays.
  it('comes with the choice of the model, and so does the scene of today', async () => {
    const o = await moved();
    o.loadPreset('moved');
    o.app.settings.density = 0.5;
    o.setModel('jones');
    const [jones, today] = [
      ['jones', 'jones', o.was.boundary, o.sceneShapes().length, false],
      [undefined, 'extended', 'wrap', o.sceneShapes().length, false],
    ];
    expect(now(o)).toEqual(jones);
    expect([o.app.settings.density, o.app.settings.lattice]).toEqual([o.was.density, o.was.lattice]);
    expect(o.app.notice).toBe('Living dish runs on Jones now, with the settings that the scene has for this model.');
    o.setModel('joined');
    expect(now(o)).toEqual(today);
    expect(o.app.settings.density).toBe(1.2);
    // It has no version on Extended, so the app makes one from that of Jones.
    o.setModel('jones');
    o.setModel('extended');
    expect(now(o)).toEqual(['extended', 'extended', o.was.boundary, o.sceneShapes().length, false]);
    o.app.settings.diffusion = 2;
    o.setModel('jones');
    expect(now(o)).toEqual(jones);
  });

  // Without one agent per cell the version on Jones runs on Extended, so that choice brings it back.
  it('on Jones comes with the choice Extended in a browser without one agent per cell', async () => {
    const o = await moved();
    o.ruleUnavailable();
    o.loadPreset('moved', 'jones');
    const before = structuredClone(o.app.settings);
    o.setModel('joined');
    expect([o.app.sceneVersion, ruleSet(o.app.settings)]).toEqual([undefined, 'joined']);
    o.setModel('extended');
    expect([o.app.sceneVersion, ruleSet(o.app.settings), o.sceneChanged()]).toEqual(['jones', 'extended', false]);
    expect(o.app.settings).toEqual({ ...before, seed: o.app.settings.seed });

    // The version made for Extended goes before it.
    const both = await moved({ extended: 'two-strains' });
    both.ruleUnavailable();
    both.loadPreset('moved');
    both.setModel('extended');
    expect(both.app.sceneVersion).toBe('extended');
  });

  it('with the choice of the model takes the newest shapes, or keeps what the user drew', async () => {
    const o = await moved();
    await o.open(o.was, 0);
    const old = o.sceneShapes().length;
    o.setModel('joined');
    expect([o.app.sceneVersion, o.sceneShapes().length, o.sceneChanged()]).toEqual([undefined, old - 1, false]);

    await o.open(o.was, 0);
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(o.app.settings), undefined, new CpuBackend());
    o.setEngine(engine);
    await o.startScene(engine);
    engine.paint({ kind: 'wall', from: [30, 30], to: [60, 30], radius: 5 });
    o.setModel('joined');
    await vi.waitFor(() => {
      expect(engine.settings.trailGrowth).toBe(0.01);
    });
    const d = o.currentDrawing();
    expect([o.app.sceneVersion, d.shapes, d.strokes.length]).toEqual([undefined, Array(old).fill(true), 1]);
    expect([o.drawn('wall'), o.sceneChanged()]).toEqual([true, true]);
    expect(o.app.notice).toContain('Your drawing stays.');
    o.setModel('jones');
    expect(o.app.notice).toContain('The walls stop agents');
    expect(o.currentDrawing().strokes).toEqual(d.strokes);
    o.setEngine(undefined);
  });

  it('is the oldest one for a link from before the step orders, also when its settings read as the model of today', async () => {
    const o = await moved({ today: 'maze' });
    const { model, ...old } = { ...o.was, diffusion: 2 };
    await o.open(old as Settings, 0, false);
    expect([model, o.app.settings.model]).toEqual(['jones', 'extended']);
    expect([o.app.sceneVersion, o.app.sceneBase?.boundary]).toEqual(['jones', o.was.boundary]);
  });

  it('keeps its strains and its drawing when the scene of today has fewer strains', async () => {
    const o = await moved({ from: 'two-strains' });
    expect([o.was.strains.length, o.joined.strains.length]).toEqual([2, 1]);
    await o.open(o.was, 0);
    expect([o.app.sceneVersion, o.app.strainOrigin]).toEqual(['extended', [0, 1]]);
    o.loadPreset('moved', 'extended');
    expect((await o.again()).dropped).toBe(false);
    expect([o.app.sceneVersion, o.app.strainOrigin]).toEqual(['extended', [0, 1]]);
  });
});

// ADR 0147, ADR 0149: 24 scenes run on Slime mold now, and each keeps its settings of before as a version.
describe('a scene that moved to Slime mold', () => {
  const FROM_JONES = ['shortest-path', 'steiner', 'shrinking'];
  const FROM_EXTENDED = [
    ...[
      'maze',
      'foraging-maze',
      'snail-maze',
      'corn-maze',
      'y-maze',
      'y-maze-both',
      'y-maze-blank',
      'slime-everywhere',
    ],
    ...['food-ring', 'light', 'tokyo', 'city-london', 'city-paris', 'city-berlin', 'city-madrid'],
    ...['city-rome', 'city-moscow', 'city-seoul', 'city-beijing', 'country-germany', 'country-usa'],
  ];
  const MOVED = [
    ...FROM_JONES.map((id) => ({ id, from: 'jones' as const })),
    ...FROM_EXTENDED.map((id) => ({ id, from: 'extended' as const })),
  ];
  const sceneById = (id: string) => {
    const p = presetById(id);
    if (!p) throw new Error(`no scene ${id}`);
    return p;
  };
  /** The settings of before, with the seed of the run: each load draws a new one. */
  const before = (id: string, seed: number) => ({ ...beforeMove(id).settings(), seed });

  it('is one of the 24 scenes below', () => {
    const moved = PRESETS.filter((p) => p.earlier && ruleSet(p.settings()) === 'joined').map((p) => p.id);
    expect(moved.sort()).toEqual(MOVED.map(({ id }) => id).sort());
    expect(moved).toHaveLength(24);
  });

  // A link from before the move names no version. It holds the shapes that the scene had then, also the oldest ones.
  it.each(MOVED)('opens an old link of $id in its version of before, unchanged', async ({ id, from }) => {
    const p = sceneById(id);
    for (let revision = 0; revision <= shapeRevision(p); revision++) {
      const { app, openLink, sceneChanged, sceneNote, startScene } = await fresh();
      const was = beforeMove(id).settings();
      const shapes = (shapesAt(p, revision) ?? []).map(() => true);
      const origins = was.strains.map((_, i) => i);
      const { hash, dropped } = await encodeLink(was, { scene: id, revision, origins, shapes, strokes: [] });
      expect([dropped, hash.includes('&v=')]).toEqual([false, false]);
      const link = await decodeLink(hash);
      if (!link) throw new Error('no link');
      openLink(link);
      expect([app.scene, app.sceneVersion, app.sceneRevision, sceneChanged()]).toEqual([id, from, revision, false]);
      expect(app.settings).toEqual(was);
      expect(sceneNote()).toEqual({
        text: `This link runs an earlier version of the scene, made for the ${from === 'jones' ? 'Jones' : 'extended'} model. The texts here are about the scene of today.`,
        button: 'Load the scene of today',
        version: undefined,
      });
      // The engine gets the shapes of the link, in the arena of before.
      const loads: unknown[] = [];
      await startScene({ load: (_s, env, arena) => Promise.resolve(void loads.push([env, arena])) });
      expect(loads).toEqual([[shapesAt(p, revision), was.boundary]]);
    }
  });

  it.each(MOVED)('$id has its settings of before with the choice of their model', async ({ id, from }) => {
    const { app, currentDrawing, loadPreset, sceneChanged, sceneNote, sceneTag, setModel } = await fresh();
    const p = sceneById(id);
    loadPreset(id);
    expect([ruleSet(app.settings), app.sceneVersion, sceneNote()]).toEqual(['joined', undefined, undefined]);
    setModel(from);
    expect(app.settings).toEqual(before(id, app.settings.seed));
    expect([app.sceneVersion, sceneChanged(), sceneTag()]).toEqual([from, false, 'earlier version']);
    expect(app.notice).toContain(
      `${p.name} runs on ${from === 'jones' ? 'Jones' : 'Extended'} now, with the settings that the scene has for this model.`,
    );
    expect(sceneNote()).toEqual({
      text: `This is an earlier version of the scene, made for the ${from === 'jones' ? 'Jones' : 'extended'} model. The texts here are about the scene of today.`,
      button: 'Load the scene of today',
      version: undefined,
    });
    expect(currentDrawing().shapes).toEqual((p.env ?? []).map(() => true));

    // The third model has no settings of its own here: the app makes them, from those of before and not from those of today.
    const third = from === 'jones' ? 'extended' : 'jones';
    setModel(third);
    const made = derive(beforeMove(id).settings(), third, true);
    expect(app.settings).toEqual({ ...made, seed: app.settings.seed });
    expect([app.sceneVersion, sceneNote()?.version, sceneNote()?.button]).toEqual([
      third,
      undefined,
      'Load the scene of today',
    ]);

    // The button of the card.
    loadPreset(id, sceneNote()?.version);
    expect(app.settings).toEqual({ ...p.settings(), seed: app.settings.seed });
    expect([app.sceneVersion, sceneChanged(), sceneNote()]).toEqual([undefined, false, undefined]);
  });

  // The walls lie in the frame of the scene, so another shape of the grid would leave ground beside the maze. A Supply
  // reach that does not follow the grid would leave the far end of the colony hungry (ADR 0143, ADR 0147).
  const WALLED = MOVED.filter(({ id }) => presetById(id)?.env?.some((e) => e.kind === 'wall'));
  it.each(WALLED)('$id keeps its shape and its reach on the smaller lattice of a small device', async ({ id }) => {
    const { app, deviceAdjusted, latticeLeft, loadPreset, sceneChanged, setEngine, setFullPower, startScene } =
      await fresh();
    vi.stubGlobal('navigator', { deviceMemory: 1 });
    const p = sceneById(id);
    const own = p.settings();
    const [w, h] = own.lattice ?? [0, 0];
    loadPreset(id);
    const engine = await cpuEngine(app.settings);
    engine.onAdjust = deviceAdjusted;
    setEngine(engine);
    await startScene(engine);
    const [x, y] = app.settings.lattice ?? [0, 0];
    expect([engine.sim.width, engine.sim.height]).toEqual([x, y]);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(w);
    // The sides are multiples of 8 cells (fitLattice()), so the short one lies within 4 cells of the exact shape.
    expect([x % 8, y % 8]).toEqual([0, 0]);
    expect(Math.abs(y - (h * x) / w)).toBeLessThanOrEqual(4);
    expect(app.settings.supplyReach).toBe(Math.ceil((own.supplyReach * x) / w / 50) * 50);
    expect([app.lostLattice, latticeLeft(), sceneChanged()]).toEqual([[w, h], undefined, false]);
    expect(engine.matches(p.env ?? [], own.boundary)).toBe(true);
    await engine.apply(structuredClone(app.settings));
    expect([engine.sim.width, engine.settings.supplyReach]).toEqual([x, app.settings.supplyReach]);
    // With Full power the whole lattice and its reach come back.
    setFullPower(true);
    expect([app.settings.lattice, app.settings.supplyReach, sceneChanged()]).toEqual([[w, h], own.supplyReach, false]);
    setEngine(undefined);
  });

  it('gives the two mazes these reaches on a smaller lattice', async () => {
    const { app, deviceAdjusted, loadPreset } = await fresh();
    const now = () => [app.settings.lattice, app.settings.supplyReach];
    loadPreset('maze');
    expect(now()).toEqual([[768, 480], 1900]);
    deviceAdjusted('no room', 768, [768, 480], [640, 400]);
    expect(now()).toEqual([[640, 400], 1600]); // 1,900 · 640 / 768 = 1,583, up to the next step of the slider
    loadPreset('corn-maze');
    expect(now()).toEqual([[960, 640], 4450]);
    deviceAdjusted('no room', 768, [960, 640], [720, 480]);
    expect(now()).toEqual([[720, 480], 3350]); // 4,450 · 720 / 960 = 3,338
  });
});

// The inoculate tool uses only dead agents (ADR 0023). Whether one is left comes from the alive count of the stats,
// and only from a count of the engine's current run. After the start layout Empty restarted a scene where every agent
// lived, the count of the run before still said so for up to 500 ms, and the app said that no dead agent was left.
describe('growth and shrinkage (ADR 0025)', () => {
  it('count as a change of the scene: the switch, each value and the capacity', async () => {
    const { app, loadPreset, sceneChanged } = await fresh();
    loadPreset('network');
    expect(sceneChanged()).toBe(false);
    app.settings.growth = true;
    expect(sceneChanged()).toBe(true);
    app.settings.growth = false;
    expect(sceneChanged()).toBe(false);
    for (const [k, v] of [
      ['growthMax', 15],
      ['shrinkWindow', 9],
      ['capacity', 0.5],
    ] as const) {
      loadPreset('network');
      app.settings[k] = v;
      expect(sceneChanged(), k).toBe(true);
    }
  });

  it('a link from before them opens without growth, and every scene that has none unchanged', async () => {
    const gone = (k: string) => /^(growth|shrink[A-Z])/.test(k) || k === 'capacity';
    for (const { id } of PRESETS) {
      const p = beforeMove(id); // a link of that day is older than every move of a scene (ADR 0147)
      if (ruleSet(p.settings()) === 'joined') continue; // Living dish came after them
      const { app, openLink, sceneChanged } = await fresh();
      const old = Object.fromEntries(Object.entries(p.settings()).filter(([k]) => !gone(k)));
      const revision = shapeRevision(p);
      const origins = p.settings().strains.map((_s, i) => i);
      const shapes = (shapesAt(p, revision) ?? []).map(() => true);
      const drawing = { scene: id, revision, origins, shapes, strokes: [] };
      const link = await decodeLink((await encodeLink(old as unknown as Settings, drawing)).hash);
      if (!link) throw new Error(id);
      openLink(link);
      const { growth } = p.settings();
      expect([app.scene, app.settings.growth, app.settings.capacity, sceneChanged()], id).toEqual([
        id,
        false,
        0,
        growth,
      ]);
    }
  });
});

describe('dead agents for the inoculate tool', () => {
  it('come from the alive count of the current run only', async () => {
    const { app, deadLeft } = await fresh();
    const s = { ...defaultSettings(), resolution: 256 };
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, s, undefined, new CpuBackend());
    const agents = engine.sim.agents;
    app.strain = 0;
    app.stats = { ...app.stats, alive: [agents], run: engine.restarts };
    expect(deadLeft(engine)).toBe(false);
    app.stats = { ...app.stats, alive: [agents - 1], run: engine.restarts };
    expect(deadLeft(engine)).toBe(true);
    app.stats = { ...app.stats, alive: [agents], run: engine.restarts };
    engine.reset();
    expect(deadLeft(engine)).toBeUndefined();
    app.stats = { ...app.stats, alive: [0], run: engine.restarts };
    expect(deadLeft(engine)).toBe(true);
    app.strain = 1; // no such strain
    expect(deadLeft(engine)).toBeUndefined();
  });

  // A capacity above Agents per cell keeps dead agents in a full scene (ADR 0025): the tool has some to place.
  it('are left in a full scene when the capacity holds more agents than start', async () => {
    const { app, deadLeft } = await fresh();
    const s = { ...defaultSettings(), resolution: 256, density: 0.2, capacity: 0.5 };
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, s, undefined, new CpuBackend());
    const { agents, start } = engine.sim as unknown as { agents: number; start: number };
    expect(agents).toBe(Math.round(0.5 * 256 * 160));
    expect(start).toBe(Math.round(0.2 * 256 * 160));
    app.strain = 0;
    app.stats = { ...app.stats, alive: [start], run: engine.restarts };
    expect(deadLeft(engine)).toBe(true);
  });
});

// Owner rule of 2026-11-11 (ADR 0022): a run labelled Jones is always Jones. A switch to Jones drops the extended values
// and says what went, a switch to Extended keeps Jones' values, and the tools offered follow the model.
describe('the model switch', () => {
  /** The settings that decide the tools: the model and the Slime life time, as a scene has them. */
  const EXTENDED = { model: 'extended', slimeLife: 144, flow: true, supplyReach: 0 } as const;
  const JONES = { ...EXTENDED, model: 'jones' } as const;

  // ADR 0044: Jones' papers have repellent sources, and no light that releases a repellent. Both models offer every
  // tool with its key, but for the Slime tool, which the Jones model does not have (ADR 0055). The Jones model names the
  // Light tool Repellent, and no text of it says light.
  it('offers every tool but Slime in both models, and names light a repellent in the Jones model', async () => {
    const { TOOLS, lightName, toolsFor } = await fresh();
    expect(toolsFor(EXTENDED)).toEqual(TOOLS);
    // With a supply from the foods the agents that a user puts down far away die (ADR 0132).
    const inoculate = (s: Parameters<typeof toolsFor>[0]) => toolsFor(s).find((t) => t.id === 'inoculate')?.help;
    expect(inoculate({ ...EXTENDED, supplyReach: 900 })).toContain('With Supply reach');
    expect(inoculate({ ...EXTENDED, supplyReach: 900, flow: false })).not.toContain('With Supply reach');
    const jones = toolsFor(JONES);
    const shared = TOOLS.filter((t) => t.id !== 'slime');
    expect(jones.map((t) => [t.id, t.key])).toEqual(shared.map((t) => [t.id, t.key]));
    expect(jones.find((t) => t.id === 'light')?.label).toBe('Repellent');
    expect(jones.filter((t) => /light|slime/i.test(`${t.label} ${t.help}`))).toEqual([]);
    expect(jones.filter((t) => t.id !== 'light' && t.id !== 'erase')).toEqual(
      shared.filter((t) => t.id !== 'light' && t.id !== 'erase'),
    );
    expect([lightName('jones'), lightName('extended')]).toEqual(['repellent', 'light']);
  });

  // ADR 0055, decision 7: the Slime tool is there while the model has slime, in the extended model with a Slime life
  // time above 0. It paints strokes of its own kind, and Clear and Erase name the slime that they remove.
  it('offers the Slime tool only while the model has slime', async () => {
    const { TOOLS, clearLabel, strokeKind, toolsFor } = await fresh();
    const slime = toolsFor(EXTENDED).find((t) => t.id === 'slime');
    expect([slime?.key, slime?.label]).toEqual(['9', 'Slime']);
    expect(slime?.help).toContain('Slime life time');
    expect(TOOLS.at(-1)).toEqual(slime);
    for (const s of [JONES, { ...EXTENDED, slimeLife: 0 }, { ...JONES, slimeLife: 0 }]) {
      expect(toolsFor(s).map((t) => t.id)).toEqual(TOOLS.filter((t) => t.id !== 'slime').map((t) => t.id));
      expect(clearLabel(s)).toBe(`Clear food, ${s.model === 'jones' ? 'repellent' : 'light'}, walls and electrodes`);
    }
    for (const slimeLife of [1, 18, 240]) expect(toolsFor({ ...EXTENDED, slimeLife })).toEqual(TOOLS);
    // Every key selects one tool.
    expect(new Set(TOOLS.map((t) => t.key)).size).toBe(TOOLS.length);
    expect(strokeKind('slime', 'anode')).toBe('slime');
    expect(clearLabel(EXTENDED)).toBe('Clear food, light, walls, electrodes and slime');
    expect(toolsFor(EXTENDED).find((t) => t.id === 'erase')?.help).toContain('electrodes and slime');
  });

  // When the model loses its slime, the first tool is selected: the toolbar has no Slime tool then. Every other tool
  // stays selected.
  it('selects the first tool when the model loses its slime while the Slime tool is selected', async () => {
    const { TOOLS, app, keepTool } = await fresh();
    for (const tool of TOOLS.map((t) => t.id)) {
      app.tool = tool;
      keepTool(EXTENDED);
      expect(app.tool).toBe(tool);
      for (const s of [JONES, { ...EXTENDED, slimeLife: 0 }]) {
        app.tool = tool;
        keepTool(s);
        expect(app.tool, tool).toBe(tool === 'slime' ? 'pan' : tool);
      }
    }
    expect(TOOLS[0].id).toBe('pan');
    // The slime comes back, and the selection stays where it is.
    keepTool(EXTENDED);
    expect(app.tool).toBe('pan');
  });

  // ADR 0047: the Electrode tool paints the pole that the toolbar selects; the other brush tools paint their own
  // kind, and a tool without a brush paints none.
  it('paints the selected pole with the Electrode tool, in both models', async () => {
    const { TOOLS, app, strokeKind, toolsFor } = await fresh();
    expect(app.pole).toBe('cathode');
    expect([strokeKind('electrode', 'cathode'), strokeKind('electrode', 'anode')]).toEqual(['cathode', 'anode']);
    expect(TOOLS.map((t) => strokeKind(t.id, 'anode'))).toEqual([
      undefined,
      undefined,
      'food',
      'light',
      'wall',
      'erase',
      undefined,
      'anode',
      'slime',
    ]);
    for (const settings of [JONES, EXTENDED]) {
      const tool = toolsFor(settings).find((t) => t.id === 'electrode');
      expect([tool?.key, tool?.label]).toEqual(['8', 'Electrode']);
      expect(toolsFor(settings).find((t) => t.id === 'erase')?.help).toContain('electrodes');
    }
  });

  const made = (name: string, model: string) =>
    `${name} runs on ${model} now, with settings that the app made for this model.`;
  const MODELS_3 = ['joined', 'extended', 'jones'] as const;

  // ADR 0144: every scene runs on every model with a full set of values, and its own model brings the scene back.
  it('brings settings for the model in every scene, and the way back brings the scene', async () => {
    const { app, currentDrawing, loadPreset, sceneChanged, sceneNote, setModel } = await fresh();
    for (const p of PRESETS) {
      loadPreset(p.id);
      const [own, before, shapes] = [ruleSet(app.settings), structuredClone(app.settings), currentDrawing().shapes];
      for (const to of [...MODELS_3, ...MODELS_3, own]) {
        setModel(to);
        const at = `${p.id} on ${to}`;
        expect(ruleSet(app.settings), at).toBe(to);
        expect(ruleSet(constrain(structuredClone(app.settings))), at).toBe(to);
        expect([app.sceneVersion, sceneChanged()], at).toEqual([to === own ? undefined : to, false]);
        expect(sceneNote() === undefined, at).toBe(to === own);
        expect(currentDrawing().shapes, at).toEqual(shapes);
        expect(app.strainOrigin, at).toEqual(app.settings.strains.map((_, i) => i));
      }
      expect(app.settings, p.id).toEqual({ ...before, seed: app.settings.seed });
    }
  });

  it('says what the version is, in the notice, on the card and on the canvas', async () => {
    const { app, loadPreset, sceneNote, sceneTag, setModel } = await fresh();
    loadPreset('three-strains');
    app.strain = 2;
    app.tool = 'light';
    setModel('jones');
    expect([app.strainOrigin, app.strain, app.tool]).toEqual([[0], 0, 'light']); // the tool stays: Repellent
    expect(app.notice).toBe(`${made('Three-strain weave', 'Jones')} This model has one strain.`);
    expect(sceneNote()).toEqual({
      text: 'This is the scene on the model Jones. The app made its settings from those of the scene, and no run was compared with an experiment. The texts here are about the scene on Extended.',
      button: 'Load the scene of today',
      version: undefined,
    });
    expect(sceneTag()).toBe('Jones');
    app.settings.density /= 2;
    expect([sceneTag(), sceneNote()?.version]).toEqual(['changed', 'jones']);
    setModel('extended');
    expect([app.settings.strains.length, sceneTag(), sceneNote()]).toEqual([3, undefined, undefined]);
    expect(app.notice).toBe(
      'Three-strain weave runs on Extended now, with the settings that the scene has for this model.',
    );
  });

  // The page address is a link: a reload must not show the version as a change of the scene.
  it('stays the same after a reload of the page, with and without a change', async () => {
    const { app, currentDrawing, loadPreset, openLink, sceneChanged, setModel } = await fresh();
    const reload = async () => {
      const link = await decodeLink((await encodeLink(structuredClone(app.settings), currentDrawing())).hash);
      if (!link) throw new Error('no link');
      openLink(link);
    };
    for (const id of ['network', 'light', 'three-strains', 'living-dish', 'gate-or-and', 'city-paris'])
      for (const to of MODELS_3) {
        loadPreset(id);
        setModel(to);
        const before = [app.sceneVersion, structuredClone(app.settings), false];
        await reload();
        expect([app.sceneVersion, app.settings, sceneChanged()], `${id} on ${to}`).toEqual(before);
        app.settings.density *= 2;
        await reload();
        expect([app.sceneVersion, sceneChanged()], `${id} on ${to}`).toEqual([before[0], true]);
      }
  });

  it('keeps the settings of the user for Back, and says so', async () => {
    const { app, keepScene, leaving, loadPreset, returnTo, setModel } = await fresh();
    const kept: ReturnType<typeof keepScene>[] = [];
    loadPreset('crown');
    leaving.keep = () => kept.push(keepScene());
    setModel('joined');
    expect([kept.length, app.notice.includes('Back in the browser')]).toEqual([1, false]); // nothing of the user goes

    loadPreset('crown');
    kept.length = 0;
    const [a] = app.settings.strains;
    if (!a) throw new Error('no strain');
    [a.sensorAngle, app.settings.foodStrength] = [77, 0.123];
    setModel('joined');
    expect(app.notice).toContain('Back in the browser brings back the settings of before.');
    if (kept[0]) void returnTo(kept[0]);
    expect([app.settings.model, app.settings.strains[0]?.sensorAngle, app.settings.foodStrength]).toEqual([
      'extended',
      77,
      0.123,
    ]);
  });

  it('comes with settings made from those of a link without a scene', async () => {
    const { app, keepScene, leaving, openLink, setModel } = await fresh();
    const kept: ReturnType<typeof keepScene>[] = [];
    leaving.keep = () => kept.push(keepScene());
    openLink({ settings: { ...defaultSettings(), density: 0.2, style: 'paper' } });
    for (const to of ['joined', 'jones', 'extended'] as const) {
      setModel(to);
      expect([ruleSet(app.settings), app.settings.style, app.scene], to).toEqual([to, 'paper', '']);
      // Slime mold has the film and the drawn tubes off, and the other models show what the user chose.
      expect([app.settings.showSlime, app.settings.showTubes], to).toEqual([to !== 'joined', to !== 'joined']);
      expect(app.notice, to).toContain('has values of its own');
      expect(app.notice, to).toContain('Back in the browser');
    }
    expect(kept[0]?.kept.settings.density).toBe(0.2);
  });

  // A reload of the scene on a made version: the newest shapes, also after an old link (ADR 0027).
  it('takes the newest shapes with Reload scene after an old link', async () => {
    const { app, loadPreset, openLink, sceneChanged, sceneNote, setEngine, setModel, startScene } = await fresh();
    const p = presetById('shrinking');
    if (!p) throw new Error('no Shrinking plasmodium');
    const wall: EnvEdit = { kind: 'wall', from: [9, 9], to: [9, 9], radius: 3, grid: [300, 300], boundary: 'dish' };
    const shapes = (shapesAt(p, 0) ?? []).map(() => true);
    openLink({
      settings: p.settings(),
      drawing: { rules: 'joined', scene: p.id, revision: 0, origins: [0], shapes, strokes: [wall] },
    });
    const real = await cpuEngine(structuredClone(app.settings));
    setEngine(real);
    await startScene(real);
    setModel('extended');
    await vi.waitFor(() => {
      expect(real.envList()).toHaveLength(9);
    });
    expect([app.sceneRevision, sceneNote()?.version]).toEqual([0, 'extended']);
    loadPreset('shrinking', 'extended');
    await vi.waitFor(() => {
      expect(real.envList()).toHaveLength(19);
    });
    expect([app.sceneRevision, sceneChanged()]).toEqual([1, false]);
    setEngine(undefined);
  });

  it('keeps the switches of a circuit, also with the newest shapes in place of older ones', async () => {
    const { app, openLink, sceneChanged, setModel, switches } = await fresh();
    for (const id of ['stair-light', 'two-of-three', 'one-plus-one', 'adds-0-to-3']) {
      const p = presetById(id);
      const c = p?.circuit && circuitOf(p.circuit);
      if (!p || !c) throw new Error(id);
      const old = shapesAt(p, 0) ?? [];
      const start = rowOf(c, keptAtStart(c)).row;
      const row = start.replace(/[01]/g, (on) => (on === '1' ? '0' : '1'));
      const shapes = keptFor(
        c,
        old.map(() => true),
        row,
      );
      openLink({ settings: p.settings(), drawing: { scene: id, revision: 0, origins: [0], shapes, strokes: [] } });
      expect(switches()?.row, id).toEqual(row);
      setModel('joined');
      expect([switches()?.row, app.sceneRevision, sceneChanged()], id).toEqual([row, shapeRevision(p), false]);
    }
  });

  // The app lowers a grid in many places, and the Supply reach of Slime mold must follow it: else a larger grid that the user
  // picks later keeps a reach that is too short.
  it('on Slime mold keeps the Supply reach with the grid that the device allows', async () => {
    const {
      app,
      autoTune,
      deviceAdjusted,
      keepScene,
      loadPreset,
      openLink,
      pickGrid,
      returnTo,
      sceneChanged,
      setModel,
    } = await fresh();
    const now = () => [app.settings.resolution, app.settings.supplyReach, sceneChanged()];
    loadPreset('dunes');
    setModel('joined');
    expect(now()).toEqual([768, 1900, false]);
    const visit = keepScene();
    deviceAdjusted('no room', 512);
    expect(now()).toEqual([512, 1300, false]);
    loadPreset('dunes');
    setModel('joined');
    expect(now()).toEqual([512, 1300, false]);
    pickGrid('1024');
    expect(now()).toEqual([1024, 2550, true]);
    void returnTo(visit);
    expect(now()).toEqual([512, 1300, false]);
    openLink({ settings: defaultSettings() });
    setModel('joined');
    expect(now().slice(0, 2)).toEqual([512, 1300]);

    app.maxResolution = 4096;
    loadPreset('dunes');
    setModel('joined');
    const e = await cpuEngine(structuredClone(app.settings));
    autoTune({ tick: () => 512 } as unknown as GridTuner, e, 0, true);
    expect(now()).toEqual([512, 1300, false]);
  });

  it('gives the way back to the grid of before with the Supply reach of a made version', async () => {
    const { app, autoTune, loadPreset, sceneChanged, setModel, undoLowering } = await fresh();
    loadPreset('dunes');
    setModel('joined');
    const e = await cpuEngine(structuredClone(app.settings));
    autoTune({ tick: () => 512 } as unknown as GridTuner, e, 0, true);
    loadPreset('dunes', 'joined');
    undoLowering();
    expect([app.settings.resolution, app.settings.supplyReach, sceneChanged()]).toEqual([768, 1900, false]);
  });

  it('starts a colony as the scene does where the user took its food away', async () => {
    const { app, clearEnvironment, loadPreset, sceneNote, setModel } = await fresh();
    for (const to of ['extended', 'jones'] as const) {
      loadPreset('living-dish');
      setModel(to);
      expect(app.settings.layout, to).toBe('food');
      loadPreset('living-dish');
      clearEnvironment();
      setModel(to);
      expect([app.settings.layout, app.sceneBase?.layout], to).toEqual(['center', 'center']);
      loadPreset('living-dish', sceneNote()?.version); // Reload scene
      expect(app.settings.layout, to).toBe('food');
    }
  });

  it('says what a model loses in a browser without one agent per cell', async () => {
    const { app, loadPreset, openLink, ruleUnavailable, setModel } = await fresh();
    ruleUnavailable();
    const lost = 'the scene runs without that rule, and the colony does not grow';
    loadPreset('living-dish');
    setModel('extended');
    expect(app.notice).toContain(lost);
    setModel('joined');
    expect(app.notice).not.toContain('that rule');
    openLink({ settings: structuredClone(app.settings) });
    setModel('extended');
    expect(app.notice).toContain(lost);
  });

  // Links from before ADR 0144 hold what the switch of that time made: the numbers of the model on the grid of the scene.
  it('opens a link of the switch from before with its Supply reach and its agents', async () => {
    const { addStrain, app, currentDrawing, deviceAdjusted, openLink, removeStrain } = await fresh();
    const old = (id: string, patch: Partial<Settings> = {}) => {
      const p = presetById(id);
      if (!p) throw new Error(id);
      const revision = shapeRevision(p);
      const shapes = (shapesAt(p, revision) ?? []).map(() => true);
      const settings = { ...toJoined(p.settings()), ...patch };
      openLink({ settings, drawing: { scene: id, revision, origins: [0], shapes, strokes: [] } });
    };
    old('siege', { lattice: [2048, 2048], supplyReach: 5050 });
    deviceAdjusted('no room', 1112, [2048, 2048], [1112, 1112]);
    expect(app.settings.supplyReach).toBe(2750);

    old('network', { trailGrowth: 0 });
    addStrain();
    const link = await decodeLink((await encodeLink(structuredClone(app.settings), currentDrawing())).hash);
    if (!link) throw new Error('no link');
    openLink(link);
    expect(app.strainBrought).toEqual([false, false]);
    removeStrain(1);
    expect(app.settings.density).toBe(1.2);
  });

  // The page address is a link: the same agent as a preset does not mean that a preset brought it.
  it('to Slime mold brings no agents, also after a reload', async () => {
    const { app, currentDrawing, loadPreset, openLink, removeStrain, setModel } = await fresh();
    for (const id of ['rival-networks', 'three-strains', 'dunes']) {
      loadPreset(id);
      setModel('joined');
      const link = await decodeLink((await encodeLink(structuredClone(app.settings), currentDrawing())).hash);
      if (!link) throw new Error('no link');
      openLink(link);
      expect(app.strainBrought, id).toEqual(app.settings.strains.map(() => false));
      removeStrain(1);
      expect(app.settings.density, id).toBe(1.2);
    }
  });

  // An old link can hold the growth where it has no effect: a switch of Extended must not turn it into Slime mold.
  it('stays on Extended when a switch would wake the growth of an old link', async () => {
    const { app, loadPreset, setFlow, setRule } = await fresh();
    loadPreset('living-dish');
    Object.assign(app.settings, { collisions: true, density: 0.15 });
    setRule(false);
    expect([ruleSet(app.settings), app.settings.trailGrowth]).toEqual(['extended', 0]);
    expect(app.notice).toContain('only Slime mold has it');
    loadPreset('living-dish');
    app.settings.flow = false;
    setFlow(true);
    expect([ruleSet(app.settings), app.settings.flow, app.settings.trailGrowth]).toEqual(['extended', true, 0]);
    expect(app.notice).toContain('only Slime mold has it');
    app.notice = '';
    setFlow(false);
    setFlow(true);
    expect([app.settings.flow, app.notice]).toEqual([true, '']);
  });

  // The settings effect calls constrain() after each change. It gives growth without a Supply reach one (ADR 0143), so the
  // switch must turn the growth off before.
  it('stays on Extended when the growth of the link has no Supply reach', async () => {
    const { app, loadPreset, setFlow, setRule } = await fresh();
    const after = () => {
      const s = constrain(structuredClone(app.settings));
      return [ruleSet(s), s.trailGrowth, s.supplyReach];
    };
    loadPreset('living-dish');
    Object.assign(app.settings, { flow: false, supplyReach: 0 });
    expect(after()).toEqual(['extended', 0.01, 0]);
    setFlow(true);
    expect(after()).toEqual(['extended', 0, 0]);
    expect(app.notice).toContain('only Slime mold has it');
    loadPreset('living-dish');
    app.notice = '';
    Object.assign(app.settings, { collisions: true, density: 0.15, supplyReach: 0 });
    expect(after()).toEqual(['extended', 0.01, 0]);
    setRule(false);
    expect(after()).toEqual(['extended', 0, 0]);
    expect(app.notice).toContain('only Slime mold has it');
  });

  it('to Slime mold fits the Supply reach to the grid, now and after another grid', async () => {
    const { app, loadPreset, pickGrid, setModel } = await fresh();
    loadPreset('stair-light'); // 270 cells wide, with a reach of 900 of its own
    setModel('joined');
    expect([app.settings.lattice, app.settings.supplyReach]).toEqual([[768, 288], 1900]);
    pickGrid('1024');
    expect(app.settings.supplyReach).toBe(2550);
  });

  it('to Slime mold works in a browser without one agent per cell, and brings a scene of Jones back as it runs there', async () => {
    const { app, loadPreset, ruleUnavailable, sceneChanged, setModel } = await fresh();
    loadPreset('network');
    ruleUnavailable();
    setModel('joined');
    expect(ruleSet(app.settings)).toBe('joined');
    setModel('jones');
    expect([ruleSet(app.settings), app.notice]).toEqual([
      'joined',
      'The Jones model needs one agent per cell, and this browser cannot run it.',
    ]);
    setModel('extended');
    expect([ruleSet(app.settings), app.settings.density]).toEqual(['extended', 0.15]);
    expect(sceneChanged()).toBe(false);
  });

  // Only the extended model's sensors check walls on their way (ADR 0020): the Maze's walls act differently in Jones.
  it('to Jones says that drawn walls no longer block the sensors', async () => {
    const { app, loadPreset, setModel } = await fresh();
    loadPreset('maze');
    setModel('jones');
    expect(app.notice).toBe(`${made('Maze', 'Jones')} The walls stop agents, but they do not block sensors.`);
  });

  // The Jones model has no slime (ADR 0055, decision 10): painted slime stays in the drawing, and the notice says that
  // it is gone until the extended model runs again.
  it('to Jones says that painted slime is gone until another model runs', async () => {
    const { app, drawn, loadPreset, setEngine, setModel, startScene } = await fresh();
    loadPreset('network');
    setModel('extended');
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    engine.paint({ kind: 'slime', from: [100, 100], to: [140, 100], radius: 5 });
    expect(drawn('slime')).toBe(true);
    setModel('jones');
    expect(app.notice).toContain(' The painted slime is gone until you leave the Jones model.');
    // The stroke stays in the drawing, so a link holds it.
    expect(drawn('slime')).toBe(true);
    setEngine(undefined);
  });

  it('to Jones is not possible without the rule, and changes nothing then', async () => {
    const { app, loadPreset, ruleUnavailable, setModel } = await fresh();
    loadPreset('two-strains');
    ruleUnavailable();
    const before = structuredClone(app.settings);
    setModel('jones');
    expect(app.settings).toEqual(before);
    expect(app.notice).toBe('The Jones model needs one agent per cell, and this browser cannot run it.');
  });

  it('is undone by Reload scene, which restores the model of the scene', async () => {
    const { app, loadPreset, sceneChanged, setModel } = await fresh();
    for (const id of ['network', 'three-strains', 'light']) {
      loadPreset(id);
      const model = app.settings.model;
      setModel(model === 'jones' ? 'extended' : 'jones');
      loadPreset(id); // the card's Reload scene
      expect([app.settings.model, sceneChanged()], id).toEqual([model, false]);
    }
  });
});

describe('the tools of the model', () => {
  // Both models have every tool but Slime (ADR 0044, ADR 0055), so no load and no switch of the model changes the
  // selected tool. The Slime tool goes with the slime of the model (keepTool(), above).
  it('stay selected when a scene loads, the model switches or a link opens', async () => {
    const { app, loadPreset, openLink, setModel } = await fresh();
    for (const tool of ['light', 'food'] as const) {
      loadPreset('light');
      app.tool = tool;
      loadPreset('network');
      expect(app.tool).toBe(tool);
      setModel('extended');
      setModel('jones');
      expect(app.tool).toBe(tool);
      openLink({ settings: sceneOf('network') });
      openLink({ settings: sceneOf('light') });
      expect(app.tool).toBe(tool);
    }
  });

  // App.svelte's settings effect: constrain() turns a Jones model with a value Jones does not have into Extended, or
  // binds it, and adopt() writes only what changed.
  it('follow what adopt() writes, and adopt() writes only what changed', async () => {
    const { adopt, app, loadPreset } = await fresh();
    loadPreset('network');
    const strains = app.settings.strains;
    app.tool = 'light';
    const a = app.settings.strains[0];
    if (!a) throw new Error('no strain');
    a.decay = 0.05;
    adopt(constrainedJones(app.settings));
    expect(app.settings.scentDecay).toBe(0.05);
    expect(app.settings.strains).toBe(strains); // the strains held the bound values already
    expect(app.tool).toBe('light');
    adopt({ ...structuredClone(app.settings), model: 'extended', diffusion: 2 });
    expect([app.settings.model, app.settings.diffusion]).toEqual(['extended', 2]);
    app.tool = 'light';
    adopt(structuredClone(app.settings));
    expect(app.tool).toBe('light');
  });

  // The legend of the scent and the notice of the switch ask whether light is drawn (drawn()).
  it('know whether light is drawn, in both models, before and after the engine starts', async () => {
    const { app, clearEnvironment, drawn, loadPreset, setEngine, setModel, startScene } = await fresh();
    const lightDrawn = () => drawn('light');
    loadPreset('light');
    expect(lightDrawn()).toBe(true);
    setModel('jones');
    expect(lightDrawn()).toBe(true); // the light stays drawn
    loadPreset('network');
    expect(lightDrawn()).toBe(false);
    const canvas = { width: 1600, height: 1000 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    expect(lightDrawn()).toBe(false);
    engine.paint({ kind: 'light', from: [100, 100], to: [100, 100], radius: 5 });
    expect(lightDrawn()).toBe(true);
    clearEnvironment();
    expect(lightDrawn()).toBe(false);
    setEngine(undefined);
  });
});

// A shared link of the Jones model holds only Jones' values, and a link from before the model switch opens as Jones
// only if the Jones model runs it as it was made (ADR 0022, decision 24).
describe('a link and the model', () => {
  it('of every scene, from before the model switch, opens with the scene unchanged', async () => {
    // The Voronoi diagram came after the switch (ADR 0048), with a repellent and a mean window that a link of before
    // cannot hold: no link to it is older. The slime circuits came later too (ADR 0121, ADR 0122).
    for (const { id } of PRESETS.filter((x) => x.id !== 'voronoi' && !x.gate && !x.circuit)) {
      const p = beforeMove(id); // the switch is older than every move of a scene (ADR 0147)
      const { app, openLink, sceneChanged } = await fresh();
      const { model: _, coveredFood: __, coveredFoodFactor: ___, trailSaturation: ____, ...now } = p.settings();
      // Before the switch the scenes of Jones weighed food with +1, also the repelling ones (jones() in presets.ts).
      const jones = p.settings().model === 'jones';
      const old = { ...now, strains: now.strains.map((st) => (jones ? { ...st, food: 1 } : st)) };
      // A link of that day holds revision 0 of the scene's shapes (ADR 0027).
      const shapes = (shapesAt(p, 0) ?? []).map(() => true);
      const drawing = { scene: p.id, revision: 0, origins: now.strains.map((_s, i) => i), shapes };
      const hash = await encodeLink(old as unknown as Settings, { ...drawing, strokes: [] });
      const link = await decodeLink(hash.hash);
      if (!link) throw new Error(p.id);
      openLink(link);
      // Its settings are the scene's; only a scene whose shapes changed since is changed, by those shapes. The version of
      // before a move keeps the shapes of its link.
      const other = shapeRevision(p) > 0 && !p.earlier;
      expect([app.settings.model, sceneChanged(), app.envChanged], p.id).toEqual([p.settings().model, other, other]);
    }
  });
});

function sceneOf(id: string): Settings {
  const s = presetById(id)?.settings();
  if (!s) throw new Error(`no preset ${id}`);
  return s;
}

/** The settings as App.svelte's settings effect leaves them (constrain()). */
function constrainedJones(s: Settings): Settings {
  return constrain(structuredClone(s));
}

// The view without controls, for a film of the screen (ADR 0123).
describe('hidden controls', () => {
  it('keep the grid: the check at the start never lowers it then', async () => {
    const { app, hideControls, showControls } = await fresh();
    expect(app.gridPicked).toBe(false);
    hideControls();
    expect([app.hideUi, app.gridPicked]).toEqual([true, true]);
    showControls();
    expect([app.hideUi, app.gridPicked]).toEqual([false, true]);
  });

  it('let a notice wait until it can be read', async () => {
    const { app, hideControls, showControls, showNotice } = await fresh();
    showNotice('before', 5000);
    hideControls();
    vi.advanceTimersByTime(60_000);
    expect(app.notice).toBe('before');
    showNotice('meanwhile', 5000);
    vi.advanceTimersByTime(60_000);
    showControls();
    vi.advanceTimersByTime(4900);
    expect(app.notice).toBe('meanwhile');
    vi.advanceTimersByTime(200);
    expect(app.notice).toBe('');
  });

  it('stay while a film is made or the test of this computer runs', async () => {
    const { app, hideControls } = await fresh();
    for (const busy of ['filming', 'testing'] as const) {
      app[busy] = true;
      hideControls();
      expect(app.hideUi).toBe(false);
      app[busy] = false;
    }
    hideControls();
    expect(app.hideUi).toBe(true);
  });

  it('go back to the grid from before the check, whose largest grid counts again', async () => {
    const { app, undoLowering } = await fresh();
    const before = [app.settings.resolution, app.maxResolution];
    undoLowering(); // nothing was lowered
    expect([app.settings.resolution, app.maxResolution]).toEqual(before);
    app.lowered = { from: 3072, to: 1536, max: 4096 };
    [app.settings.resolution, app.maxResolution] = [1536, 1536];
    undoLowering();
    expect([app.settings.resolution, app.settings.lattice, app.maxResolution]).toEqual([3072, null, 4096]);
    expect([app.gridPicked, app.lowered]).toEqual([true, undefined]);
    app.lowered = { from: [2048, 2048], to: 2048, max: 4096 };
    undoLowering();
    expect(app.settings.lattice).toEqual([2048, 2048]);
  });
});

// ADR 0124.
describe('Full power', () => {
  /** The storage of a browser, which outlives a page. */
  function storage(refuse = false) {
    const held = new Map<string, string>();
    const no = () => {
      throw new DOMException('no', 'SecurityError');
    };
    return {
      held,
      getItem: refuse ? no : (k: string) => held.get(k) ?? null,
      setItem: refuse ? no : (k: string, v: string) => held.set(k, v),
      removeItem: refuse ? no : (k: string) => held.delete(k),
    };
  }
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is off at first, stays on after a reload, and is in no link', async () => {
    const kept = storage();
    vi.stubGlobal('localStorage', kept);
    const first = await fresh();
    expect(first.app.fullPower).toBe(false);
    first.loadPreset('closed-rim');
    const link = await encodeLink(first.app.settings, first.currentDrawing());
    first.setFullPower(true);
    expect(await encodeLink(first.app.settings, first.currentDrawing())).toEqual(link);
    const second = await fresh();
    expect(second.app.fullPower).toBe(true);
    second.setFullPower(false);
    expect([(await fresh()).app.fullPower, kept.held.size]).toEqual([false, 0]);
  });

  it('lasts for the page where the browser refuses its storage', async () => {
    vi.stubGlobal('localStorage', storage(true));
    const { app, setFullPower } = await fresh();
    expect(app.fullPower).toBe(false);
    setFullPower(true);
    expect(app.fullPower).toBe(true);
    expect((await fresh()).app.fullPower).toBe(false);
  });

  it('goes off with a lost device, once, and changes nothing else', async () => {
    const kept = storage();
    vi.stubGlobal('localStorage', kept);
    const { app, powerFailed, setEngine, setFullPower } = await fresh();
    expect(powerFailed()).toBe('');
    setFullPower(true);
    const apply = vi.fn(() => Promise.resolve());
    setEngine({ apply } as unknown as Engine);
    expect(powerFailed()).toBe(' Full power is off now.');
    expect([app.fullPower, kept.held.size, powerFailed()]).toEqual([false, 0, '']);
    expect(apply).not.toHaveBeenCalled(); // the device is gone
  });

  it('ends the check at the start', async () => {
    const { app, autoTune, loadPreset, setFullPower } = await fresh();
    const { GridTuner } = await import('./tune');
    loadPreset('three-strains');
    setFullPower(true);
    const tuner = new GridTuner();
    const e = {
      settings: app.settings,
      canvas: { width: 1280, height: 720 },
      busy: false,
      restarts: 0,
      frames: 0,
      sim: { step: 0 },
      budget: { requested: 0, idleFrames: 0, idleMs: 0 },
    };
    autoTune(tuner, e as unknown as Parameters<typeof autoTune>[1], 0, true);
    expect([tuner.running, app.gridPicked, app.lowered]).toEqual([false, false, undefined]);
  });

  it('brings back what the check at the start took', async () => {
    const { app, loadPreset, sceneChanged, setFullPower } = await fresh();
    loadPreset('three-strains');
    app.lowered = { from: 1536, to: 768, max: 4096 };
    [app.settings.resolution, app.maxResolution] = [768, 768];
    loadPreset('dunes'); // at most 768 cells too
    expect(app.settings.resolution).toBe(768);
    setFullPower(true);
    expect([app.settings.resolution, app.maxResolution, app.lowered]).toEqual([1536, 4096, undefined]);
    expect(sceneChanged()).toBe(presetById('dunes')?.settings().resolution !== 1536);
  });

  it('brings back the lattice and the grid that the memory took, unless the user chose another since', async () => {
    const { app, deviceAdjusted, loadPreset, pickGrid, sceneChanged, setFullPower } = await fresh();
    loadPreset('closed-rim');
    deviceAdjusted('no room', 1024, [1536, 1536]);
    // It did not hold the next one either: the way back is the first grid.
    deviceAdjusted('still no room', 768);
    expect([app.settings.lattice, app.settings.resolution]).toEqual([null, 768]);
    expect(app.notice).toBe('still no room');
    setFullPower(true);
    expect([app.settings.lattice, app.lostLattice, sceneChanged()]).toEqual([[1536, 1536], null, false]);
    expect(app.notice).toBe(''); // it says what is no longer true

    setFullPower(false);
    pickGrid('3840');
    deviceAdjusted('no room', 3072);
    expect(app.settings.resolution).toBe(3072);
    setFullPower(true);
    expect([app.settings.resolution, app.maxResolution]).toEqual([3840, 4096]);

    setFullPower(false);
    deviceAdjusted('no room', 2048);
    pickGrid('1024');
    setFullPower(true);
    expect(app.settings.resolution).toBe(1024);
  });

  it('gives the engine its budget, and fits the grid again when it goes off', async () => {
    const { app, setEngine, setFullPower } = await fresh();
    const apply = vi.fn(() => Promise.resolve());
    const engine = { apply, fit: (s: Settings) => s, fullPower: false } as unknown as Engine;
    setEngine(engine);
    setFullPower(true);
    expect([engine.fullPower, apply.mock.calls.length]).toEqual([true, 0]);
    setFullPower(false);
    expect(engine.fullPower).toBe(false);
    expect(apply).toHaveBeenCalledWith(constrain(structuredClone({ ...app.settings })));
  });

  it('goes to the next smaller grid of the same shape when it goes off, and back', async () => {
    const { app, loadPreset, pickGrid, setEngine, setFullPower } = await fresh();
    let most = 3072;
    const apply = vi.fn((_: Settings) => Promise.resolve());
    const fit = (s: Settings, full: boolean) =>
      s.lattice && Math.max(...s.lattice) <= (full ? 4096 : most) ? s : { ...s, lattice: null };
    setEngine({ apply, fit, load: () => undefined, fullPower: false } as unknown as Engine);
    loadPreset('closed-rim');
    setFullPower(true);
    pickGrid('3840x2160');
    setFullPower(false);
    expect(app.settings.lattice).toEqual([3072, 1728]);
    expect(apply.mock.lastCall?.[0].lattice).toEqual([3072, 1728]);
    expect(app.notice.replaceAll('\u00a0', ' ')).toBe(
      'Without Full power the app cannot hold a lattice of 3840 × 2160 cells. The scene runs on 3072 × 1728 cells.',
    );
    setFullPower(true);
    expect([app.settings.lattice, app.notice]).toEqual([[3840, 2160], '']);

    // Upright, as a film for Shorts.
    pickGrid('2160x3840');
    setFullPower(false);
    expect(app.settings.lattice).toEqual([1728, 3072]);
    // This one fits, and the engine deals with the lattice of a scene.
    app.notice = '';
    setFullPower(true);
    pickGrid('2048x1152');
    setFullPower(false);
    expect([app.settings.lattice, app.notice]).toEqual([[2048, 1152], '']);
    loadPreset('closed-rim');
    most = 1024;
    setFullPower(true);
    setFullPower(false);
    expect([app.settings.lattice, app.notice]).toEqual([[1536, 1536], '']);
  });
});

it('tells of agents that were cut, together with a grid that was lowered just before (ADR 0124)', async () => {
  const { agentsCut, app, deviceAdjusted, showNotice } = await fresh();
  agentsCut('Few agents.');
  expect(app.notice).toBe('Few agents.');
  deviceAdjusted('Lowered.', 1024);
  agentsCut('Few agents.');
  expect(app.notice).toBe('Lowered. Few agents.');
  showNotice('Something else.');
  agentsCut('Few agents.');
  expect(app.notice).toBe('Few agents.');
});

// Back in the browser (ADR 0125): App.svelte keeps the scene that goes (`leaving.keep`) and hands it back (returnTo()).
describe('a scene that comes back', () => {
  const painted: EnvEdit = {
    kind: 'food',
    from: [100, 100],
    to: [100, 100],
    radius: 8,
    grid: [384, 384],
    boundary: 'dish',
  };

  it('has its settings and its drawing again, and the view of now', async () => {
    const { app, currentDrawing, keepScene, leaving, loadPreset, returnTo, sceneChanged, setEngine, startScene } =
      await fresh();
    loadPreset('rival-networks');
    const canvas = { width: 800, height: 600 } as HTMLCanvasElement;
    const engine = await Engine.create(canvas, structuredClone(app.settings), undefined, new CpuBackend());
    setEngine(engine);
    await startScene(engine);
    engine.paint({ kind: 'food', from: [100, 100], to: [100, 100], radius: 8 });
    app.settings.speed = 60;
    const drawing = currentDrawing();
    expect([drawing.strokes.length, app.envChanged]).toEqual([1, true]);

    let visit: ReturnType<typeof keepScene> | undefined;
    leaving.keep = () => (visit = keepScene());
    loadPreset('siege');
    expect(app.notice).toBe('Siege is loaded. Back in the browser brings your drawing back.');
    expect([app.scene, currentDrawing().strokes.length, sceneChanged()]).toEqual(['siege', 0, false]);
    app.settings.showScent = true;
    if (!visit) throw new Error('not kept');
    await returnTo(visit);
    expect([app.scene, app.settings.speed, app.settings.showScent]).toEqual(['rival-networks', 60, true]);
    expect(currentDrawing().strokes).toEqual(drawing.strokes);
    expect([app.envChanged, sceneChanged()]).toEqual([true, true]);
    setEngine(undefined);
  });

  it('is named in a notice with what comes back and what is gone, until the next scene', async () => {
    const { agentsPlaced, app, leaving, loadPreset, setEngine } = await fresh();
    const engine = { restarts: 3 } as unknown as Engine;
    Object.assign(engine, { load: () => Promise.resolve(), clearEnvironment: () => undefined });
    setEngine(engine);
    leaving.keep = () => undefined;
    app.envChanged = true;
    loadPreset('siege');
    expect(app.notice).toBe('Siege is loaded. Back in the browser brings your drawing back.');
    loadPreset('food-ring');
    expect(app.notice).toBe('');

    agentsPlaced(engine);
    loadPreset('siege');
    expect(app.notice).toBe('Siege is loaded. The agents that you placed are gone.');
    engine.restarts++;
    loadPreset('food-ring');
    expect(app.notice).toBe('');

    // A notice of something else stays.
    app.notice = 'Something else.';
    loadPreset('siege');
    expect(app.notice).toBe('Something else.');
    setEngine(undefined);
  });

  it('comes back before the engine exists, on a grid that this device runs by now', async () => {
    const { app, currentDrawing, keepScene, loadPreset, openLink, returnTo } = await fresh();
    const settings = presetById('dunes')?.settings() ?? defaultSettings();
    settings.resolution = 2048;
    const drawing = { scene: 'dunes', revision: 0, origins: [0], shapes: [], strokes: [painted] };
    openLink({ settings, drawing });
    const visit = keepScene();
    loadPreset('siege');
    app.maxResolution = 1024;
    void returnTo(visit);
    expect([app.scene, app.settings.resolution, app.envChanged]).toEqual(['dunes', 1024, true]);
    expect(currentDrawing().strokes).toEqual([painted]);
    loadPreset('siege');
    expect(app.notice).not.toContain('Back in the browser'); // nothing keeps the scene here
  });
});

it('loads a scene for the show on a grid that this device holds, without the notice of the scene before', async () => {
  const { app, loadShown } = await fresh();
  const cyclones = presetById('cyclones');
  if (!cyclones) throw new Error('no scene');
  app.notice = 'It was about another scene.';
  void loadShown(cyclones, { resolution: 1536, slimeLife: 0 });
  expect([app.scene, app.settings.resolution, app.settings.slimeLife, app.notice]).toEqual(['cyclones', 1536, 0, '']);
  app.maxResolution = 1024;
  void loadShown(cyclones, { resolution: 1536 });
  expect(app.settings.resolution).toBe(1024);
});

// The show keeps the grid that a scene ran on for its next turn (gridOf()). On Slime mold the Supply reach goes along:
// loadShown() fits no reach to a lattice, so the scene would run with the reach of the larger one (ADR 0143, ADR 0147).
it('a scene of the show on Slime mold comes back on the smaller lattice of its first turn, with its Supply reach', async () => {
  const { app, deviceAdjusted, loadShown } = await fresh();
  const paris = presetById('city-paris');
  if (!paris) throw new Error('no scene');
  void loadShown(paris, {});
  deviceAdjusted('no room', 768, [1024, 1024], [800, 800]);
  const ran = gridOf(app.settings);
  expect([ran.lattice, ran.supplyReach]).toEqual([[800, 800], 2000]);
  void loadShown(paris, ran);
  expect([app.settings.lattice, app.settings.supplyReach]).toEqual([[800, 800], 2000]);
});
