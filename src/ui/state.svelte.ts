import { tick } from 'svelte';
import type { Engine } from '../engine/engine';
import type { EnvTool, Pole } from '../engine/types';
import { strokeOn } from '../engine/environment';
import { strainAgents } from '../engine/pack';
import { foodStrokes } from '../engine/sites';
import { growsOnTrail } from '../engine/joined';
import { agentCount, gridOf, gridSize } from '../engine/sizing';
import { slimeSteps } from '../engine/slime';
import { supplyOn } from '../engine/supply';
import {
  circuitOf,
  keptAtStart,
  keptFor,
  onlySwitches,
  rowOf,
  strokesFor,
  type Circuit,
  type Row,
} from '../model/circuits';
import { onlyInputs, withInputs, type Bits } from '../model/gate';
import { drawingOf, kindsOf, type Drawing } from '../model/link';
import {
  crownLevers,
  defaultSettings,
  JOINED_LOOK,
  JOINED_MODEL,
  JONES_DENSITY,
  longSide,
  MAX_STRAINS,
  PALETTE,
  reachOn,
  RESOLUTIONS,
  RULE_SET_NAME,
  ruleSet,
  sameLattice,
  strainLike,
  withoutRule,
  withRule,
  type Lattice,
  type Layout,
  type Model,
  type RuleSet,
  type Settings,
  type Strain,
} from '../model/params';
import {
  latticeText,
  presetById,
  RULE_MISSING_NOTICE,
  ruleOffNotice,
  shapeRevision,
  shapesAt,
  usesRule,
  ownVersion,
  versionFor,
  versionOf,
  type Preset,
} from '../model/presets';
import { derive } from '../model/derive';
import { fmt, letter, list, modelChanged, sameBehaviour } from '../model/scene';
import {
  agentsOf,
  brought,
  copied,
  grows,
  holdsRelation,
  holdsWholeGrid,
  LEVEL,
  levelOf,
  MOST_AGENTS,
  MOST_ONE,
  needsMixed,
  population,
  presetOf,
  presetsFor,
  relate,
  relationFor,
  RELATIONS,
  removed,
  sharePool,
  SPOTS,
  takePreset,
  withPreset,
  withRelation,
  worldOf,
  type RelationId,
  type StrainPreset,
} from '../model/strain-presets';
import type { Link } from '../model/url';
import { latticeResolution, type GridTuner } from './tune';
import { readingMs } from './reading';

export const TOOLS = [
  { id: 'pan', key: '1', label: 'Move', help: 'Drag to move the view. Scroll or pinch to zoom.' },
  {
    id: 'inoculate',
    key: '2',
    label: 'Inoculate',
    help: 'Hold to place agents of the selected strain. The tool uses only dead agents.',
  },
  {
    id: 'food',
    key: '3',
    label: 'Food',
    help: 'Place oat flakes. Food releases an attracting scent. Hold Shift and click two points for a straight line.',
  },
  {
    id: 'light',
    key: '4',
    label: 'Light',
    help: 'Shine light. Physarum flees from it. Lit cells release a repellent that spreads. Hold Shift and click two points for a straight line.',
  },
  {
    id: 'wall',
    key: '5',
    label: 'Wall',
    help: 'Draw walls that agents cannot cross or sense through. Agents under a new wall go where the Cut tool sends them. Hold Shift and click two points for a straight line.',
  },
  {
    id: 'erase',
    key: '6',
    label: 'Erase',
    help: 'Remove food, light, walls, electrodes and slime. Hold Shift and click two points for a straight line.',
  },
  {
    id: 'cut',
    key: '7',
    label: 'Cut',
    help: 'Wound the network. The agents of the wound go back into their own colony, next to it, and the wound closes from the edge. With Growth and shrinkage they die instead. In the Jones model they go to random places, and the trail stays.',
  },
  {
    id: 'electrode',
    key: '8',
    label: 'Electrode',
    help: 'Place the poles of an electric current. Physarum grows toward the cathode. The cathode releases an attractant and the anode a repellent, both with Electrode strength. Choose the pole beside the brush. Hold Shift and click two points for a straight line.',
  },
  {
    id: 'slime',
    key: '9',
    label: 'Slime',
    help: 'Coat the ground with slime, as a colony leaves it where it was. Painted slime ages as the slime of a colony does: it is gone after the Slime life time. Hold Shift and click two points for a straight line.',
  },
] as const;

export type Tool = (typeof TOOLS)[number]['id'];

/**
 * What the Jones model calls the tools that paint and erase light (ADR 0044). Jones' papers have repellent sources,
 * such as salt or a current source: a value below 0 in the lattice of the trail (Jones and Adamatzky 2015, Sec. 4.1;
 * Tsuda et al. 2012, p. 10). Their light is another rule, which this app does not have (Jones and Adamatzky 2012,
 * p. 7).
 */
const JONES_TOOLS: Partial<Record<Tool, { label?: string; help: string }>> = {
  light: {
    label: 'Repellent',
    help: 'Place a repellent source, such as salt or a current source. It puts a value below 0 into Jones’ trail map, and agents turn away from it. Hold Shift and click two points for a straight line.',
  },
  erase: {
    help: 'Remove food, repellent, walls and electrodes. Hold Shift and click two points for a straight line.',
  },
};

const INOCULATE_FAR = 'With Supply reach, slime that has no way of plasm to a food dies soon.';

/** The settings that decide which tools there are, and what they say (toolsFor()). */
type ToolSettings = Pick<Settings, 'model' | 'slimeLife' | 'flow' | 'supplyReach'>;

/**
 * The tools as the settings have them: the same tools and keys in both models, with the names of JONES_TOOLS in Jones.
 * The Slime tool is there only while the model has slime (ADR 0055, decision 7): in the extended model with a Slime
 * life time above 0.
 */
export const toolsFor = (s: ToolSettings): readonly { id: Tool; key: string; label: string; help: string }[] => {
  const there = slimeSteps(s) > 0 ? TOOLS : TOOLS.filter((t) => t.id !== 'slime');
  // With a supply from the foods the agents of the tool may die at once (ADR 0132).
  const tools = supplyOn(s)
    ? there.map((t) => (t.id === 'inoculate' ? { ...t, help: `${t.help} ${INOCULATE_FAR}` } : t))
    : there;
  return s.model === 'jones' ? tools.map((t) => ({ ...t, ...JONES_TOOLS[t.id] })) : tools;
};

/**
 * Selects the first tool when the settings do not have the selected one (toolsFor()): the Slime tool goes with the
 * slime of the model. Every other tool is there with every setting. App.svelte calls this when the settings change.
 */
export function keepTool(s: ToolSettings) {
  if (!toolsFor(s).some((t) => t.id === app.tool)) app.tool = TOOLS[0].id;
}

/** The kind of stroke that a tool paints, or undefined for a tool that paints none: the Electrode tool paints its pole. */
export function strokeKind(tool: Tool, pole: Pole): EnvTool | undefined {
  if (tool === 'electrode') return pole;
  const paints = tool === 'food' || tool === 'light' || tool === 'wall' || tool === 'erase' || tool === 'slime';
  return paints ? tool : undefined;
}

/** "light" as a model names it in a sentence: Jones' repellent (ADR 0044), or this app's light. */
export const lightName = (model: Model) => (model === 'jones' ? 'repellent' : 'light');

/**
 * The label of Clear, with what it removes as the settings name it: light is Jones' repellent, and slime is there only
 * while the model has it (ADR 0055, decision 7: Clear clears every stamp).
 */
export const clearLabel = (s: ToolSettings) =>
  `Clear food, ${lightName(s.model)}, walls${slimeSteps(s) > 0 ? ', electrodes and slime' : ' and electrodes'}`;

/** The names of the start layouts in the panel and in the notices. */
export const LAYOUT_LABEL: Record<Layout, string> = {
  mixed: 'Mixed everywhere',
  bands: 'Side by side',
  sectors: 'Pie slices',
  colonies: 'One colony each',
  ring: 'Ring',
  center: 'Center spot',
  empty: 'Empty (inoculate)',
  food: 'On food or start, one colony each',
  line: 'Vertical line',
};

export const LEARN_TABS = ['Physarum', 'The model', 'Controls', 'Scenes', 'About'] as const;

export type LearnTab = (typeof LEARN_TABS)[number];

export interface Stats {
  fps: number;
  stepsPerSecond: number;
  step: number;
  alive: number[];
  /** Engine.restarts when `alive` was counted, −1 before the first count: the run whose agents it counts. */
  run: number;
}

export interface AppState {
  settings: Settings;
  /** Id of the loaded preset; empty for settings from a link that names no scene this app can read (docs/adr/0021). */
  scene: string;
  /** The model of the version that is loaded (versionOf(), ADR 0138, ADR 0144); undefined for the scene of today. */
  sceneVersion: RuleSet | undefined;
  /** The settings the scene loaded with, to tell whether a model parameter changed since. */
  sceneBase: Settings | undefined;
  /**
   * The revision of the scene's shapes that the engine's list holds (presets.ts `envHistory`, ADR 0027): the newest
   * after a preset load, a shared link's own after the link. A revision other than the newest is a change of the scene.
   */
  sceneRevision: number;
  /**
   * Food, light or walls differ from the loaded scene's shapes: after a Clear, a recorded stroke or a sweep that
   * deleted a shape (Engine.matches). Kept in step with the engine's edit list (setEngine()).
   */
  envChanged: boolean;
  /**
   * Counts changes of the food, light and walls: the engine changes its edit list outside Svelte (Engine.onEdits),
   * and the page address follows this count (App.svelte).
   */
  envVersion: number;
  /**
   * For each strain, its index in the loaded scene, or −1 for a strain added since. Removing a strain moves the
   * later ones up a letter, so the scene card finds each strain's role here.
   */
  strainOrigin: number[];
  /**
   * For each strain, whether a preset gave it its agents (ADR 0118): removing it takes them away again. The agents of
   * another strain go to those that stay.
   */
  strainBrought: boolean[];
  /**
   * For each added strain, the relation to the strains before it that the app chose (ADR 0118). While its weights still
   * are that relation, a pick of another preset sets the relation of the new one (relateAgain()).
   */
  strainRelation: (RelationId | undefined)[];
  /** The start layout that a preset replaced with Mixed (startFor()). The next preset that works from it gets it back. */
  layoutBefore: Layout | undefined;
  /** The agents per cell that the strains want, as the last preset or removal left them (strainWants()). */
  wants: Wants | undefined;
  /** Settings → Scene is open (kept while the panel is hidden). */
  sceneSection: boolean;
  /** "About this scene" in the scene card is open. */
  sceneAbout: boolean;
  tool: Tool;
  /** Brush radius in CSS pixels. */
  brush: number;
  /** Strain placed by the inoculate tool. */
  strain: number;
  /** The pole that the Electrode tool paints (ADR 0047). */
  pole: Pole;
  paused: boolean;
  panel: boolean;
  learn: boolean;
  /** The dialog Scenes is open (ADR 0125). */
  scenes: boolean;
  learnTab: LearnTab;
  /** All controls are hidden, for a film of the screen (ADR 0123): hideControls(), showControls(). */
  hideUi: boolean;
  /** The names and the results over the picture stay while the controls are hidden, and lie in a film. */
  names: boolean;
  /** The card Video is open, in place of the settings (ADR 0123). */
  video: boolean;
  /** A film is being made, from the click on: settings, keys and tools rest, also while the dialog for its file is open. */
  filming: boolean;
  /** The view Nebula makes a film (ADR 0129). It stays open, unlike with `filming`, and the address waits for the end. */
  nebulaFilm: boolean;
  /** The page went to full screen for a film, not by the browser's own key: it leaves it with the controls. */
  fullScreen: boolean;
  /**
   * The real rail network of the scene is drawn over the simulation (Preset.rails, ui/Rails.svelte). A view option,
   * as hideUi: no part of the settings, of a scene or of a link.
   */
  rails: boolean;
  /** The opacity of the rail network, 0 to 1. */
  railsOpacity: number;
  error: string;
  /** Short message shown for a few seconds. */
  notice: string;
  /** Largest grid this device runs smoothly (lowered by the startup check in App.svelte). */
  maxResolution: number;
  /** The user picked a grid in the panel; the startup check never lowers it then. */
  gridPicked: boolean;
  /** The app may use more memory and never lowers the grid for speed (ADR 0124): setFullPower(). In no link. */
  fullPower: boolean;
  /** The test of this computer runs (ui/bench): settings, keys and tools rest. */
  testing: boolean;
  /** The startup check lowered the grid: from which one, to which, and the largest grid before (undoLowering()). */
  lowered: { from: number | Lattice; to: number; max: number } | undefined;
  /**
   * The lattice of the loaded scene that this device could not hold (ADR 0026), or null. The scene then runs on a grid
   * shaped like the screen, as with a grid the device lowered, or with the joined rules on a smaller lattice of the same
   * shape (ADR 0143). The panel says so without a way back that fails.
   */
  lostLattice: Lattice | null;
  /**
   * The settings as a shared link opened them, until a preset loads: while they and the drawing stay as the link has
   * them, the scene card says that the link changes the scene, not the user (linkUnchanged()).
   */
  linkBase: Settings | undefined;
  /** The backend supports one agent per cell (WebGL2 needs EXT_float_blend). */
  canCollide: boolean;
  /**
   * The Agents per cell that a switch to the rule of one agent per cell replaced with Jones' value (setRule(),
   * ADR 0063): a switch back puts it back while Agents per cell is still Jones' value. Undefined after
   * that switch back and after a new scene or a link.
   */
  densityBeforeRule: number | undefined;
  stats: Stats;
}

/** Population of the strains: Agents per cell, and the share of each. */
interface Population {
  density: number;
  shares: number[];
}

/**
 * Agents per cell that each strain wants, from before a cut to the limit, and the population that they led to: while it
 * runs, they hold. `base` is the population before the first preset.
 */
interface Wants extends Population {
  agents: number[];
  base: Population & { agents: number[] };
}

const POWER_KEY = 'physarum.full-power';

/** Whether this browser keeps Full power on (ADR 0124). A browser can refuse the storage: then it lasts for the page. */
function storedPower(): boolean {
  try {
    return localStorage.getItem(POWER_KEY) === 'on';
  } catch {
    return false;
  }
}

function storePower(on: boolean) {
  app.fullPower = on;
  try {
    if (on) localStorage.setItem(POWER_KEY, 'on');
    else localStorage.removeItem(POWER_KEY);
  } catch {
    // Without a storage the switch lasts for the page.
  }
}

/** Reactive UI state shared by all components. The engine itself is not reactive. */
export const app = $state<AppState>({
  settings: defaultSettings(),
  scene: '',
  sceneVersion: undefined,
  sceneBase: undefined,
  sceneRevision: 0,
  envChanged: false,
  envVersion: 0,
  strainOrigin: [],
  strainBrought: [],
  strainRelation: [],
  layoutBefore: undefined,
  wants: undefined,
  sceneSection: true,
  sceneAbout: false,
  tool: 'pan',
  brush: 18,
  strain: 0,
  pole: 'cathode',
  paused: false,
  panel: true,
  learn: false,
  scenes: false,
  learnTab: 'Physarum',
  hideUi: false,
  names: false,
  video: false,
  filming: false,
  nebulaFilm: false,
  fullScreen: false,
  rails: false,
  railsOpacity: 0.6,
  error: '',
  notice: '',
  maxResolution: 4096,
  gridPicked: false,
  fullPower: storedPower(),
  testing: false,
  lowered: undefined,
  lostLattice: null,
  linkBase: undefined,
  canCollide: true,
  densityBeforeRule: undefined,
  stats: { fps: 0, stepsPerSecond: 0, step: 0, alive: [], run: -1 },
});

/**
 * What the user last chose for the picture of the tubes and for the film of the slime. A scene can open without them, as
 * Living dish does (ADR 0133): the choice of the user comes back with the next scene.
 */
const ownView = { showTubes: true, showSlime: true };

const sceneOf = ({ scene, sceneVersion }: Pick<AppState, 'scene' | 'sceneVersion'>) => {
  const p = presetById(scene);
  return p && versionOf(p, sceneVersion);
};

/** The loaded scene, with the settings of the version that is loaded (ADR 0138). Undefined without a scene. */
export const sceneNow = () => sceneOf(app);

/** The choices of the view that belong to the user, not to a scene: they stay in `s`, the settings of the scene `to`. */
function keepView(s: Settings, to: Preset | undefined) {
  // Settings without a scene have the look of Slime mold on that model, as its scenes do (ADR 0144).
  const look = (p: Preset | undefined, own: Settings) =>
    p?.settings() ?? (ruleSet(own) === 'joined' ? JOINED_LOOK : undefined);
  const [now, next] = [look(sceneNow(), app.settings), look(to, s)];
  // The scent view is the user's, not the scene's: it stays as it is, so two scenes compare (ADR 0009, 2026-11-11).
  s.showScent = app.settings.showScent;
  // So are the picture of the tubes (ADR 0034) and the film of the slime (ADR 0055, decision 8). While the scene of now has
  // one of them off, the user did not choose that.
  for (const key of ['showTubes', 'showSlime'] as const) {
    if (app.settings[key] || now?.[key] !== false) ownView[key] = app.settings[key];
    // A scene that has it off by itself keeps what `s` holds: off at its start, and on the way back what the user had there.
    if (next?.[key] !== false) s[key] = ownView[key];
  }
  // And the skirt of the growth front (ADR 0060).
  s.showFront = app.settings.showFront;
  // And the colour of the gel: the style is the scene's, the colour of its gel is the user's (ADR 0009).
  s.gelColor = app.settings.gelColor;
}

/**
 * Makes `p` the current scene with fresh settings, capped to what this device runs (grid size, the
 * one-agent-per-cell rule). The caller hands the settings and the environment to the engine. `version`: the scene on
 * another model than its own (versionOf()).
 */
export function setScene(p: Preset, version?: RuleSet) {
  const scene = versionOf(p, version);
  let s = scene.settings();
  keepView(s, scene);
  // Without the rule a scene of Jones runs on the extended model: the Jones model always has it (constrain()).
  if (!app.canCollide) s = withoutRule(s);
  // Reload scene in an earlier version keeps the shapes that its link has: the newest ones never were in that version. A
  // version that the app made has the newest ones.
  const again = ownVersion(p, version) !== undefined && p.id === app.scene && version === app.sceneVersion;
  if (!again) app.sceneRevision = shapeRevision(p);
  app.scene = p.id;
  app.sceneVersion = version;
  setGrid(s, { resolution: Math.min(s.resolution, app.maxResolution) }); // it asks for the scene of now
  app.sceneBase = structuredClone(s);
  app.settings = s;
  app.linkBase = undefined;
  // A new load tries the scene's lattice again (ADR 0026).
  app.lostLattice = null;
  app.strainOrigin = s.strains.map((_, i) => i);
  app.strainBrought = s.strains.map(() => false);
  app.strainRelation = s.strains.map(() => undefined);
  app.layoutBefore = undefined;
  app.wants = undefined;
  forgetStrainNotice();
  // The inoculate tool places the selected strain, and a scene with fewer strains has no such strain.
  app.strain = Math.min(app.strain, s.strains.length - 1);
  // The density that a switch to the rule replaced belonged to the scene before.
  app.densityBeforeRule = undefined;
}

let ruleNoticeShown = false;

/** Once per page load: this backend runs the current scene, made for the rule, without it. `first`: said before it. */
function noteMissingRule(first = '') {
  const p = sceneNow();
  if (app.canCollide || ruleNoticeShown || !p || !usesRule(p)) return;
  ruleNoticeShown = true;
  showNotice(first + RULE_MISSING_NOTICE, 12_000);
}

/** The run of the engine that agents were placed in with the tool Inoculate: they belong to no scene and to no link. */
let placedIn = -1;
export const agentsPlaced = (e: Pick<Engine, 'restarts'>) => (placedIn = e.restarts);

/** What loadPreset() says about the drawing and the agents of the scene before. It is true until the next scene. */
let farewell = '';
function sayFarewell(name: string) {
  const lost = engine?.restarts === placedIn;
  const back = leaving.keep !== undefined && app.envChanged;
  endFarewell();
  if (!lost && !back) return;
  farewell = [
    `${name} is loaded.`,
    ...(back ? ['Back in the browser brings your drawing back.'] : []),
    ...(lost ? ['The agents that you placed are gone.'] : []),
  ].join(' ');
}
export function endFarewell() {
  // Another notice can stand behind it (noteMissingRule()).
  if (farewell && app.notice.startsWith(farewell)) app.notice = app.notice.slice(farewell.length).trim();
  farewell = '';
}

/** What the page does before a scene goes for another one: App.svelte keeps it for Back in the browser (ADR 0125). */
export const leaving: { keep?: (() => void) | undefined } = {};

/**
 * Loads a preset (capped to the device's grid size) with its food, light and walls. `version`: the scene on
 * another model (versionOf()). An unknown scene changes nothing.
 */
export function loadPreset(id: string, version?: RuleSet) {
  const p = presetById(id);
  if (!p) return;
  sayFarewell(p.name);
  leaving.keep?.();
  setScene(p, version);
  if (farewell) showNotice(farewell);
  noteMissingRule(farewell && `${farewell} `);
  void startPreset();
}

/** Hands the scene that setScene() made current to the engine, with its food, light and walls. */
function startPreset(): Promise<void> | undefined {
  clearedBeforeStart = false;
  linkDrawing = undefined;
  app.envChanged = false;
  app.envVersion++;
  return engine?.load($state.snapshot(app.settings), waiting().shapes);
}

/** Loads a scene for the show without end, with changes of its settings: without a notice and without an entry for Back. */
export function loadShown(p: Preset, patch: Partial<Settings>): Promise<void> | undefined {
  app.notice = ''; // it was about another scene
  setScene(p);
  Object.assign(app.settings, patch);
  setGrid(app.settings, { resolution: Math.min(app.settings.resolution, app.maxResolution) });
  return startPreset();
}

/** Clear was pressed before the engine existed: the engine starts without the scene's shapes (startScene()). */
let clearedBeforeStart = false;

/** The drawing of the shared link the page opened, until the engine loads it (startScene()). */
let linkDrawing: Drawing | undefined;

/** Removes food, light and walls. The panel works before the engine exists, so a Clear then waits for the start. */
export function clearEnvironment() {
  if (engine) {
    engine.clearEnvironment();
    return;
  }
  clearedBeforeStart = true;
  app.envVersion++;
  if (sceneShapes().length) app.envChanged = true;
}

/**
 * Opens a shared link (url.ts decodeLink()) before the engine exists: its settings, and the scene and the food, light
 * and walls it names, which startScene() then loads. The scene card compares the settings with the scene's, within
 * what this device runs (sceneChanged(), ruleUnavailable()), and the drawing with the scene's shapes. A link from before
 * the scene moved to another model runs in that earlier version: its arena, and what it is compared with (ADR 0138). A
 * link that names no scene loads as before: its settings, its strokes if it has any, and no scene text. So does a link
 * whose drawing this app cannot read, and a notice says so.
 */
export function openLink({ settings, drawing, drawingLost }: Link) {
  app.settings = settings;
  app.linkBase = structuredClone(settings);
  app.densityBeforeRule = undefined;
  app.strainBrought = settings.strains.map(() => false);
  app.strainRelation = settings.strains.map(() => undefined);
  app.layoutBefore = undefined;
  app.wants = undefined;
  forgetStrainNotice();
  linkDrawing = drawing;
  app.envVersion++;
  if (drawingLost) showNotice('This app cannot read the scene and drawing in this link, so only its settings load.');
  const p = drawing && presetById(drawing.scene);
  if (p) {
    app.scene = p.id;
    app.sceneRevision = drawing.revision;
    app.sceneVersion = versionFor(p, settings, drawing.rules);
    app.sceneBase = versionOf(p, app.sceneVersion).settings();
    app.strainOrigin = [...drawing.origins];
    guessPresets(settings, app.sceneBase);
    // A link made with an earlier revision of the scene's shapes changes the scene too (ADR 0027).
    app.envChanged = oldShapes(p) || !unchanged(p, drawing);
  }
  linkEnv = JSON.stringify(currentDrawing());
}

/**
 * A link holds the numbers of the strains, and not which of them brought agents, which relation the app chose, or which
 * start a preset replaced (ADR 0118). The numbers mostly tell. The page address is such a link, so a reload needs this.
 */
function guessPresets(s: Settings, base: Settings) {
  const first = s.strains[0];
  if (!first) return;
  const agents = agentsOf(s);
  // A copy has the share of strain A, and its numbers until the user changes them.
  const copy = (st: Strain, i: number) => {
    const p = presetOf(s, i);
    if (st.share !== first.share) return false;
    if (!sameBehaviour(st, first)) return p === undefined;
    return p === undefined || Math.abs((agents[i] ?? 0) - p.agents) > 0.05 * p.agents;
  };
  // Before ADR 0144 the switch to Slime mold gave a strain the numbers of a preset, and no preset brought its agents. The
  // choice Extended kept them. Only that switch and the scenes of the model have slime that repels.
  const byModel = (st: Strain) => s.slimeRepels > 0 && sameBehaviour(st, { ...st, ...JOINED_MODEL.agent });
  app.strainBrought = s.strains.map((st, i) => {
    const from = base.strains[app.strainOrigin[i] ?? -1];
    if (grows(s) || ruleSet(s) === 'joined') return false;
    if (!from) return !copy(st, i);
    return presetOf(s, i) !== undefined && !sameBehaviour(st, from) && !byModel(st);
  });
  app.strainRelation = s.strains.map((_, i) => {
    if (i === 0 || (app.strainOrigin[i] ?? -1) >= 0) return undefined;
    const p = presetOf(s, i);
    const chosen: RelationId[] = p ? [relationFor(p, pairScene(s)), relationFor(p, ''), COPY] : [COPY];
    return chosen.find((id) => holdsRelation(s.strains, i, id));
  });
  if (s.layout === 'mixed' && SPOTS.includes(base.layout) && holdsWholeGrid(s)) app.layoutBefore = base.layout;
}

/** The drawing as the shared link opened it (openLink()), for linkUnchanged(). */
let linkEnv = '';

/**
 * Whether the settings and the drawing are still as the shared link opened them: then the scene card says that the
 * link changes the scene, as the receiver changed nothing (ADR 0026). A grid the device lowered is no change.
 */
export function linkUnchanged(): boolean {
  const base = app.linkBase;
  if (!base) return false;
  return !modelChanged(app.settings, onDevice(base)) && JSON.stringify(currentDrawing()) === linkEnv;
}

/**
 * The first load of a new engine (App.svelte), and the load of a scene that comes back (returnTo()): what the state
 * holds now, because the panel works before the engine exists. The simulation runs under the panel's settings, and a
 * scene's shapes keep the scene's own arena, also when a boundary was chosen meanwhile: in its canonical frame they lie
 * where the scene puts them. One load, so a setting changed while it builds the simulation reaches the engine through
 * App.svelte's settings effect and stays.
 */
export function startScene(e: Pick<Engine, 'load'>) {
  const { shapes, strokes } = waiting();
  linkDrawing = undefined;
  return e.load($state.snapshot(app.settings), shapes, app.sceneBase?.boundary, strokes);
}

/**
 * The loaded scene's shapes of the revision that the engine's list holds (app.sceneRevision): a shared link paints the
 * shapes it was made with (ADR 0027). None without a scene.
 */
export function sceneShapes() {
  const p = presetById(app.scene);
  return (p && shapesAt(p, app.sceneRevision)) ?? [];
}

/** The list holds shapes of the scene from before its newest ones. In an earlier version of the scene that is no change. */
const oldShapes = (p: Preset | undefined) =>
  p !== undefined && !ownVersion(p, app.sceneVersion) && app.sceneRevision !== shapeRevision(p);

/** What the app knows of a scene beside its drawing (keepScene()). */
const KEPT = [
  'settings',
  'scene',
  'sceneVersion',
  'sceneBase',
  'sceneRevision',
  'envChanged',
  'strain',
  'strainOrigin',
  'strainBrought',
  'strainRelation',
  'layoutBefore',
  'wants',
  'linkBase',
  'lostLattice',
  'densityBeforeRule',
] as const;

/** A scene as the user left it (keepScene()). */
export interface Visit {
  kept: Pick<AppState, (typeof KEPT)[number]>;
  drawing: Drawing;
  linkEnv: string;
  /** The largest grid of this device at that time. */
  most: number;
}

/** The scene on screen with its settings and its drawing, for the way back to it (ADR 0125). The run is not in it. */
export function keepScene(): Visit {
  const all = $state.snapshot(app);
  const kept = Object.fromEntries(KEPT.map((k) => [k, all[k]])) as Visit['kept'];
  return { kept, drawing: currentDrawing(), linkEnv, most: app.maxResolution };
}

/** Loads a scene that keepScene() kept, as a new run. */
export function returnTo(visit: Visit): Promise<void> | undefined {
  const kept = structuredClone(visit.kept);
  keepView(kept.settings, sceneOf(kept));
  // What the app learned about this device since then still holds.
  if (!app.canCollide) kept.settings = withoutRule(kept.settings);
  Object.assign(app, kept);
  if (app.maxResolution < visit.most)
    setGrid(app.settings, { resolution: Math.min(app.settings.resolution, app.maxResolution) });
  forgetStrainNotice();
  endFarewell();
  [linkEnv, linkDrawing, clearedBeforeStart] = [visit.linkEnv, visit.drawing, false];
  app.envVersion++;
  return engine && startScene(engine);
}

/** What startScene() loads: the scene's shapes that a shared link kept, or all of them, then the link's strokes. */
function waiting() {
  const env = clearedBeforeStart ? [] : sceneShapes();
  const d = clearedBeforeStart ? undefined : linkDrawing;
  const c = circuitNow();
  const kept = d?.shapes ?? (c && keptAtStart(c));
  return { shapes: env.filter((_, i) => kept?.[i] ?? true), strokes: d?.strokes ?? [] };
}

/**
 * The scene with its food, light and walls, for the page address (App.svelte): the engine's edit list as it is now,
 * or what startScene() will load before the engine exists. The shapes are in the scene's own arena (startScene()).
 */
export function currentDrawing(): Drawing {
  const p = presetById(app.scene);
  const [scene, env, revision] = [p?.id ?? '', sceneShapes(), p ? app.sceneRevision : 0];
  const origins = $state.snapshot(app.strainOrigin);
  // A link names its version where there is more than one: the settings do not always tell (ADR 0138).
  const rules = p && (p.earlier ?? app.sceneVersion) && { rules: app.sceneVersion ?? ruleSet(p.settings()) };
  // The same order of the keys with an engine and without one: linkUnchanged() compares the text.
  if (engine) return { ...rules, ...drawingOf(engine.envList(), scene, env, sceneArena(), origins, revision) };
  const { shapes, strokes } = waiting();
  return {
    ...rules,
    scene,
    revision,
    origins,
    shapes: env.map((shape) => shapes.includes(shape)),
    strokes: [...strokes],
  };
}

/**
 * Whether the food, light and walls hold edits of this kind (kindsOf()). The engine changes its list outside Svelte,
 * and app.envVersion counts the changes: the read of it lets a derived value follow them.
 */
export function drawn(kind: EnvTool): boolean {
  return app.envVersion >= 0 && kindsOf(currentDrawing()).has(kind);
}

/**
 * Whether a drawing holds the shapes of its scene and no stroke. The inputs of the slime gate are start spots, which the
 * switches of its card set (ADR 0121): another input is no change of that scene. So is another position of the switches
 * of a circuit, which are light (ADR 0122).
 */
const unchanged = (p: Preset, d: Drawing) =>
  d.strokes.length === 0 &&
  (p.circuit ? onlySwitches(circuitOf(p.circuit), d.shapes) : p.gate ? onlyInputs(d.shapes) : d.shapes.every(Boolean));

/** The circuit of the scene (ADR 0122), or undefined in another scene. */
export function circuitNow(): Circuit | undefined {
  const id = presetById(app.scene)?.circuit;
  return id && circuitOf(id);
}

/** The positions of the switches of the circuit, as the light on the ground gives them. A derived value follows them. */
export function switches(): ReturnType<typeof rowOf> | undefined {
  const c = circuitNow();
  return app.envVersion >= 0 && c ? rowOf(c, currentDrawing().shapes) : undefined;
}

/**
 * Sets the switches of the circuit: their light goes on and off while the run goes on. The strokes stay, but for an erase
 * or a light on a patch of a switch that turns (strokesFor()).
 */
export function setSwitches(row: Row) {
  const c = circuitNow();
  if (!c) return;
  engine?.finishSweep();
  const d = currentDrawing();
  const strokes = strokesFor(c, d.strokes, rowOf(c, d.shapes).row, row);
  const next = { ...d, shapes: keptFor(c, d.shapes, row), strokes };
  if (engine) {
    const shapes = sceneShapes().filter((_, i) => next.shapes[i]);
    engine.swap(shapes, sceneArena(), next.strokes);
    return;
  }
  // Before the engine exists, startScene() loads what a link would.
  [linkDrawing, clearedBeforeStart] = [next, false];
  app.envVersion++;
}

/** The drawing of the slime gate as it is now, or undefined in another scene. A derived value follows its changes. */
export function gateDrawing(): Drawing | undefined {
  return app.envVersion >= 0 && presetById(app.scene)?.gate ? currentDrawing() : undefined;
}

/** Sets the inputs of the slime gate and starts it again with them. The settings, the walls and the strokes stay. */
export function setInputs(inputs: Bits) {
  const d = gateDrawing();
  if (!d) return;
  const next = { ...d, shapes: withInputs(d.shapes, inputs) };
  if (engine) {
    const shapes = sceneShapes().filter((_, i) => next.shapes[i]);
    void engine.load($state.snapshot(app.settings), shapes, sceneArena(), next.strokes);
    return;
  }
  // Before the engine exists, startScene() loads what a link would.
  [linkDrawing, clearedBeforeStart] = [next, false];
  app.envVersion++;
}

/** Starts the scene again with another seed: a run of its own under the same settings (App.svelte's settings effect). */
export function runAgain() {
  app.settings.seed = (Math.random() * 2 ** 32) >>> 0;
}

/**
 * The arena of the scene's shapes in the engine's list: the scene's own, in its loaded version (startScene(),
 * loadPreset()).
 */
export const sceneArena = () => app.sceneBase?.boundary ?? app.settings.boundary;

/**
 * The backend cannot run one agent per cell: the switch shows it off, and that is no change to the scene or to a shared
 * link. A scene chosen while the engine started gets its notice here.
 */
export function ruleUnavailable() {
  app.canCollide = false;
  app.settings = withoutRule($state.snapshot(app.settings));
  if (app.sceneBase) app.sceneBase = withoutRule($state.snapshot(app.sceneBase));
  if (app.linkBase) app.linkBase = withoutRule($state.snapshot(app.linkBase));
  noteMissingRule();
}

/** Shown when the rule goes off while growth is on: constrain() turns growth off with it. */
const GROWTH_OFF =
  'Growth and shrinkage need one agent per cell, so they are off now. Switch them on again after you tick the rule.';

/**
 * Agents per cell after a switch to the rule: withRule(), and Jones' population too when presets of shared cells brought
 * the agents. They bring less than 1 per cell, and with the rule that is still so many that the agents block each other.
 */
function densityUnderRule(s: Settings): number {
  const { density } = withRule(s);
  return !s.collisions && density > MOST_ONE && app.strainBrought.some(Boolean) ? JONES_DENSITY : density;
}

/** The presets that strains held before a switch of the rule belong to the other world: what to do about it. */
function otherWorldNotice(before: Settings, after: Settings): string {
  const lost = before.strains.flatMap((_, i) => (presetOf(before, i) && !presetOf(after, i) ? [letter(i)] : []));
  if (!lost.length || !worldOf(after)) return '';
  const world = before.collisions ? 'one agent per cell' : 'shared cells';
  return lost.length === 1
    ? ` The preset of strain ${list(lost)} is made for ${world}: pick another one on its card.`
    : ` The presets of strains ${list(lost)} are made for ${world}: pick others on their cards.`;
}

/**
 * The panel's switch of the rule of one agent per cell (ADR 0008). The engine restarts the population on every
 * switch, so agents stacked without the rule do not stay stacked.
 *
 * On: settings with 1 agent per cell or more get Jones' population (withRule(), ADR 0063), and a notice says so: at 1
 * every cell would hold an agent, and none could move. Off: the Agents per cell that the switch on replaced comes
 * back, while the value is still the one that the switch or a preset set. A scene made for the rule gets the notice of
 * what changes without it, and growth, which needs the rule, the notice that it is off.
 */
export function setRule(on: boolean) {
  const s = app.settings;
  if (on === s.collisions) return;
  forgetStrainNotice();
  const before = $state.snapshot(s);
  if (on) {
    const density = densityUnderRule(before);
    const told: string[] = [];
    if (density !== s.density) {
      app.densityBeforeRule = s.density;
      const why =
        s.density >= 1 ? 'at 1 every cell is full, and no agent can move' : 'with more agents they block each other';
      told.push(
        `With one agent per cell, Agents per cell is the share of the cells that hold an agent. It changed from ${fmt(s.density)} to ${fmt(density)}, Jones’ value: ${why}.`,
      );
      s.density = density;
    }
    s.collisions = true;
    told.push(otherWorldNotice(before, s).trim());
    if (told.some(Boolean)) tellStrain(told.join(' ').trim(), 12_000);
    return;
  }
  const growing = s.growth;
  s.collisions = false;
  const trail = stayExtended();
  if (app.densityBeforeRule !== undefined && (s.density === JONES_DENSITY || wantsHold(before)))
    s.density = app.densityBeforeRule;
  app.densityBeforeRule = undefined;
  const scene = sceneNow();
  const others = otherWorldNotice(before, s);
  const growth = (growing ? ` ${GROWTH_OFF}` : '') + trail;
  if (scene && usesRule(scene)) showNotice(ruleOffNotice(scene) + growth + others, 15_000);
  else if (growth || others) showNotice((growth + others).trim(), 12_000);
}

/** The panel's switch of the flow in the tubes, in Extended (ADR 0029). */
export function setFlow(on: boolean) {
  app.settings.flow = on;
  const trail = stayExtended();
  if (trail) showNotice(trail.trim(), 10_000);
}

/**
 * A switch of Extended never changes the choice of the model (ADR 0138). An old link can hold Growth on the trail that
 * rests behind another rule: a switch that would wake it turns it off, and this text for the notice says so. It asks for
 * the switches and not for ruleSet(): without a Supply reach the growth wakes only once constrain() gives one (ADR 0143).
 */
function stayExtended(): string {
  if (!growsOnTrail(app.settings)) return '';
  app.settings.trailGrowth = 0;
  return ' This link held Growth on the trail, which had no effect here. It is off now, since only Slime mold has it.';
}

/**
 * The panel's switch of the rules of the growth front (ADR 0068, ADR 0087). On, it also sets the levers of the Crown
 * of veins (crownLevers(), ADR 0098), so that a colony grows faster and forms veins; off, it changes no lever. The
 * engine restarts the population on every switch (territoryOn()).
 */
export function setRules(on: boolean) {
  const s = app.settings;
  if (on === s.territory) return;
  s.territory = on;
  if (on) Object.assign(s, crownLevers(s));
}

/**
 * The version of a scene that runs on the model `to` on this device: undefined for the scene of today. Without one agent
 * per cell the version on Jones runs on Extended. So the settings that the scene had before a move go before derived ones.
 */
function versionOn(p: Preset, to: RuleSet): RuleSet | undefined {
  const runsOn = (version?: RuleSet) => {
    const s = versionOf(p, version).settings();
    return ruleSet(app.canCollide ? s : withoutRule(s)) === to;
  };
  if (runsOn()) return undefined;
  return (['extended', 'jones'] as const).find((m) => ownVersion(p, m) && runsOn(m)) ?? to;
}

/** Said when the settings of a model need one agent per cell and this browser has no such rule (withoutRule()). */
const withoutIt = ({ collisions, growth }: Settings) =>
  app.canCollide || !collisions
    ? []
    : [
        `This browser cannot run one agent per cell, so the scene runs without that rule${growth ? ', and the colony does not grow' : ''}.`,
      ];

/** Said after leaving.keep() kept settings that a choice of the model replaces. */
const BACK_BRINGS = 'Back in the browser brings back the settings of before.';

/**
 * Loads the scene in its version for a model (ADR 0138), as a new run. What the user drew stays: it lies in the frame of
 * its own arena, so another grid is no problem (ADR 0021). Without a drawing the version gets the newest shapes.
 */
function changeVersion(p: Preset, version: RuleSet | undefined, to: RuleSet) {
  const lost = leaving.keep !== undefined && sceneChanged();
  leaving.keep?.();
  const [drawing, revision, strainsBefore] = [currentDrawing(), app.sceneRevision, app.settings.strains.length];
  const own = !unchanged(p, drawing);
  setScene(p, version);
  if (own) app.sceneRevision = revision;
  const stays = own || revision === app.sceneRevision;
  clearedBeforeStart = false;
  // The newest shapes of a circuit come with its switches as they are: their position is no change of the scene.
  const c = circuitNow();
  const turned = c && {
    ...drawing,
    revision: app.sceneRevision,
    shapes: keptFor(
      c,
      sceneShapes().map(() => true),
      rowOf(c, drawing.shapes).row,
    ),
  };
  linkDrawing = stays ? drawing : turned;
  app.envChanged = own || oldShapes(p);
  app.envVersion++;
  endFarewell();
  const scene = versionOf(p, version);
  const made = scene.derived === true;
  // A colony that the app made starts on a food. Where the user took the food away, it starts as the scene does.
  const kinds = kindsOf(drawing);
  if (made && own && app.settings.layout === 'food' && !kinds.has('food') && !kinds.has('start'))
    for (const s of [app.settings, app.sceneBase]) if (s) s.layout = p.settings().layout;
  const text = [
    `${p.name} runs on ${RULE_SET_NAME[to]} now, with ${made ? 'settings that the app made for this model' : 'the settings that the scene has for this model'}.`,
    ...(made && strainsBefore > app.settings.strains.length ? ['This model has one strain.'] : []),
    ...withoutIt(scene.settings()),
    ...(own ? ['Your drawing stays.'] : []),
    ...(lost ? [BACK_BRINGS] : []),
  ].join(' ');
  showNotice(text + (to === 'jones' ? drawnInJones() : ''), 10_000);
  if (engine) void startScene(engine);
}

/**
 * The panel's choice of the model (ADR 0022, ADR 0138, ADR 0144). It always brings a full set of values that runs on the
 * model: a mere change of the rules gives a poor run, such as small grains for short steps in the Jones model.
 * - A scene loads its version for the model: its own settings, those of before it moved, or derived ones.
 * - Settings without a scene, as in a link, are derived from what runs now (derive()).
 * What the user drew stays, and Back in the browser brings the settings of before back.
 */
export function setModel(to: RuleSet) {
  const s = $state.snapshot(app.settings);
  if (to === ruleSet(s)) return;
  if (to === 'jones' && !app.canCollide) {
    showNotice('The Jones model needs one agent per cell, and this browser cannot run it.');
    return;
  }
  const p = presetById(app.scene);
  if (p) {
    changeVersion(p, versionOn(p, to), to);
    return;
  }
  const back = leaving.keep !== undefined;
  leaving.keep?.();
  const made = derive(s, to, kindsOf(currentDrawing()).has('food'));
  const next = app.canCollide ? made : withoutRule(made);
  setGrid(next, { resolution: Math.min(next.resolution, app.maxResolution) });
  keepView(next, undefined);
  next.style = s.style;
  app.settings = next;
  app.densityBeforeRule = undefined;
  app.strainOrigin = next.strains.map((_, i) => app.strainOrigin[i] ?? -1);
  app.strainBrought = next.strains.map(() => false);
  app.strainRelation = next.strains.map(() => undefined);
  app.layoutBefore = undefined;
  app.wants = undefined;
  app.strain = Math.min(app.strain, next.strains.length - 1);
  forgetStrainNotice();
  const text = [
    `${RULE_SET_NAME[to]} has values of its own, so the app set the grid, the agents and the rules for it.`,
    ...(next.strains.length < s.strains.length ? ['This model has one strain.'] : []),
    ...withoutIt(made),
    ...(back ? [BACK_BRINGS] : []),
  ].join(' ');
  showLong(text + (to === 'jones' ? drawnInJones() : ''));
}

/** A long notice: the time to read it, and 10 s at least. */
const showLong = (text: string) => {
  showNotice(text, readingMs(text, 10_000));
};

/** What the drawing does in the Jones model, for the notice of a switch to it. */
function drawnInJones(): string {
  // Only the extended model's sensors check walls on their way (ADR 0020): drawn walls act differently now.
  const kinds = kindsOf(currentDrawing());
  const walls = kinds.has('wall') ? ' The walls stop agents, but they do not block sensors.' : '';
  // Drawn light stays and acts: the Jones model reads it as a repellent source of its trail map (ADR 0044).
  const light = kinds.has('light') ? ' The light acts as a repellent source in Jones’ trail map.' : '';
  // The Jones model has no slime (ADR 0055, decision 10): painted slime stays in the drawing and is painted again in
  // the other models.
  const slime = kinds.has('slime') ? ' The painted slime is gone until you leave the Jones model.' : '';
  return light + walls + slime;
}

/**
 * Keeps the panel on what the engine runs: constrain() binds the Jones model's values and turns a Jones model with a
 * value Jones does not have into the extended one (App.svelte's settings effect). Writes only what changed.
 */
export function adopt(valid: Settings) {
  const s = app.settings as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(valid)) {
    if (JSON.stringify(s[k]) !== JSON.stringify(v)) s[k] = structuredClone(v);
  }
}

/** The color of the slot, or the first color that no strain has: after a removal a strain can hold the slot's color. */
function freeColor(strains: readonly { color: string }[], slot: number): string {
  const free = PALETTE.filter((c) => !strains.some((st) => st.color === c));
  const own = PALETTE[slot % PALETTE.length] ?? '#ffffff';
  return free.includes(own) ? own : (free[0] ?? own);
}

const populationOf = (s: Settings): Population => ({ density: s.density, shares: s.strains.map((st) => st.share) });

const samePopulation = (a: Population, b: Population) => a.density === b.density && a.shares.join() === b.shares.join();

/** The population is still the one that the last preset or removal led to (app.wants). */
const wantsHold = (s: Settings) => app.wants !== undefined && samePopulation(app.wants, populationOf(s));

/**
 * The agents per cell that each strain wants: what they wanted at the last preset or removal while the population is
 * still that one. So a strain that was cut to the limit gets its agents back when another goes. After a link, the amounts
 * of the presets and of the scene, if they lead to the population of the link. Else what the strains have.
 */
function strainWants(s: Settings): number[] {
  if (app.wants && wantsHold(s)) return [...app.wants.agents];
  const guess = presetAmounts(s);
  return guess && samePopulation(populationFor(s, guess), populationOf(s)) ? guess : agentsOf(s);
}

/** What the strains would want if no user changed an amount: the presets their own, the others those of the scene. */
function presetAmounts(s: Settings): number[] | undefined {
  const base = app.sceneBase;
  if (!base || grows(s)) return undefined;
  const scene = agentsOf(base);
  const own = [...app.strainBrought];
  const agents = agentsOf(s).map((n, i) => (own[i] ? (presetOf(s, i)?.agents ?? NaN) : n));
  if (agents.some(Number.isNaN)) return undefined;
  const pool = scene.reduce((sum, n, i) => (own[app.strainOrigin.indexOf(i)] ? sum : sum + n), 0);
  return sharePool({ agents, own }, pool).agents;
}

/** Width by height of the canvas: it shapes a grid that is no lattice. Square before the engine exists. */
const aspectOf = (e: Engine | undefined) => (e ? e.canvas.width / Math.max(1, e.canvas.height) : 1);

/**
 * The population that gives the strains of `s` the agents that they want, as far as the limits allow (ADR 0118), and
 * the part that stays. The limits are MOST_AGENTS or MOST_ONE, the agents of the backend, and the memory that holds
 * this grid. A scene that runs more agents already keeps its Agents per cell: this device runs them.
 */
function populationFor(s: Settings, agents: readonly number[]): Population & { kept: number } {
  // The amounts of the scene, or of before the first preset: their own numbers, without the rounding of the sliders.
  const known = [app.wants?.base, app.sceneBase && baseOf(app.sceneBase)].find(
    (b) => b?.agents.length === agents.length && b.agents.every((n, i) => Math.abs(n - (agents[i] ?? 0)) < 1e-9),
  );
  if (known) return { density: known.density, shares: [...known.shares], kept: 1 };
  const e = engine;
  const cells = agentCount({ density: 1, boundary: s.boundary }, ...gridOf(s, aspectOf(e)));
  const limit = s.collisions ? MOST_ONE : Math.min(MOST_AGENTS, e?.backend.maxAgents ?? Infinity) / cells;
  const holds = (density: number) => {
    const f = e?.fit({ ...s, density });
    return !f || (sameLattice(f.lattice, s.lattice) && f.resolution === s.resolution);
  };
  const running = s.density;
  let most = Math.max(limit, running);
  let next = population(agents, most);
  while (next.density > running && !holds(next.density)) {
    most = Math.max(running, next.density * 0.95);
    next = population(agents, most);
  }
  return next;
}

/** A population with the agents per cell of each strain. */
const baseOf = (s: Settings, agents: number[] = agentsOf(s)): Wants['base'] => ({ agents, ...populationOf(s) });

/** Gives the strains of `s` the agents that they want (populationFor()), and keeps the wants: the part that stays. */
function populate(s: Settings, agents: number[], base: Wants['base']): number {
  const { density, shares, kept } = populationFor(s, agents);
  s.density = density;
  s.strains.forEach((st, i) => (st.share = shares[i] ?? 1));
  app.wants = { agents, base, ...populationOf(s) };
  return kept;
}

const cutNotice = (kept: number) =>
  kept < 1
    ? ` That is more agents than this app runs here, so every strain gets ${fmt(Math.round(kept * 100))} % of its agents.`
    : '';

/** The notice of the last change of a strain: it goes when the strains change again, as it would name what is gone. */
let strainNotice = '';
function tellStrain(text: string, ms?: number) {
  strainNotice = text;
  showNotice(text, ms);
}
function forgetStrainNotice() {
  if (strainNotice && app.notice === strainNotice) app.notice = '';
  strainNotice = '';
}

/**
 * The run starts again: the look of many presets grows from the start (ADR 0118). After the settings have reached the
 * engine (App.svelte), which restarts by itself only for some of them.
 */
const startAgain = () => void tick().then(() => engine?.reset());

/** The start layout On food gives each strain a food of its own (Engine.seedAtFood()): what is missing for strain `i`. */
function noFoodNotice(i: number): string {
  if (!engine || app.settings.layout !== 'food') return '';
  const edits = engine.envList();
  const spot = edits.filter((e) => e.kind === 'start')[i];
  // The slime gate has spots outside the grid (ADR 0121): a strain with such a spot takes no food either.
  if (spot && !strokeOn(spot, engine.sim.width, engine.sim.height))
    return ' This scene has no place for it to start: place its agents with the tool Inoculate.';
  const place = spot ?? foodStrokes(edits)[i];
  return place ? '' : ' It has no food of its own to start on: paint one and press Reset.';
}

/** The relation of a copy to strain A: the weights that strainLike() gives. */
const COPY: RelationId = 'rivals';

/** The scene whose tested pairs count: they were tested with strain A of the scene, not with another in its place. */
function pairScene(s: Settings): string {
  const [first, base] = [s.strains[0], app.sceneBase?.strains[0]];
  return first && base && app.strainOrigin[0] === 0 && sameBehaviour(first, base) ? app.scene : '';
}

const relationText = (id: RelationId) => `${RELATIONS[id].name}: ${RELATIONS[id].see}.`;

/**
 * After a new preset in strain `i`: its weights become those of its best tested pair, while they are still those that
 * the app chose. So do the weights of a strain with a preset when strain A was that of the scene and is not now, or the
 * other way round (`scene`: pairScene() of before): no order of the picks gives another picture. What changed, for the
 * notice.
 */
function relateAgain(next: Settings, i: number, scene: string): string[] {
  const told: string[] = [];
  const now = pairScene(next);
  app.strainRelation.forEach((was, j) => {
    const p = presetOf(next, j);
    if (!was || !p || !holdsRelation(next.strains, j, was)) return;
    // The weights of a copy, or of a pair that was not chosen by its preset, stay.
    if (j !== i && was !== relationFor(p, scene)) return;
    const relation = relationFor(p, now);
    next.strains = withRelation(next.strains, j, relation);
    app.strainRelation[j] = relation;
    if (j === i) told.push(relationText(relation));
    else if (relation !== was) told.push(`Strain ${letter(j)} changes to ${relationText(relation)}`);
  });
  return told;
}

/**
 * The start that the presets of `next` need (needsMixed()): Mixed for preset `p` in place of a spot, and the layout of
 * before again for a preset that works from it. What changed, for the notice.
 */
function startFor(next: Settings, p: StrainPreset): string[] {
  if (needsMixed(p, next, next.strains.length < 2)) {
    app.layoutBefore = next.layout;
    next.layout = 'mixed';
    return [`${p.name} needs a start on the whole grid, so the start layout is now ${LAYOUT_LABEL.mixed}.`];
  }
  const before = app.layoutBefore;
  if (!before || holdsWholeGrid(next)) return [];
  app.layoutBefore = undefined;
  if (next.layout !== 'mixed') return [];
  next.layout = before;
  return [`The start layout is ${LAYOUT_LABEL[before]} again.`];
}

/** Hands the changed strains, their agents and the start to the settings. */
function takeStrains(next: Settings) {
  const s = app.settings;
  s.strains = next.strains;
  s.density = next.density;
  s.layout = next.layout;
}

/**
 * Adds a strain: one with the preset `id` (ADR 0118), else a copy of strain A, which shares the agents of the scene. A
 * preset brings its agents, takes the trail level of strain A, and gets the weights of the best tested pair.
 */
export function addStrain(id?: string) {
  const s = app.settings;
  const n = s.strains.length;
  if (!s.strains[0] || n >= MAX_STRAINS) return;
  if (id === undefined) {
    addCopy();
    return;
  }
  const p = presetsFor(s).find((q) => q.id === id);
  if (!p) return;
  const next = $state.snapshot(s);
  const before = strainWants(next);
  const base = app.wants?.base ?? baseOf(next, before);
  const relation = relationFor(p, pairScene(next));
  next.strains = withPreset(next, p, relation, freeColor(next.strains, n));
  const told = [`Strain ${letter(n)} is ${p.name}.`, relationText(relation), ...startFor(next, p)];
  let kept = 1;
  if (!grows(next)) kept = populate(next, [...before, p.agents], base);
  takeStrains(next);
  app.strainOrigin.push(-1);
  app.strainBrought.push(!grows(next));
  app.strainRelation.push(relation);
  tellStrain(told.join(' ') + cutNotice(kept) + noFoodNotice(n), kept < 1 || told.length > 2 ? 12_000 : undefined);
  startAgain();
}

/** Adds a copy of strain A. It brings no agents: the strains without agents of their own share theirs with it. */
function addCopy() {
  const next = $state.snapshot(app.settings);
  const [first, n] = [next.strains[0], next.strains.length];
  if (!first) return;
  const before = { agents: strainWants(next), own: [...app.strainBrought] };
  const base = app.wants?.base ?? baseOf(next, before.agents);
  next.strains.push({ ...strainLike(first, n), color: freeColor(next.strains, n) });
  const presets = !grows(next) && before.own.some(Boolean);
  if (presets) {
    const after = copied(before);
    populate(next, after.agents, base);
    app.strainBrought = after.own;
  } else app.strainBrought.push(false);
  takeStrains(next);
  app.strainOrigin.push(-1);
  app.strainRelation.push(holdsRelation(next.strains, n, COPY) ? COPY : undefined);
  const share = presets ? 'It brings no agents of its own.' : 'All strains share the agents.';
  tellStrain(`Strain ${letter(n)} is a copy of strain A. ${share}${noFoodNotice(n)}`);
}

/**
 * Puts the preset `id` into strain `i` and starts the run again (ADR 0118). It sets the behaviour, the own weight and
 * the amount. The color and the letter stay, and so do the weights to and from the others, unless they are still those
 * that the app chose (relateAgain()). A strain of the scene that gets the preset it had there is the scene's strain
 * again, with its numbers and its agents. The preset that the strain holds already changes nothing.
 */
export function pickPreset(i: number, id: string) {
  const s = app.settings;
  const next = $state.snapshot(s);
  const p = presetsFor(next, i).find((q) => q.id === id);
  const alone = next.strains.length < 2;
  if (!p || !next.strains[i] || (presetOf(next, i) === p && !needsMixed(p, next, alone))) return;
  const before = { agents: strainWants(next), own: [...app.strainBrought] };
  const base = app.wants?.base ?? baseOf(next, before.agents);

  const [scene, origin] = [app.sceneBase, app.strainOrigin[i] ?? -1];
  const home = scene && worldOf(scene) === worldOf(next) && presetOf(scene, origin) === p ? scene : undefined;
  const homeStrain = home?.strains[origin];
  // The only strain takes the level at which the preset is stored, or that of the scene.
  const level = alone && home ? levelOf(home, origin) : alone ? LEVEL : levelOf(next, i === 0 ? 1 : 0);
  next.strains = takePreset(next, i, p, level);
  if (home && homeStrain && Math.abs(level / levelOf(home, origin) - 1) < 0.01) {
    const { color, share, attraction } = next.strains[i] ?? homeStrain;
    next.strains[i] = { ...$state.snapshot(homeStrain), color, share, attraction };
  }

  const told = [`Strain ${letter(i)} is ${p.name}.`, ...relateAgain(next, i, pairScene(s)), ...startFor(next, p)];
  let kept = 1;
  if (!grows(next)) {
    const after = brought(before, i, home ? (agentsOf(home)[origin] ?? p.agents) : p.agents, origin < 0);
    kept = populate(next, after.agents, base);
    app.strainBrought = after.own.with(i, !home);
  }
  takeStrains(next);
  tellStrain(told.join(' ') + cutNotice(kept), kept < 1 || told.length > 2 ? 12_000 : undefined);
  startAgain();
}

/**
 * Removes strain `i`; the strains after it move up a letter, and so do their trail weights. The agents that a preset
 * brought go with it, and the others get back what the limit had cut. The agents of another strain go to those that
 * brought none: a preset keeps its own amount, whichever strain goes.
 */
export function removeStrain(i: number) {
  const s = app.settings;
  if (s.strains.length < 2 || i < 0 || i >= s.strains.length) return;
  const before = { agents: strainWants(s), own: [...app.strainBrought] };
  const base = app.wants?.base ?? baseOf(s, before.agents);
  s.strains.splice(i, 1);
  for (const st of s.strains) st.attraction = [...st.attraction.slice(0, i), ...st.attraction.slice(i + 1), -1];
  if (!grows(s) && before.own.some(Boolean)) populate(s, removed(before, i).agents, base);
  app.strainOrigin.splice(i, 1);
  app.strainBrought.splice(i, 1);
  app.strainRelation.splice(i, 1);
  forgetStrainNotice();
  // The inoculate tool keeps its strain when an earlier one goes.
  if (i < app.strain) app.strain--;
  app.strain = Math.min(app.strain, s.strains.length - 1);
}

/** A button below the attraction matrix: sets all weights between the strains (relate()). */
export function relateStrains(weight: Parameters<typeof relate>[1]) {
  const strains = app.settings.strains;
  const rows = relate(
    strains.map((st) => st.attraction),
    weight,
  );
  strains.forEach((st, r) => (st.attraction = rows[r] ?? st.attraction));
  forgetStrainNotice();
}

/**
 * The lattice of the loaded scene while the grid is another one (ADR 0026): the panel then says why the result
 * differs from the paper and offers the lattice again. Undefined for a scene without a lattice.
 */
export function latticeLeft(): Lattice | undefined {
  const lattice = app.sceneBase?.lattice;
  return lattice && !sameLattice(app.settings.lattice, lattice) ? lattice : undefined;
}

/**
 * Puts the loaded scene back on its lattice; the other settings stay (the button below the grid). It picks no grid
 * size: the startup check goes on for the next scenes, and it never lowers the scene's own lattice (ADR 0026).
 */
export function useSceneLattice() {
  const lattice = app.sceneBase?.lattice;
  if (!lattice) return;
  const before = longSide(app.settings);
  app.settings.lattice = [lattice[0], lattice[1]];
  fitReach(before);
}

/**
 * The Supply reach of a scene that has one, after another grid came in place of one with `before` cells on the long side.
 * The plan of a scene grows with the grid, so its ways get longer in cells, and a reach that is too short keeps every lamp
 * of a slime circuit dark (ADR 0132) and starves the far end of a colony (ADR 0133). A reach that the user has set stays.
 * `s`: the settings that run, or those of the scene or of the link beside them.
 */
function fitReach(before: number, s = app.settings) {
  const scene = sceneNow()?.settings();
  // A link from before ADR 0144 can hold Slime mold in a scene of another model, with the reach of toJoined().
  const switched = ruleSet(s) === 'joined' && !(scene && ruleSet(scene) === 'joined');
  const reach = switched ? JOINED_MODEL.start.supplyReach : scene?.supplyReach;
  if (!reach) return;
  const from = switched || !scene ? JOINED_MODEL.side : longSide(scene);
  const fit = (side: number) => reachOn(reach, from, side);
  if (s.supplyReach === fit(before)) s.supplyReach = fit(longSide(s));
}

/**
 * The grid choice of the panel: a lattice, "200x200", or a grid shaped like the screen, its cells on the long side.
 * A pick stops the startup check (`app.gridPicked`), unless it is the scene's own lattice. Unknown values change nothing.
 */
export function pickGrid(value: string) {
  const match = /^(\d+)x(\d+)$/.exec(value);
  const resolution = Number(value);
  const before = longSide(app.settings);
  if (match) {
    const lattice: Lattice = [Number(match[1]), Number(match[2])];
    app.settings.lattice = lattice;
    // The scene's own lattice is no pick of a grid size, as with the button below the grid.
    if (!sameLattice(lattice, app.sceneBase?.lattice ?? null)) app.gridPicked = true;
  } else if (RESOLUTIONS.includes(resolution as never)) {
    app.settings.lattice = null;
    app.settings.resolution = resolution;
    app.gridPicked = true;
  }
  fitReach(before);
}

/** The value of a lattice in the panel's grid choice (pickGrid()). */
export const latticeValue = ([w, h]: Lattice) => `${w}x${h}`;

/** The settings of a scene or a link on the largest grid that this device runs, for a comparison with those that run. */
function onDevice(base: Settings): Settings {
  const copy = { ...base };
  if (!base.lattice && base.resolution > app.maxResolution) setGrid(copy, { resolution: app.maxResolution });
  return copy;
}

/**
 * True when a model parameter or the food, light and walls differ from the loaded scene. A grid the device lowered
 * (memory, startup check) is no change: the scene asks for at most `app.maxResolution`.
 */
export function sceneChanged(): boolean {
  const base = app.sceneBase;
  if (!base) return false;
  return app.envChanged || modelChanged(app.settings, onDevice(base));
}

/**
 * What the scene card says about the difference from the scene of today, and the version that its button loads. Undefined
 * for the scene of today without a change. A shared link can hold other settings than the scene: until the receiver
 * changes something, the link did it.
 */
export function sceneNote(): { text: string; button: string; version: RuleSet | undefined } | undefined {
  const [changed, version, p] = [sceneChanged(), app.sceneVersion, presetById(app.scene)];
  const byLink = app.envVersion >= 0 && linkUnchanged();
  if (p && version && (byLink || !changed)) {
    // The model that the version was made for: another one can run, on a device without one agent per cell for example.
    const what = ownVersion(p, version)
      ? `an earlier version of the scene, made for the ${version === 'jones' ? 'Jones' : 'extended'} model${changed ? ', with changes' : ''}. The texts here are about the scene of today.`
      : `the scene on the model ${RULE_SET_NAME[version]}${changed ? ', with changes' : ''}. The app made its settings from those of the scene, and no run was compared with an experiment. The texts here are about the scene on ${RULE_SET_NAME[ruleSet(p.settings())]}.`;
    return {
      text: `${byLink ? 'This link runs' : 'This is'} ${what}`,
      button: 'Load the scene of today',
      version: undefined,
    };
  }
  if (!changed) return undefined;
  return { text: byLink ? 'This link changes the scene.' : 'You changed the scene.', button: 'Reload scene', version };
}

/** What the label on the canvas says behind the name of the scene, if it is not the scene of today. */
export function sceneTag(): string | undefined {
  const [p, version] = [presetById(app.scene), app.sceneVersion];
  if (sceneChanged()) return 'changed';
  if (!p || !version) return undefined;
  return ownVersion(p, version) ? 'earlier version' : RULE_SET_NAME[version];
}

export function openLearn(tab: LearnTab) {
  app.learnTab = tab;
  app.learn = true;
}

/**
 * The engine could not hold the grid (Engine.onAdjust, App.svelte): it lowered it to `resolution` cells on the long
 * side. The device's largest grid then caps every later scene. `lattice`: the lattice it could not hold, so the grid is
 * shaped like the screen now (ADR 0026), or it is `smaller`, a lattice of the same shape, with the joined rules (ADR
 * 0143). A scene chosen meanwhile keeps its own lattice. Such a grid says nothing about the largest grid the device
 * holds. When it was the scene's own lattice, the scene runs on that grid, as with a grid the device lowered: no change
 * of the scene, and the panel offers no way back that would fail again.
 */
export function deviceAdjusted(message: string, resolution: number, lattice?: Lattice, smaller?: Lattice) {
  const { settings } = app;
  const before = { lattice: settings.lattice, resolution: settings.resolution };
  const bases: Refused['bases'] = refused?.left === shownGrid() ? refused.bases : [];
  if (lattice) {
    const grid = (): Grid => (smaller ? { lattice: [...smaller] } : { lattice: null, resolution });
    if (sameLattice(app.settings.lattice, lattice)) setGrid(app.settings, grid());
    for (const base of [app.sceneBase, app.linkBase])
      if (base && sameLattice(base.lattice, lattice)) {
        // It did not hold the next one either: the way back is the first grid.
        if (!bases.some(([b]) => b === base))
          bases.push([base, { lattice: base.lattice, resolution: base.resolution }]);
        setGrid(base, grid());
      }
    if (sameLattice(sceneNow()?.settings().lattice ?? null, lattice)) app.lostLattice = [...lattice];
  } else {
    app.maxResolution = Math.min(app.maxResolution, resolution);
    // A scene chosen meanwhile may ask for less than the grid this message is about.
    setGrid(app.settings, { resolution: Math.min(app.settings.resolution, resolution) });
  }
  refused = { grid: refused?.bases === bases ? refused.grid : before, bases, left: shownGrid() };
  adjusted = message;
  showNotice(message);
}

type Grid = Partial<Pick<Settings, 'lattice' | 'resolution'>>;

/** Another grid than before for these settings. With the joined rules their Supply reach follows it (ADR 0143). */
function setGrid(s: Settings, grid: Grid) {
  const before = longSide(s);
  Object.assign(s, grid);
  if (ruleSet(s) === 'joined') fitReach(before, s);
}

/** The grid that this device could not hold, and the settings of the scene and of the link that lost their lattice. */
interface Refused {
  grid: Grid;
  bases: [Settings, Grid][];
  /** The grid that runs in its place (shownGrid()): with another one the user chose something else since. */
  left: string;
}
let refused: Refused | undefined;
const shownGrid = () => {
  const { lattice, resolution } = app.settings;
  return `${app.scene}|${lattice ? latticeValue(lattice) : resolution}`;
};

/** The last notice of deviceAdjusted(). */
let adjusted = '';

/**
 * The backend holds fewer agents than the settings ask for (Engine.onCut, ADR 0124). A grid lowered just before is part
 * of the same message.
 */
export function agentsCut(message: string) {
  showNotice(app.notice !== '' && app.notice === adjusted ? `${adjusted} ${message}` : message, 10_000);
}

/**
 * The switch Full power (ADR 0124): the engine may use more memory, and the check at the start lowers nothing. Turned on,
 * it brings back the grid that the check or the memory took. Turned off, a grid that the user picked in a shape of its own,
 * such as that of a film, becomes the next smaller one in this shape. The engine fits every other grid, with its notice.
 */
export function setFullPower(on: boolean) {
  storePower(on);
  if (engine) engine.fullPower = on;
  if (on) {
    if (app.lowered?.to === app.settings.resolution && !app.settings.lattice) undoLowering();
    [app.lowered, app.maxResolution, app.lostLattice] = [undefined, 4096, null];
    if (refused?.left === shownGrid()) {
      for (const [base, grid] of refused.bases)
        if (base === app.sceneBase || base === app.linkBase) setGrid(base, grid);
      setGrid(app.settings, refused.grid);
      if (adjusted !== '' && app.notice.startsWith(adjusted)) app.notice = ''; // no longer true
    }
    refused = undefined;
  } else {
    const e = engine;
    if (e) keepShape(e);
    e?.apply($state.snapshot(app.settings)).catch((err: unknown) => e.onError?.(err));
  }
}

/**
 * setFullPower(false): the largest grid in the same shape that the smaller memory holds, and a notice. With the joined
 * rules the engine keeps the shape itself (Engine.fit()).
 */
function keepShape(e: Engine) {
  const { settings } = app;
  const { lattice, resolution } = settings;
  // The lattice of a scene keeps its cells or goes (ADR 0026).
  if (!lattice || sameLattice(lattice, app.sceneBase?.lattice ?? null) || ruleSet(settings) === 'joined') return;
  const holds = (l: Lattice) => sameLattice(e.fit({ ...$state.snapshot(settings), lattice: l }, false).lattice, l);
  if (holds(lattice)) return;
  const [w, h] = lattice;
  const smaller = [...RESOLUTIONS]
    .reverse()
    .filter((r) => r < Math.max(w, h))
    .map((r) => gridSize(r, w / h))
    .find(holds);
  if (!smaller) return;
  settings.lattice = smaller;
  refused = { grid: { lattice, resolution }, bases: [], left: shownGrid() };
  adjusted = `Without Full power the app cannot hold a lattice of ${latticeText(lattice)}. The scene runs on ${latticeText(smaller)}.`;
  showNotice(adjusted);
}

export const POWER_OFF = ' Full power is off now.';

/**
 * The graphics device is lost, or the simulation does not start: Full power goes off, or a reload would fail again and
 * again. Gives the sentence for the message. The engine of this page stays as it is.
 */
export function powerFailed(): string {
  if (!app.fullPower) return '';
  storePower(false);
  return POWER_OFF;
}

/**
 * One stats tick of the startup check (App.svelte, ui/tune.ts) for engine `e`, while the tab is `visible`. The loaded
 * scene's own lattice keeps its cells: its time does not count and the check never lowers it. Another lattice, such as
 * one from a link that sanitize() takes up to 4096 × 4096 cells, counts as the grid shaped like the screen with at least
 * its cells, and the check lowers it to a grid shaped like the screen (ADR 0026).
 */
export function autoTune(tuner: GridTuner, e: Engine, now: number, visible: boolean) {
  const { lattice } = e.settings;
  const own = lattice !== null && sameLattice(lattice, app.sceneBase?.lattice ?? null);
  const aspect = e.canvas.width / Math.max(1, e.canvas.height);
  const lower = tuner.tick({
    now,
    active: visible && !app.paused && !e.busy,
    lattice: own,
    run: e.restarts,
    frames: e.frames,
    steps: e.sim.step,
    requested: e.budget.requested,
    idleFrames: e.budget.idleFrames,
    idleMs: e.budget.idleMs,
    resolution: lattice && !own ? latticeResolution(lattice, aspect) : app.settings.resolution,
    picked: app.gridPicked || app.fullPower,
  });
  if (lower === undefined) return;
  const { settings, maxResolution } = app;
  // After a second lowering, the way back goes to the first grid.
  app.lowered = {
    from: app.lowered?.from ?? settings.lattice ?? settings.resolution,
    to: lower,
    max: app.lowered?.max ?? maxResolution,
  };
  app.maxResolution = lower;
  setGrid(app.settings, { lattice: null, resolution: lower });
  showNotice(`Lowered the grid to ${lower} cells for smooth playback. Change it under Scene → Grid.`);
}

/** Back to the grid from before the startup check, which then never lowers it again (ADR 0123). */
export function undoLowering() {
  const { lowered } = app;
  if (!lowered) return;
  app.lowered = undefined;
  app.maxResolution = lowered.max;
  // A scene loaded after the lowering has the lowered grid: its own counts again.
  const own = sceneNow()?.settings().resolution;
  if (own !== undefined && app.sceneBase?.resolution === lowered.to) setGrid(app.sceneBase, { resolution: own });
  pickGrid(typeof lowered.from === 'number' ? String(lowered.from) : latticeValue(lowered.from));
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let noticeMs = 0;

/** The time of a notice runs only while it shows: a notice waits until the controls are back. */
function runNotice() {
  clearTimeout(noticeTimer);
  if (!app.hideUi) noticeTimer = setTimeout(() => (app.notice = ''), noticeMs);
}

/** Shows a short message for a few seconds. The user can close it sooner (closeNotice()). */
export function showNotice(text: string, ms = 7000) {
  [app.notice, noticeMs] = [text, ms];
  runNotice();
}

export function closeNotice() {
  clearTimeout(noticeTimer);
  app.notice = '';
}

/**
 * Hides everything but the picture, for a film of the screen (ADR 0123). The grid stays from then on: the check at the
 * start would lower it and start the run again in the middle of the film.
 */
export function hideControls() {
  // The page of a film must not change its layout.
  if (app.filming || app.testing) return;
  app.gridPicked = true;
  app.hideUi = true;
  runNotice();
}

/** The controls come back, and the page leaves the full screen that it went to for them. */
export function showControls() {
  app.hideUi = false;
  leaveFullScreen();
  runNotice();
}

/** Leaves the full screen of a film of the screen; one of the browser's own key stays. */
export function leaveFullScreen() {
  if (!app.fullScreen) return;
  app.fullScreen = false;
  if (document.fullscreenElement) void document.exitFullscreen();
}

/**
 * Whether a dead agent of the selected strain is left for the inoculate tool, which uses only dead agents (ADR 0023).
 * From the alive count of the stats, at most 500 ms old. Undefined while the stats hold no count of the current run
 * of the engine: a count from before a restart or rebuild is of other agents.
 */
export function deadLeft(e: Engine): boolean | undefined {
  if (app.stats.run !== e.restarts) return undefined;
  const alive = app.stats.alive[app.strain];
  const agents = strainAgents(e.settings.strains, e.sim.agents)[app.strain];
  return alive === undefined || agents === undefined ? undefined : alive < agents;
}

let engine: Engine | undefined;

export const getEngine = () => engine;
/** Also keeps app.envChanged in step with the engine's food, light and walls: whether they are the scene's shapes. */
export const setEngine = (e: Engine | undefined) => {
  engine = e;
  if (!e) return;
  e.onEdits = () => {
    // The list holds the shapes of the loaded revision; an earlier revision than the scene's newest is a change.
    const p = presetById(app.scene);
    app.envChanged =
      oldShapes(p) ||
      (p?.gate || p?.circuit ? !unchanged(p, currentDrawing()) : !e.matches(sceneShapes(), sceneArena()));
    app.envVersion++;
  };
};
