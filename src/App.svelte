<script lang="ts">
  import { onMount, tick as rendered, untrack, type Component } from 'svelte';
  import { at } from './engine/at';
  import { Engine } from './engine/engine';
  import { MIN_RADIUS } from './engine/environment';
  import { GpuUnavailableError } from './engine/gpu';
  import { AgentToolKind, inoculateRate } from './engine/pack';
  import { presetById, START } from './model/presets';
  import { letter } from './model/scene';
  import { decodeLink, encodeLink } from './model/url';
  import { parseNebula } from './nebula/address';
  import BenchRun from './ui/bench/BenchRun.svelte';
  import CircuitLayer from './ui/CircuitLayer.svelte';
  import { flip, patchUnder } from './ui/circuit.svelte';
  import { fitBox, filmPage, FPS, SIZES } from './ui/film/film';
  import { cannotExport, closeVideo, film, openVideo } from './ui/film/state.svelte';
  import VideoCard from './ui/film/VideoCard.svelte';
  import GateLabels from './ui/GateLabels.svelte';
  import HiddenControls from './ui/HiddenControls.svelte';
  import { disturbed } from './ui/gate.svelte';
  import Learn from './ui/Learn.svelte';
  import Panel from './ui/Panel.svelte';
  import Rails from './ui/Rails.svelte';
  import SceneLabel from './ui/SceneLabel.svelte';
  import Scenes from './ui/Scenes.svelte';
  import ScentLegend from './ui/ScentLegend.svelte';
  import Close from './ui/Close.svelte';
  import Tip from './ui/Tip.svelte';
  import { parseShow } from './ui/show/show';
  import ShowLayer from './ui/show/ShowLayer.svelte';
  import {
    endShow,
    nextEntry,
    ranBefore,
    show,
    showAsked,
    showFailed,
    showStarted,
    startShow,
  } from './ui/show/state.svelte';
  import { constrain } from './model/params';
  import {
    adopt,
    agentsCut,
    agentsPlaced,
    app,
    autoTune,
    currentDrawing,
    deadLeft,
    deviceAdjusted,
    getEngine,
    hideControls,
    keepScene,
    keepTool,
    leaving,
    openLink,
    powerFailed,
    returnTo,
    ruleUnavailable,
    sceneChanged,
    setEngine,
    setScene,
    showControls,
    showNotice,
    closeNotice,
    startScene,
    strokeKind,
    toolsFor,
    type Visit,
  } from './ui/state.svelte';
  import Toolbar from './ui/Toolbar.svelte';
  import { BrushDrag, StraightLine } from './ui/drag';
  import { GridTuner } from './ui/tune';
  import { LateLinks, Visits } from './ui/visits';
  import { tip } from './ui/tip';

  let canvas: HTMLCanvasElement;
  let panelWrap = $state<HTMLElement>();
  let unsupported = $state(false);
  let ready = $state(false);
  /** Height of the header, scene name and notice; the phone panel starts below them. */
  let topHeight = $state(72);
  /** Heights of the toolbar (one row or more) and the stats: the stats and the scent legend sit above them. */
  let toolbarHeight = $state(52);
  let statsHeight = $state(20);
  /** Height of the header and the scene name alone: a notice must not move the frame of a film. */
  let headHeight = $state(72);
  /** The line of help shows until the first stroke of a tool on the picture (ADR 0125). */
  let helping = $state(true);
  /** The user closed the legend of the scent. The glow stays, and the switch Scent brings the legend back (ADR 0139). */
  let legendClosed = $state(false);
  $effect(() => {
    if (!app.settings.showScent) legendClosed = false;
  });
  /** The message of a failure that the user closed: the last picture stays, and a longer message shows again. */
  let errorClosed = $state('');
  /** A circuit has switches, and its result stands where the line would be. */
  const noTools = $derived.by(() => {
    const scene = presetById(app.scene);
    return scene?.gate !== undefined || scene?.circuit !== undefined;
  });
  /** A touch screen has no key H. */
  const touch = matchMedia('(pointer: coarse)').matches;
  /** Height of the header alone: the dialog Scenes lies below it. */
  let barHeight = $state(38);
  let [wide, high] = $state([innerWidth, innerHeight]);

  /** A film or the test of this computer runs the engine: the frame loop, the size of the page and all input rest. */
  const resting = $derived(app.filming || app.testing);
  /** The picture shows as in a film: a frame beside the card Video. With the controls hidden it takes the whole page. */
  const framed = $derived(app.video && (app.filming || !app.hideUi));
  /**
   * The names over a circuit and over the slime gate go with the controls, unless the user keeps them (ADR 0123). The show
   * has a choice of its own.
   */
  const noNames = $derived(show.on ? !show.names : (app.hideUi || app.video) && !app.names);
  /** The settings are in sight: the card Video takes their place, and the dialog Scenes lies over them. */
  const settingsShow = $derived(app.panel && !app.video && !app.scenes);
  /** While the card Video is open, a drag moves the picture in its frame, and the tools rest. */
  const tool = $derived(framed ? 'pan' : app.tool);

  /** Room of the card Video at the right, and on a phone the share of the height that the frame gets at most. */
  const CARD = { width: 364, share: 0.36 } as const;
  let kept = { left: 0, top: 0, width: 1, height: 1 };
  /** The frame of the film in CSS pixels. While a film is made it stays, so that every picture has the same layout. */
  const frame = $derived.by(() => {
    if (app.filming || !framed) return kept;
    const phone = wide <= 720;
    const [side, top] = [phone ? 8 : 12, headHeight + 24];
    const bottom = phone ? 0 : toolbarHeight + statsHeight + 32;
    const room = [
      wide - (phone ? 2 * side : side + CARD.width),
      phone ? CARD.share * high : high - top - bottom,
    ] as const;
    const [width, height] = fitBox(Math.max(1, room[0]), Math.max(1, room[1]), SIZES[film.size]);
    const left = side + Math.round((room[0] - width) / 2);
    kept = { left, top: phone ? top : top + Math.round((room[1] - height) / 2), width, height };
    return kept;
  });
  /**
   * The page that the layers over the picture are laid out on, and its scale. A film and the show have a page of a fixed
   * size, in the shape of the picture (filmPage()): the texts then have the same share of it on every screen, large enough
   * for a phone. A window that is smaller than that page shows the show without a scale.
   */
  const laid = $derived.by(() => {
    if (!framed && !show.on) return undefined;
    const box = framed ? frame : { width: wide, height: high };
    const page = filmPage(box);
    const scale = framed ? box.width / page[0] : Math.max(1, box.width / page[0]);
    return { width: box.width / scale, height: box.height / scale, scale };
  });
  /** The page address was read: from then on it follows the state. */
  let addressRead = $state(false);

  /**
   * The room in CSS pixels above a circuit for its result, and below it for its switches and the toolbar. At the sides,
   * and wherever nothing of that shows, a small margin keeps the outer lamps off the edge. `name`: below it in the show,
   * for the name of the scene.
   */
  const CIRCUIT_ROOM = { top: 90, bottom: 130, side: 24, name: 46 };

  /**
   * The canvas pixels that the page covers. A lattice has a shape of its own, so it stands beside the open panel
   * (ADR 0148), as the slime gate and the circuits did before (ADR 0121). A circuit also has its result above it and its
   * switches below it (ADR 0122). A grid shaped like the screen fills the screen, below the panel too. On a phone the
   * panel leaves no free side.
   */
  function covered() {
    const [scene, across] = [presetById(app.scene), laid?.width ?? canvas.clientWidth];
    const k = canvas.width / Math.max(1, across);
    const open = app.settings.lattice && !app.hideUi && !app.video && panelWrap;
    const panel = open && !matchMedia('(max-width: 720px)').matches ? across - open.offsetLeft : 0;
    if (!scene?.circuit) return { left: 0, right: panel * k, top: 0, bottom: 0 };
    const side = Math.min(CIRCUIT_ROOM.side, 0.03 * across);
    const top = noNames ? CIRCUIT_ROOM.side : CIRCUIT_ROOM.top;
    const free = show.on && show.names ? CIRCUIT_ROOM.name : CIRCUIT_ROOM.side;
    const bottom = app.hideUi || app.video ? free : CIRCUIT_ROOM.bottom;
    return { left: side * k, right: (panel + side) * k, top: top * k, bottom: bottom * k };
  }

  /** The page address of the view Nebula, with or without a kind and a seed (ADR 0127). It is no link of a scene. */
  const isNebula = (hash: string) => parseNebula(hash) !== undefined;
  /** The view is asked for. */
  let nebula = $state(false);
  /** The view, once its code is loaded. The start of the app does not load it. */
  let NebulaView = $state.raw<
    Component<{ fullPower: boolean; onclose: () => void; onlost: () => string }> | undefined
  >();
  /** The view shows: the slime mold rests, without steps and pictures. Until the code is there, it goes on. The view waits
   * for the end of a film. */
  const nebulaShows = $derived(nebula && NebulaView !== undefined && !resting);
  /** The slime mold rests under a nebula: that of the view, or the growing net in the show (ADR 0130). */
  const covering = $derived(nebulaShows || (show.on && show.net !== undefined));
  let nebulaButton: HTMLButtonElement;
  /** The last address of a scene. */
  let sceneHash = '';
  /** The state of an entry: the address of the scene behind the view, or the key of a scene that this page showed. */
  const stateOf = () => history.state as { behind?: string; scene?: string } | null;
  /** The entry of the history that this page made for the view holds the address of the scene behind it. */
  const sceneBehind = () => stateOf()?.behind;

  /** The scenes that Back and Forward bring back (ADR 0125). After a reload the links of their entries must do. */
  const visits = new Visits<Visit>();
  const lateLink = new LateLinks();
  /** The key of the scene on screen. A page after a reload makes other keys. */
  let shown = newKey();
  /** When the scene on screen was picked, by performance.now(); the first scene and one that came back count as old. */
  let since = -Infinity;
  /** A scene that goes sooner than this, in ms, and unchanged was only passed on the way through the list. */
  const PASSED_MS = 2000;

  function newKey() {
    return `${performance.timeOrigin}-${Math.random()}`;
  }

  /** Keeps the scene on screen for its entry, which another one leaves now. */
  function keepShown() {
    const visit = keepScene();
    visits.keep(shown, visit);
    // The browser writes only the address of the entry on top: a link that is not written yet waits for its entry.
    if (linked) return;
    const key = shown;
    void encodeLink(visit.kept.settings, visit.drawing).then(({ hash }) => {
      lateLink.set(key, `#${hash}`);
    });
  }

  /** The scene on screen goes for another one: Back brings it back. */
  function keepForBack() {
    const passed = performance.now() - since < PASSED_MS && !sceneChanged();
    if (!passed) keepShown();
    shown = newKey();
    since = performance.now();
    forgetLink();
    // While the code of the view loads, the entry on top is the one of the view.
    if (passed || nebula) history.replaceState({ scene: shown }, '', sceneHash || location.pathname + location.search);
    else history.pushState({ scene: shown }, '');
    nebula = false;
  }

  /** Goes to the scene of the entry that the browser shows now. False: only its link can open it. */
  function arrive(): boolean {
    const key = stateOf()?.scene;
    if (key === shown) return true;
    const visit = visits.take(key);
    if (key !== undefined && visit) {
      keepShown();
      [shown, since] = [key, -Infinity];
      forgetLink();
      void returnTo(visit);
      return true;
    }
    const late = key === undefined ? undefined : lateLink.get(key);
    if (late !== undefined) history.replaceState(history.state, '', late);
    // An entry from before a reload can hold the scene that is on screen: the one behind the view.
    if (location.hash !== sceneHash) return false;
    history.replaceState({ scene: shown }, '');
    return true;
  }

  function openNebula() {
    if (nebula || resting) return; // a double click
    sceneHash = location.hash;
    history.pushState({ behind: sceneHash }, '', '#nebula');
    nebula = true;
  }

  async function loadNebula() {
    // An await in a try, not then(ok, failed): Vite also loads a CSS file, and then() misses its error.
    try {
      NebulaView = (await import('./nebula/Nebula.svelte')).default;
    } catch {
      if (!nebula) return;
      closeNebula();
      showNotice('The nebula could not be loaded. Check the connection and try again.');
    }
  }

  function closeNebula() {
    if (!nebula) return;
    nebula = false;
    // Opened by the button: back to the entry of the scene. Opened by its address: no entry of a scene lies before it.
    if (sceneBehind() !== undefined) history.back();
    else history.replaceState({ scene: shown }, '', location.pathname + location.search);
  }

  /** The address changed while a film was made or the test ran. */
  let addressWaits = false;
  /**
   * Back and forward in the browser, or an address typed by hand: they open and close the view, and they bring a scene.
   * After a film, not during it.
   */
  function onpopstate() {
    addressWaits = resting || app.nebulaFilm;
    if (addressWaits) return;
    endShow();
    app.scenes = false; // the scene behind the dialog changes
    const { hash } = location;
    const open = isNebula(hash);
    // The entry may hold an old scene behind the view: a reload must bring back the last one.
    if (open && !nebula) history.replaceState({ behind: sceneHash }, '', hash);
    // A link put into the address, or an entry from before a reload: start with its link, as in a new tab.
    if (open || arrive()) nebula = open;
    else location.reload();
  }

  $effect(() => {
    if (!nebula) return;
    if (!untrack(() => NebulaView)) void loadNebula();
    // The view had the focus: it goes back to the button. A person who picked a scene while the view loaded keeps theirs.
    return () => {
      void rendered().then(() => {
        if (document.activeElement === document.body) nebulaButton.focus();
      });
    };
  });

  // The view opens over the page: a dialog that was opened while its code loaded would wait below it.
  $effect(() => {
    if (nebulaShows) app.scenes = app.learn = false;
  });

  // The frame loop of the slime mold runs only while no nebula lies over it. After an error it stays stopped.
  $effect(() => {
    const engine = ready ? getEngine() : undefined;
    // A film and the test run their steps themselves (makeFilm(), runBench()).
    if (!engine || covering || resting || untrack(() => app.error)) return;
    engine.invalidate();
    engine.start();
    return () => {
      engine.stop();
    };
  });

  /** The canvas gets the pixels of its place on the page. While a film is made, it has those of the film. */
  function resize() {
    if (resting) return;
    const dpr = Math.min(devicePixelRatio, 2);
    const { width, height } = canvas;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (w === width && h === height) return;
    [canvas.width, canvas.height] = [w, h];
    getEngine()?.resized(width, height);
  }
  // The window can have changed while a film was made.
  $effect(() => {
    if (resting) return;
    untrack(() => {
      resize();
    });
  });
  $effect(() => {
    if (resting || app.nebulaFilm) return;
    untrack(() => {
      if (addressWaits) onpopstate();
    });
  });

  onMount(() => {
    const life = new AbortController();
    // The address of the show: no control shows, not for a moment.
    const asked = parseShow(location.hash);
    if (asked) showAsked(asked);
    // Phones: show the simulation first; the settings open on demand.
    if (matchMedia('(max-width: 720px)').matches) app.panel = false;
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    void (async () => {
      // A shared link: its settings, and the scene with its food, light and walls, which startScene() loads.
      nebula = isNebula(location.hash);
      sceneHash = nebula ? (sceneBehind() ?? '') : asked ? '' : location.hash;
      const link = sceneHash.length > 1 ? await decodeLink(sceneHash.slice(1)) : undefined;
      const start = presetById(START);
      if (link) openLink(link);
      else if (start && !asked) setScene(start);
      addressRead = true;
      if (!nebula) history.replaceState({ scene: shown }, '');
      leaving.keep = keepForBack;
      try {
        // The engine lowers the grid when the device cannot hold it, also for the first allocation. The steps of a new
        // simulation wait for the build of their passes, while the frames draw the dish (ADR 0105).
        const engine = await Engine.create(canvas, $state.snapshot(app.settings), deviceAdjusted, undefined, {
          prepare: true,
          fullPower: app.fullPower,
          onCut: agentsCut,
        });
        if (life.signal.aborted) {
          engine.destroy();
          return;
        }
        if (!engine.backend.supportsCollisions) ruleUnavailable();
        engine.onError = fail;
        engine.covered = covered;
        engine.fullPower = app.fullPower; // the switch can have moved meanwhile
        setEngine(engine);
        Object.assign(globalThis, { physarum: engine });
        // The panel works before the engine exists, so a preset may have been chosen meanwhile, and the settings
        // effect below does not run again for the new engine: load what the state holds now, with its environment.
        await startScene(engine);
        engine.refit(); // the engine fitted its first grid before it knew the panel
        engine.paused = app.paused;
        ready = true; // starts the frame loop, below the view Nebula later
        showStarted();
        void engine.backend.lost.then((message) => {
          failed(`The graphics device was lost (${message}).`);
        });
      } catch (err) {
        unsupported = err instanceof GpuUnavailableError;
        const message = err instanceof Error ? err.message : String(err);
        // A browser that never could show anything says so. After a crash it gives no device for a while: the show waits.
        if (unsupported && !ranBefore()) endShow();
        failed(message, !unsupported);
      }
    })();

    const stats = setInterval(() => void updateStats(), 500);
    // A frame draws only what is new (Engine.frame): when the tab shows again, the next frame draws in any case.
    document.addEventListener('visibilitychange', () => getEngine()?.invalidate(), { signal: life.signal });
    window.addEventListener('popstate', onpopstate, { signal: life.signal });
    return () => {
      life.abort();
      leaving.keep = undefined;
      clearInterval(stats);
      observer.disconnect();
      getEngine()?.destroy();
      setEngine(undefined);
    };
  });

  // Settings → engine (live changes, resets or reallocation are decided there).
  $effect(() => {
    const snapshot = $state.snapshot(app.settings);
    const valid = constrain(snapshot);
    // Keep the UI consistent with what a shared link would load (e.g. collisions cap density at 1, and the Jones
    // model binds its scent to the trail).
    if (valid !== snapshot) adopt(valid);
    // The Slime tool goes with the slime of the model (ADR 0055): without it the first tool is selected. A new tool
    // alone runs this effect no second time.
    untrack(() => {
      keepTool(valid);
    });
    getEngine()?.apply(valid).catch(fail);
  });

  // Read both reactive values before any condition, or Svelte would not track them.
  $effect(() => {
    const paused = app.paused;
    const engine = ready ? getEngine() : undefined;
    if (engine) engine.paused = paused;
  });

  // The frame of a film runs as fast as the film will, and the show has a speed for each scene.
  $effect(() => {
    const pace = show.on ? show.pace : framed && !cannotExport() ? film.steps * FPS : undefined;
    const engine = ready ? getEngine() : undefined;
    if (engine) engine.pace = pace;
  });

  // The panel opens or closes, or another scene loads on the same grid: the picture moves to the free part. It keeps its
  // place when the controls hide: a jump would be in the film (ADR 0123).
  $effect(() => {
    const _free = [app.panel, app.scene, app.video, app.names, app.settings.lattice !== null];
    untrack(() => getEngine()?.refit());
  });

  // Settings, scene and food, light and walls → URL hash, debounced, so the address is always a shareable link. The
  // engine changes its edit list outside Svelte: app.envVersion counts the changes (state.svelte.ts). A scene and its
  // strains' origins change only with the settings or that count. The drawing is read when the timer fires, so a
  // drag records many segments for one encoding. Until the address was read at startup, it is left as it is.
  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  let urlRuns = 0;
  /** The address holds the link of what the page shows. */
  let linked = true;
  /** The link that is being made is out of date, or it belongs to another entry of the history now. */
  function forgetLink() {
    clearTimeout(urlTimer);
    urlRuns++;
  }
  /** The last link left the drawing out: the notice comes once each time a drawing grows too large. */
  let dropped = false;
  const shared = $derived({ settings: $state.snapshot(app.settings), edits: app.envVersion });
  $effect(() => {
    const { settings } = shared;
    forgetLink();
    if (!addressRead) return;
    linked = false;
    // The address of the view stays while it is open, and that of the show while it runs: a reload brings it back. During
    // a film or the test the browser can go to another entry, and the page follows it afterwards (onpopstate()).
    if (nebula || resting || show.on) return;
    urlTimer = setTimeout(() => {
      const run = urlRuns;
      void encodeLink(settings, currentDrawing()).then(({ hash, dropped: lost }) => {
        if (run !== urlRuns || nebula) return; // something changed meanwhile, or the view opened
        sceneHash = `#${hash}`;
        history.replaceState({ scene: shown }, '', sceneHash);
        linked = true;
        lateLink.drop(shown);
        if (lost && !dropped) showNotice('The drawing is too large for a link.');
        dropped = lost;
      });
    }, 400);
  });

  // Startup check: in the first 15 s of active time, lower the grid (at most twice, not below 512 cells)
  // while the frame rate stays below 40 fps (or below 90 % of a lower rate the browser gives, such as
  // 30 fps in a power saving mode) or the steps below 3/4 of what the speed asked for (ui/tune.ts). The scene's own
  // lattice keeps its cells (autoTune() in ui/state.svelte.ts, ADR 0026).
  const tuner = new GridTuner();

  function fail(err: unknown) {
    failed(`The simulation stopped: ${err instanceof Error ? err.message : String(err)}.`);
  }

  /** Nothing runs any more: the page says why, or the show brings it back. `ran`: false without a graphics device. */
  function failed(message: string, ran = true) {
    // The first reason stands. A lost device can bring more than one, and the later ones know nothing of Full power.
    if (app.error) return;
    const power = ran ? powerFailed() : '';
    app.error = message + power;
    showFailed({ ran, power: power !== '' });
  }

  // A reload would replay a shared link that may be too heavy for this device.
  function startFresh() {
    history.replaceState(null, '', location.pathname + location.search);
    location.reload();
  }

  let last = { t: performance.now(), frames: 0, step: 0 };
  let counting = false;
  async function updateStats() {
    const e = getEngine();
    if (!e) return;
    // Also while rebuilding: that time must not count.
    if (tuner.running) autoTune(tuner, e, performance.now(), document.visibilityState === 'visible' && !covering);
    if (covering || resting) {
      last = { t: performance.now(), frames: e.frames, step: e.sim.step };
      return;
    }
    // The alive count waits for the GPU, which can take longer than the 500 ms interval under load. So
    // time, frames and steps are read together before it, and two counts never overlap.
    if (e.busy || counting) return;
    const now = { t: performance.now(), frames: e.frames, step: e.sim.step };
    const dt = (now.t - last.t) / 1000;
    const rates = { fps: (now.frames - last.frames) / dt, stepsPerSecond: Math.max(0, now.step - last.step) / dt };
    last = now;
    counting = true;
    // The count is of the agents of this run: a restart while it waits for the GPU makes it one of an older run.
    const run = e.restarts;
    const counted = await e.sim
      .alive()
      .then(
        (alive) => ({ alive, run }),
        () => ({ alive: app.stats.alive, run: app.stats.run }),
      )
      .finally(() => (counting = false));
    app.stats = { ...rates, step: now.step, ...counted };
  }

  // Pointer input: pan, pinch, paint and agent tools.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- pointer bookkeeping, never rendered
  const pointers = new Map<number, [number, number]>();
  const drag = new BrushDrag();
  const line = new StraightLine();
  /** The press began with Shift: it set or ended a straight line, and its drag paints nothing (ADR 0035). */
  let straightPress = false;
  /** The pointer over the canvas, also without a press: the end of the preview of a straight line. */
  let hover: [number, number] | undefined;
  /** The preview of a straight line in CSS pixels, as wide as the brush; the UI draws it over the canvas. */
  let preview = $state<{ from: [number, number]; to: [number, number]; width: number } | undefined>();
  let held: [number, number] | undefined;
  /** The notice that no dead agents are left came during this press of the inoculate tool. */
  let toldNoDead = false;
  /** The notice has 47 words: 0.3 s per word to read them (ADR 0023, ADR 0025), not the usual 7 s. */
  const NO_DEAD_NOTICE_MS = 14_100;
  let pinch = 0;
  /** Where the press of the tool Pan began, while it can still be a tap on a patch of light of a circuit (ADR 0122). */
  let tap: [number, number] | undefined;
  /** CSS pixels that a tap may move: a finger is not still. */
  const TAP = 10;
  /** The pointer is over a patch of light that a tap switches. */
  let overPatch = $state(false);

  function twoPointers(): [[number, number], [number, number]] {
    const list = [...pointers.values()];
    return [at(list, 0), at(list, 1)];
  }

  function pos(e: PointerEvent | WheelEvent): [number, number] {
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    return [(e.clientX - r.left) * k, (e.clientY - r.top) * k];
  }

  /** Escape leaves the full screen without a key event: the controls come back then too. */
  function onfullscreenchange() {
    if (!document.fullscreenElement && app.fullScreen) backToControls();
  }

  // A stroke or a tool that is held when the show starts ends there: it would go on in the scene of the show.
  $effect(() => {
    if (!show.on) return;
    pointers.clear();
    drag.end();
    [held, tap, straightPress] = [undefined, undefined, false];
    untrack(endLine);
  });

  /** The controls come back, also out of the show. */
  function backToControls() {
    if (show.on) endShow();
    else showControls();
  }

  // The focus goes back to where it was when the controls hid: a hidden control cannot keep it.
  let focused: Element | null = null;
  $effect.pre(() => {
    if (app.hideUi) focused = document.activeElement;
  });
  $effect(() => {
    if (app.hideUi) return;
    const back = focused;
    focused = null;
    if (back instanceof HTMLElement && back !== document.body) back.focus({ preventScroll: true });
  });

  // Another scene while the card Video is open: the film takes the speed of that scene.
  $effect(() => {
    const _scene = app.scene;
    untrack(() => {
      if (app.video && !resting) openVideo();
    });
  });

  let videoButton: HTMLButtonElement;
  /** Closes the card Video. The focus goes to its button if it was in the card. */
  async function leaveVideo() {
    const inside = document.getElementById('video')?.contains(document.activeElement);
    closeVideo();
    await rendered();
    if (inside && !app.video) videoButton.focus();
  }

  const brushCells = (e: Engine) => app.brush * (canvas.width / canvas.clientWidth) * e.view.scale;
  /** The kind of stroke of the selected tool; the Electrode tool paints the selected pole (ADR 0047). */
  const strokeOf = () => strokeKind(tool, app.pole);

  function paintTo(e: Engine, p: [number, number]) {
    const kind = strokeOf();
    if (kind) drag.to(e, p, kind, Math.max(MIN_RADIUS, brushCells(e)));
  }

  /** The line from the waiting start to the pointer, or to the start itself while the pointer is off the canvas. */
  function showPreview(e: Engine | undefined) {
    const start = e && strokeOf() ? line.startOn(e) : undefined;
    if (!e || !start) {
      preview = undefined;
      return;
    }
    const k = canvas.width / canvas.clientWidth;
    const [x, y] = e.toCanvas(...start);
    const [hx, hy] = hover ?? [x, y];
    const width = (2 * Math.max(MIN_RADIUS, brushCells(e))) / e.view.scale / k;
    preview = { from: [x / k, y / k], to: [hx / k, hy / k], width };
  }

  function endLine() {
    line.end();
    showPreview(getEngine());
  }

  function onpointerdown(ev: PointerEvent) {
    const e = getEngine();
    if (!e || resting || show.on) return;
    canvas.setPointerCapture(ev.pointerId);
    const p = pos(ev);
    pointers.set(ev.pointerId, p);
    tap = pointers.size === 1 && ev.button === 0 && tool === 'pan' ? p : undefined;
    if (pointers.size === 2) {
      const [a, b] = twoPointers();
      pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
      held = undefined;
      return;
    }
    if (ev.button !== 0 || tool === 'pan') return;
    helping = false;
    drag.end();
    const kind = strokeOf();
    if (ev.shiftKey && kind) {
      straightPress = true;
      line.click(e, p, kind, Math.max(MIN_RADIUS, brushCells(e)));
      showPreview(e);
      return;
    }
    endLine();
    paintTo(e, p);
    if (tool === 'inoculate' || tool === 'cut') held = p;
    toldNoDead = false;
  }

  function onpointermove(ev: PointerEvent) {
    const e = getEngine();
    const prev = pointers.get(ev.pointerId);
    const p = pos(ev);
    if (pointers.size <= 1) hover = p;
    overPatch = e !== undefined && tool === 'pan' && !show.on && patchUnder(e, p) !== undefined;
    if (!e || !prev || resting) return;
    // A tap moves the picture only once it is a drag.
    const far = tap && (Math.hypot(p[0] - tap[0], p[1] - tap[1]) * canvas.clientWidth) / canvas.width;
    if (tap && far !== undefined && far <= TAP && patchUnder(e, tap) !== undefined) return;
    tap = undefined;
    pointers.set(ev.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = twoPointers();
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      e.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / Math.max(1, pinch));
      e.panBy((p[0] - prev[0]) / 2, (p[1] - prev[1]) / 2);
      pinch = d;
    } else if (tool === 'pan' || (ev.buttons & 4) !== 0) {
      e.panBy(p[0] - prev[0], p[1] - prev[1]);
    } else if (!straightPress) {
      paintTo(e, p);
    }
    // Also while another tool is selected: a key can select the held tool again before the pointer goes up.
    if (held) held = p;
  }

  function onpointerup(ev: PointerEvent) {
    const e = getEngine();
    const input = e && tap && ev.type === 'pointerup' ? patchUnder(e, tap) : undefined;
    if (input !== undefined && !resting) flip(input);
    tap = undefined;
    pointers.delete(ev.pointerId);
    drag.end();
    straightPress = false;
    held = undefined;
  }

  function onpointerleave() {
    hover = undefined;
    overPatch = false;
  }

  // A straight line belongs to one tool: another tool ends its start (ADR 0035), and so does the other pole of the
  // Electrode tool. The effect reads only these: the preview also reads the brush, and a new brush size keeps the start.
  $effect(() => {
    const _tool = app.tool;
    const _pole = app.pole;
    untrack(endLine);
  });

  function onwheel(ev: WheelEvent) {
    ev.preventDefault();
    if (!resting && !show.on) getEngine()?.zoomAt(...pos(ev), Math.exp(-ev.deltaY * 0.0015));
  }

  // While a tool is held, the engine applies it in every frame, by the time the frame stands for (Engine.frame). Only
  // while that tool is selected: a key can select another tool during the hold (ADR 0022, decision 31).
  $effect(() => {
    let raf = 0;
    const tick = () => {
      const e = getEngine();
      // The view moves by the wheel, a pinch, the F key or a new grid: the preview follows it in every frame.
      if (line.waiting || preview) showPreview(e);
      if (e && held && (tool === 'cut' || tool === 'inoculate')) {
        const [x, y] = e.toGrid(...held);
        const radius = brushCells(e);
        disturbed();
        if (app.tool === 'cut') e.agentTool({ kind: AgentToolKind.cut, x, y, radius, strain: 0, rate: 0 });
        else {
          const rate = inoculateRate(radius, app.settings, e.sim.agents, app.strain);
          const dead = deadLeft(e);
          // Paused, the hold runs steps only while a dead agent is known: else they would only move the scene.
          e.agentTool({ kind: AgentToolKind.inoculate, x, y, radius, strain: app.strain, rate, idle: dead !== true });
          if (dead !== false) agentsPlaced(e);
          if (!toldNoDead && dead === false) {
            toldNoDead = true;
            showNotice(
              `All agents of strain ${letter(app.strain)} are alive. Inoculate uses only dead agents. To get dead agents, raise ` +
                'Capacity in the section Growth (this restarts the scene), set Random shrinkage above 0, or select the ' +
                'start layout Empty. In that layout all agents are dead at the start.',
              NO_DEAD_NOTICE_MS,
            );
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  });

  /**
   * The last input was a press of the mouse, a pen or a finger. A button or a list that was used in this way keeps the
   * focus, but the keys belong to the picture (ADR 0125). A key that moves the focus or a choice ends it: somebody who
   * uses the keyboard has the focus where it is.
   */
  let pressed = false;
  const MOVES = /^(Tab|Home|End|Arrow.*|Page.*)$/;

  /**
   * Whether the focused element uses the key itself: a field or a list takes every key, a button, link or switch takes
   * Space and Enter, a slider and the tabs of Learn the arrows. A modal dialog takes every key. Every other key is a
   * shortcut. After a press of the mouse a closed list and a button leave their keys to the picture, but for Enter.
   */
  function keyUsed(t: HTMLElement, key: string): boolean {
    if (t.closest('dialog, textarea, [contenteditable]:not([contenteditable="false"])')) return true;
    const list = t.closest('select');
    if (list && (!pressed || opened(list))) return true;
    const input = t.closest('input');
    if (input && !['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset'].includes(input.type))
      return true;
    if (key === ' ' && pressed) return false;
    if (key === ' ' || key === 'Enter') return t.closest('button, summary, a, input, [role="button"]') !== null;
    return key.startsWith('Arrow') || key === 'Home' || key === 'End' || key.startsWith('Page');
  }

  /** The choices of the list are open. A browser without the selector `:open` cannot say it. */
  function opened(list: HTMLSelectElement): boolean {
    try {
      return list.matches(':open');
    } catch {
      return false;
    }
  }

  function onkeydown(ev: KeyboardEvent) {
    // A modal dialog has all keys, also when the focus is on no part of it.
    if (app.scenes || app.learn) return;
    const focus = ev.target as HTMLElement;
    const list = focus.closest('select');
    const open = list !== null && opened(list);
    const plain = !ev.metaKey && !ev.ctrlKey && !ev.altKey;
    if (!nebulaShows && !resting && plain && !keyUsed(focus, ev.key) && shortcut(ev)) {
      ev.preventDefault();
      // The focus goes to the picture: Space going up would still press the button.
      if (pressed && focus !== document.body) focus.blur();
    } else if (open) return;
    else if (MOVES.test(ev.key)) pressed = false;
    // A letter without a shortcut would pick another scene in the closed list.
    else if (pressed && list && plain && ev.key.length === 1) ev.preventDefault();
  }

  /** Runs the shortcut of a key. False: the key has none. */
  function shortcut(ev: KeyboardEvent): boolean {
    if (nebula && ev.key === 'Escape') {
      closeNebula(); // its code still loads
      return true;
    }
    // The show takes only its own keys: a tool or a new scale would lie in the stream.
    if (show.on) {
      if (ev.key === 'n') nextEntry();
      else if (ev.key === ' ') app.paused = !app.paused;
      else if (ev.key === 'h' || ev.key === 'Escape') endShow();
      else return false;
      return true;
    }
    // Also while the card Video is open: the tool is then the one for the time without controls.
    const picked = toolsFor(app.settings).find((x) => x.key === ev.key);
    if (picked) app.tool = picked.id;
    else if (ev.key === 'Escape' && line.waiting) endLine();
    else if (ev.key === ' ') app.paused = !app.paused;
    else if (ev.key === '.') {
      app.paused = true;
      getEngine()?.frame(performance.now(), 1);
    } else if (ev.key === 'r') getEngine()?.reset();
    else if (ev.key === 'f') getEngine()?.fitView();
    else if (ev.key === 'h') (app.hideUi ? showControls : hideControls)();
    else if (ev.key === 'Escape' && app.hideUi) showControls();
    else if (ev.key === 'Escape' && app.video) void leaveVideo();
    else if (ev.key === 'v' && !app.hideUi) (app.video ? () => void leaveVideo() : openVideo)();
    else if (ev.key === 'p') startShow();
    else if (ev.key === 's') app.settings.showScent = !app.settings.showScent;
    else if (ev.key === 'l') app.learn = true;
    else if (ev.key === 'g' && !app.hideUi)
      app.scenes ||= !ev.repeat; // held, it only opens or closes the dialog
    else if (ev.key === '[') app.brush = Math.max(4, app.brush - 4);
    else if (ev.key === ']') app.brush = Math.min(120, app.brush + 4);
    else return false;
    return true;
  }

  // Without Shift no straight line waits. The page can lose the key going up when it loses the focus.
  function onkeyup(ev: KeyboardEvent) {
    if (ev.key === 'Shift') endLine();
  }

  const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)} k` : `${n}`);
</script>

<svelte:window
  {onkeydown}
  {onkeyup}
  onpointerdowncapture={() => (pressed = true)}
  onblur={endLine}
  bind:innerWidth={wide}
  bind:innerHeight={high}
  onbeforeunload={(ev: BeforeUnloadEvent) => {
    // The browser asks: a film that is being made would be lost.
    if (app.filming || app.nebulaFilm) ev.preventDefault();
  }}
/>
<svelte:document {onfullscreenchange} />

<main
  class={[
    'app',
    {
      hide: app.hideUi,
      'no-names': noNames,
      film: app.video,
      filming: resting,
      'with-panel': app.panel || app.video,
      picking: app.scenes,
    },
  ]}
  style:--top-height="{topHeight}px"
  style:--toolbar-height="{toolbarHeight}px"
  style:--stats-height="{statsHeight}px"
>
  <!-- The picture: the simulation and what lies over it. For a film it is the frame. -->
  <div
    class={['stage', { framed }]}
    style:left={framed ? `${frame.left}px` : null}
    style:top={framed ? `${frame.top}px` : null}
    style:width={framed ? `${frame.width}px` : null}
    style:height={framed ? `${frame.height}px` : null}
  >
    <canvas
      bind:this={canvas}
      class={[`tool-${tool}`, { patch: overPatch }]}
      aria-label="Physarum simulation. Use the toolbar to place food, light, walls, electrodes, slime or agents."
      {onpointerdown}
      {onpointermove}
      {onpointerup}
      onpointercancel={onpointerup}
      {onpointerleave}
      {onwheel}
    ></canvas>

    <!--
      What belongs to the picture, so it stays when the UI is hidden. In the frame of a film and in the show it is laid out
      on a page of a fixed size and scaled: a line or a text then has the same share of the picture in every window.
    -->
    <div
      class={['over', { laid }]}
      style:width={laid && `${laid.width}px`}
      style:height={laid && `${laid.height}px`}
      style:scale={laid?.scale}
    >
      {#if !app.testing && !show.net}
        <!-- The test shows other scenes, and the growing net of the show lies over this one. -->
        <Rails />
        <CircuitLayer />
        <GateLabels />
      {/if}
    </div>

    {#if preview}
      <!-- A dark rim around a light band: it shows over the dark styles and over the white paper style. -->
      <svg class="line-preview" aria-hidden="true">
        <line
          class="rim"
          x1={preview.from[0]}
          y1={preview.from[1]}
          x2={preview.to[0]}
          y2={preview.to[1]}
          stroke-width={preview.width + 3}
        />
        <line
          class="band"
          x1={preview.from[0]}
          y1={preview.from[1]}
          x2={preview.to[0]}
          y2={preview.to[1]}
          stroke-width={preview.width}
        />
      </svg>
    {/if}
  </div>
  {#if framed && !cannotExport()}
    <p class="caption ui" style:left="{frame.left}px" style:top="{frame.top + frame.height + 6}px">
      This frame is the film. Drag and wheel move the picture in it.
    </p>
  {/if}

  <!-- One column, so the scene name never covers a notice: header, scene name, notice. -->
  <div class="top ui" bind:clientHeight={topHeight}>
    <div class="head" bind:clientHeight={headHeight}>
      <header class="brand" bind:clientHeight={barHeight}>
        <h1>Physarum</h1>
        <button
          type="button"
          class={{ open: app.scenes }}
          aria-haspopup="dialog"
          {@attach tip('G')}
          onclick={() => (app.scenes = true)}
        >
          Scenes
        </button>
        <button type="button" onclick={() => (app.learn = true)}>Learn</button>
        <button type="button" bind:this={nebulaButton} onclick={openNebula}>
          {nebula && !nebulaShows ? 'Loading…' : 'Nebula'}
        </button>
        <button
          type="button"
          bind:this={videoButton}
          aria-expanded={app.video}
          aria-controls="video"
          onclick={app.video ? closeVideo : openVideo}
        >
          Video
        </button>
        <button
          type="button"
          aria-expanded={settingsShow}
          aria-controls="settings"
          onclick={() => {
            app.panel = !settingsShow;
            app.video = false;
          }}
        >
          {settingsShow ? 'Hide settings' : 'Settings'}
        </button>
      </header>
      <SceneLabel />
    </div>
    {#if helping && !app.video && !noTools}
      <p class="help-line">
        <span>
          {#if app.scene === START}A slime mold grows to its food.{/if}
          Pick a tool below and draw {app.settings.boundary === 'dish' ? 'in the dish' : 'on the picture'}.
          {#if !touch}<span>H hides all controls.</span>{/if}
        </span>
        <Close label="Close the help" onclose={() => (helping = false)} />
      </p>
    {/if}
    {#if app.notice}
      <div class="notice">
        <p role="status">{app.notice}</p>
        <Close label="Close the notice" onclose={closeNotice} />
      </div>
    {/if}
  </div>

  {#if app.testing}
    <div class="panel-wrap card" style:--frame-end="0px"><BenchRun /></div>
  {/if}
  {#if app.video}
    <div class={['panel-wrap card', { ui: !app.filming }]} id="video" style:--frame-end="{frame.top + frame.height}px">
      <VideoCard {nebula} onclose={leaveVideo} />
    </div>
  {:else if app.panel}
    <div class="panel-wrap ui" id="settings" bind:this={panelWrap}><Panel /></div>
  {/if}

  <div class="toolbar-wrap ui" bind:clientHeight={toolbarHeight}><Toolbar /></div>

  <p class="stats ui" aria-live="off" bind:clientHeight={statsHeight}>
    <!-- Paused, a frame draws only what is new (ADR 0028): a rate of frames or steps would say nothing then. -->
    {#if app.paused}paused{:else}{app.stats.fps.toFixed(0)} fps · {app.stats.stepsPerSecond.toFixed(0)} steps/s{/if}
    · step {app.stats.step}
    {#if app.stats.alive.length}· {fmt(app.stats.alive.reduce((a, b) => a + b, 0))} agents{/if}
  </p>

  {#if app.settings.showScent && !legendClosed}
    <div class="legend-wrap ui"><ScentLegend onclose={() => (legendClosed = true)} /></div>
  {/if}

  {#if show.on}<ShowLayer />{/if}
  {#if app.error && app.error !== errorClosed && !show.on}
    <div class="error" role="alert">
      <div class="cross"><Close label="Close the message" onclose={() => (errorClosed = app.error)} /></div>
      <p>{app.error}</p>
      {#if unsupported}
        <p>
          This simulation needs WebGPU, or WebGL2 with float textures. Current Chrome, Edge, Safari and Firefox have
          them. Update your browser, try another one, or turn on hardware acceleration.
        </p>
      {:else}
        <p>Reload the page to try again, or start fresh with the default scene.</p>
        <button type="button" onclick={startFresh}>Start fresh</button>
      {/if}
    </div>
  {/if}

  <Tip />
  <Learn />
  <Scenes top={barHeight} onnebula={openNebula} />

  {#if app.hideUi && !nebulaShows}<HiddenControls quiet={show.on} onshow={backToControls} />{/if}
  {#if nebulaShows && NebulaView}<NebulaView
      fullPower={app.fullPower}
      onclose={closeNebula}
      onlost={powerFailed}
    />{/if}
</main>

<style>
  .app {
    position: fixed;
    inset: 0;
  }
  .film {
    background: #000;
  }
  .stage {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  .over {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    transform-origin: 0 0;
    pointer-events: none;
  }
  .stage.framed {
    inset: auto;
    outline: 1px solid rgba(255, 255, 255, 0.35);
  }
  .caption {
    position: absolute;
    margin: 0;
    color: var(--muted);
    font-size: 12px;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
    cursor: crosshair;
  }
  canvas.tool-pan {
    cursor: grab;
  }
  .line-preview {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .line-preview line {
    stroke-linecap: round;
  }
  .line-preview .rim {
    stroke: rgba(0, 0, 0, 0.55);
  }
  .line-preview .band {
    stroke: rgba(255, 255, 255, 0.4);
  }
  canvas.tool-pan:active {
    cursor: grabbing;
  }
  canvas.tool-pan.patch {
    cursor: pointer;
  }
  /* Every part of the page is a control (`ui`), a name over the picture (`names`) or the picture (ADR 0123). */
  .hide :global(.ui),
  .filming :global(.ui),
  .no-names :global(.names) {
    display: none;
  }
  /* Header, scene name and notice share one column, so none of them covers another. */
  .top {
    position: absolute;
    top: 12px;
    left: 12px;
    right: 12px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    pointer-events: none;
  }
  .top > :global(*) {
    pointer-events: auto;
  }
  .head {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    max-width: 100%;
  }
  /* Glass like the toolbar groups: readable over bright trails and the light paper style. */
  .brand {
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 3px 3px 3px 12px;
    border-radius: 10px;
    background: var(--glass);
    border: 1px solid var(--line);
  }
  .brand button {
    border: 0;
    background: transparent;
  }
  .brand button:hover,
  .brand button.open {
    background: rgba(255, 255, 255, 0.1);
  }
  h1 {
    margin: 0 8px 0 0;
    font-size: 17px;
    font-weight: 650;
    letter-spacing: 0.04em;
  }
  .panel-wrap {
    position: absolute;
    top: 12px;
    right: 12px;
    /* Above the toolbar, which can take two rows. */
    bottom: calc(16px + var(--toolbar-height));
    width: 340px;
    display: flex;
    border-radius: 14px;
    background: var(--glass);
    border: 1px solid var(--line);
    overflow: hidden;
  }
  /* Under the dialog Scenes and beside its button Close. It stays in the page: the focus goes back to its button. */
  .picking .panel-wrap {
    opacity: 0;
  }
  /* The card is as high as it needs. */
  .panel-wrap.card {
    bottom: auto;
    max-height: calc(100% - 28px - var(--toolbar-height));
  }
  .toolbar-wrap {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 4px;
    pointer-events: none;
  }
  .toolbar-wrap :global(.toolbar) {
    pointer-events: auto;
  }
  /* On glass like the scene name: --muted straight on the canvas had about 2.3:1 over the paper style. */
  /* Above the toolbar, which wraps into more rows on a narrow screen with the panel open. */
  .stats {
    position: absolute;
    left: 10px;
    bottom: calc(4px + var(--toolbar-height));
    margin: 0;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--glass);
    font:
      11px/1.4 ui-monospace,
      SFMono-Regular,
      Menlo,
      monospace;
    color: var(--muted);
    pointer-events: none;
  }
  /* Above the stats and the toolbar, at any height of either, on the left: the panel opens on the right. */
  .legend-wrap {
    position: absolute;
    left: 10px;
    bottom: calc(4px + var(--toolbar-height) + var(--stats-height) + 6px);
  }
  .help-line {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 0;
    padding: 2px 4px 2px 12px;
    border-radius: 14px;
    background: var(--glass);
    pointer-events: none;
  }
  .notice {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    align-self: center;
    box-sizing: border-box;
    max-width: min(560px, 100%);
    margin: 0;
    padding: 6px 6px 6px 14px;
    border-radius: 10px;
    background: var(--glass);
    border: 1px solid var(--line);
  }
  .notice p {
    flex: 1;
    margin: 3px 0;
  }
  .error {
    position: absolute;
    z-index: 2;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    /* Without it, left: 50% limits the box to the right half of the screen. */
    width: max-content;
    max-width: min(520px, calc(100vw - 32px));
    box-sizing: border-box;
    padding: 16px 20px;
    border-radius: 14px;
    background: #23110f;
    border: 1px solid #5a2a22;
  }
  .error .cross {
    float: right;
    margin: -8px -12px 0 8px;
  }
  /* Beside the open panel, the column ends at the panel, so notices center over the free canvas. */
  @media (min-width: 721px) {
    .with-panel .top {
      right: 364px;
    }
  }
  @media (max-width: 720px) {
    .brand {
      box-sizing: border-box;
      flex-wrap: wrap;
      max-width: 100%;
      padding-left: 8px;
    }
    .head {
      width: 100%;
    }
    .brand {
      width: 100%;
      justify-content: space-between;
      padding-block: 0;
    }
    /* The five buttons stay in one row on a phone of 375 pixels, as high as a finger needs. */
    .brand button {
      min-height: 44px;
      padding: 5px 3px;
    }
    h1 {
      margin-right: 2px;
      font-size: 15px;
      letter-spacing: 0;
    }
    /* Below the header, the scene name and a notice, so none of them covers the panel's controls. */
    .panel-wrap {
      top: calc(12px + var(--top-height) + 8px);
      left: 8px;
      right: 8px;
      bottom: calc(12px + var(--toolbar-height));
      width: auto;
    }
    .panel-wrap.card {
      top: calc(var(--frame-end) + 8px);
      bottom: calc(12px + var(--toolbar-height));
      max-height: none;
    }
    .caption {
      display: none;
    }
    .notice {
      width: 100%;
    }
    /* The settings cover the picture and need the room. */
    .with-panel .help-line {
      display: none;
    }
    .stats {
      display: none;
    }
    /* The panel covers the picture: its legend would cover the panel. */
    .with-panel .legend-wrap {
      display: none;
    }
  }
</style>
