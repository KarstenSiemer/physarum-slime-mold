<script module lang="ts">
  /** Whether the explanation is open; it starts so on a large screen. A choice holds until the page loads again. */
  let chosen: boolean | undefined;
  /** The last choices of this page: they hold when the view opens again. */
  let lastKind: KindId = 'growing';
  let lastPalette: PaletteId = 'nebula';
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { GpuUnavailableError, initGpu, OutOfMemoryError } from '../engine/gpu';
  import { memoryBudget } from '../engine/sizing';
  import { askEncoder, cannotExport, exportTo, stopFilm, type Said } from '../ui/film/state.svelte';
  import { SIZES } from '../ui/film/film';
  import HiddenControls from '../ui/HiddenControls.svelte';
  import { app, showNotice } from '../ui/state.svelte';
  import { nebulaHash, parseNebula, type KindId } from './address';
  import Explanation from './Explanation.svelte';
  import { nebulaFilmName, nebulaSource, nebulaYouTube, probe, tooYoung, type FilmOrder, type Measured } from './film';
  import FilmCard from './FilmCard.svelte';
  import {
    KINDS,
    PALETTE_NAMES,
    paletteStripes,
    SPEEDS,
    smaller,
    type Device,
    type KindPlan,
    type PaletteId,
    type Running,
  } from './kinds';
  import { Softness } from './late';
  import NetExplanation from './rim/Explanation.svelte';
  import { errorOf, scoped } from './scoped';
  import { pictureSize } from './sizes';

  interface Props {
    /** The switch Full power of the app is on (ADR 0124). */
    fullPower: boolean;
    onclose: () => void;
    /** The graphics card was lost: turns Full power off and says so in a sentence, or gives an empty text. */
    onlost: () => string;
  }
  let { fullPower, onclose, onlost }: Props = $props();

  /** Pictures that are not finished yet, at most: a slow graphics card then shows fewer pictures and stays quick. */
  const MOST_IN_FLIGHT = 2;
  /** Pictures after the last change while paused: the light settles, then the graphics card rests. */
  const SETTLE_PICTURES = 90;
  /** How long the card Video waits for a young net to grow before it measures, in ms: 3 s are enough at normal speed. */
  const GROW_FIRST = 6000;
  /** Save PNG: the longer side has at least so many pixels, and the picture at most so many: those of 4K. */
  const PHOTO_SIDE = 1920;
  const PHOTO_PIXELS = 3840 * 2160;
  /** Bytes per pixel of a still, for the kind that needs more. */
  const PHOTO_BYTES = 40;

  const query = new URLSearchParams(location.search);
  const tiny = query.get('nebula') === 'tiny';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The switch counts when the view opens, and when it starts again after a failure, which can turn the switch off.
  const hint = (navigator as { deviceMemory?: number }).deviceMemory;
  const thisDevice = (): Device => ({
    budget: memoryBudget(hint, fullPower),
    touch: matchMedia('(pointer: coarse)').matches,
    fullPower,
    tiny,
  });
  let card = $state.raw(untrack(thisDevice));
  /** A film may take half of what Full power may, also without that switch: a click asked for it, not a link (ADR 0129). */
  const filmBudget = memoryBudget(hint, true) / 2;

  const asked = parseNebula(location.hash);
  let kind = $state.raw(KINDS[asked?.kind ?? lastKind]);
  const plans = $derived(kind.plans(card));
  /** A person picked the seed, or the address names it: then the other kind takes the same one. */
  let seedPicked = asked?.seed !== undefined;
  let seed = $state(asked?.seed ?? untrack(() => kind).seed);
  let plan = $state.raw<KindPlan>(untrack(() => plans).own);
  let palette = $state(lastPalette);
  let speed = $state(1);
  /** The pictures come late, and only fewer agents would help. */
  let slow = $state(false);
  /** The picture has fewer pixels than the window, because pictures came late. */
  let softer = $state(false);
  /** Save PNG draws. */
  let saving = $state(false);
  /** The card Video measures this computer: the live picture rests. */
  let measuring = false;
  /** On a small screen: the controls that are used less show too. */
  let moreControls = $state(false);
  let paused = $state(false);
  let explain = $state(chosen ?? matchMedia('(min-width: 721px) and (pointer: fine)').matches);
  /** A sentence over the picture: what the view waits for, or why there is none. */
  let message = $state('Starting…');
  let failed = $state(false);
  /** Another try cannot help: the browser has no WebGPU. */
  let final = $state(false);
  /** With reduced motion: the net grows and no picture shows yet. */
  let growing = $state(false);
  /** Only the nebula shows, for a film of the screen (ADR 0123). */
  let hidden = $state(false);
  /** The card Video is open, in place of the explanation. */
  let filmCard = $state(false);
  /** A film is being made, from the click on: the picture and all input rest. */
  let filming = $state(false);
  /** What the last film says. */
  let said = $state<Said>();
  /** The address changed while a film was made. */
  let addressWaits = false;
  /** The graphics device is there: from then on a person can choose the agents. */
  let ready = $state(false);

  let dialog: HTMLDialogElement;
  /** This view has left the page. */
  let gone = false;
  let canvas: HTMLCanvasElement;
  let closeButton: HTMLButtonElement;

  let device: GPUDevice | undefined;
  let context: GPUCanvasContext | undefined;
  let nebula: Running | undefined;
  /** The seed that `nebula` runs. */
  let running = 0;
  let raf = 0;
  let last: number | undefined;
  let inFlight = 0;
  let still = 0;
  /** With full power a person asked for the best picture (ADR 0124). */
  let soft = new Softness(untrack(() => card).fullPower);
  /** The next picture gets a new size: between two pictures, so that no empty canvas shows. */
  let refit = false;
  /** Counts the beginnings of a nebula: one that still grows without a picture stops for the next. */
  let begun = 0;
  /** Counts the ends: work of an older run stops. */
  let run = 0;
  /** Counts the choices of agents and the ends: only the last choice becomes a nebula. */
  let making = 0;
  /** The last build. The next one waits for it, so that two never take memory together. */
  let building: Promise<unknown> = Promise.resolve();
  /** Takes the listeners of the last camera from the canvas. */
  let release: (() => void) | undefined;

  onMount(() => {
    dialog.showModal();
    // The view itself, not the canvas: a ring around the whole picture would frame it.
    dialog.focus();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    lastKind = kind.id;
    // A reload, a copied link, and Back from an address typed later then bring the same nebula.
    if (!asked?.kind || !asked.seed) keepAddress();
    void open();
    void askEncoder();
    return () => {
      observer.disconnect();
      if (filming) stopFilm();
      end();
      gone = true;
      dialog.close();
    };
  });

  /** Frees everything on the graphics card. The slime mold has a device of its own and does not notice. */
  function end() {
    run++;
    making++;
    cancelAnimationFrame(raf);
    clear();
    context?.unconfigure();
    device?.destroy();
    device = context = undefined;
    ready = growing = saving = false;
    inFlight = 0;
  }

  function clear() {
    release?.();
    nebula?.destroy();
    release = nebula = globalThis.nebula = undefined;
    saving = measuring = false;
  }

  function fail(text: string, forever = false) {
    end();
    failed = true;
    final = forever;
    hidden = slow = softer = false;
    message = `${text} ${forever ? '' : 'Choose a kind of nebula to try again. '}The slime mold goes on when you close this view.`;
    closeButton.focus();
  }
  const outOfMemory = () => {
    // Full power would ask for the same memory at the next start.
    fail(`The graphics memory is too small for the nebula.${onlost()}`);
  };

  const reason = (err: unknown) =>
    (err instanceof Error ? err.message : String(err)).replace(/\n[^]*/, '').replace(/\.?$/, '.');

  async function open() {
    const mine = run;
    if (query.get('backend') === 'webgl2') {
      fail('The nebula needs WebGPU, and the address of this page asks for WebGL2.', true);
      return;
    }
    try {
      const gpu = await initGpu();
      if (mine !== run) {
        gpu.device.destroy();
        return;
      }
      device = gpu.device;
      void device.lost.then((info) => {
        if (mine === run) fail(`The nebula lost the graphics device (${info.message || info.reason}).${onlost()}`);
      });
      device.addEventListener('uncapturederror', ({ error }) => {
        // An error during a film ends the film (nebulaSource()).
        if (mine !== run || filming) return;
        if (error instanceof GPUOutOfMemoryError) outOfMemory();
        else fail(`The nebula stopped: ${reason(error.message)}`);
      });
      context = canvas.getContext('webgpu') ?? undefined;
      if (!context) throw new Error('The canvas gives no WebGPU');
      context.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
      ready = true;
      await make(plan);
      if (mine !== run) return;
      raf = requestAnimationFrame(loop);
    } catch (err) {
      if (mine !== run) return;
      if (err instanceof GpuUnavailableError)
        fail(`The nebula needs WebGPU. ${reason(err)} A current Chrome, Edge or Safari has it.`, true);
      else stopped(err);
    }
  }
  function stopped(err: unknown) {
    if (err instanceof OutOfMemoryError) outOfMemory();
    else fail(`The nebula stopped: ${reason(err)}`);
  }

  /** Makes the nebula of a plan in place of the last one. A later call or the end makes this one stop. */
  async function make(wanted: KindPlan) {
    const mine = ++making;
    clear();
    plan = wanted;
    message = 'Starting…';
    const { all } = plans;
    const made = building.then(() => (mine === making ? create(wanted, all) : undefined));
    building = made.catch(() => undefined);
    try {
      const next = await made;
      if (!next) return;
      if (mine !== making) {
        next.nebula.destroy();
        return;
      }
      ({ plan } = next);
      nebula = globalThis.nebula = next.nebula;
      nebula.setPalette?.(palette);
      release = nebula.camera.attach(canvas);
      fit();
      aim(true);
      // Another one can have been asked for while this one was built.
      if (running === seed) await begin();
      else show();
    } catch (err) {
      if (mine === making) throw err;
    }
  }

  /** A plan that does not fit into the memory gives way to the next smaller one. */
  async function create(wanted: KindPlan, all: KindPlan[]): Promise<{ plan: KindPlan; nebula: Running } | undefined> {
    if (!device) return undefined;
    try {
      running = seed;
      const made = await wanted.create(device, navigator.gpu.getPreferredCanvasFormat(), running);
      // The pictures take memory too.
      const error = errorOf(
        await scoped(device, () => {
          made.resize(...size(wanted));
        }),
      );
      if (error) {
        made.destroy();
        throw error;
      }
      return { plan: wanted, nebula: made };
    } catch (err) {
      const next = smaller(wanted, all);
      if (!(err instanceof OutOfMemoryError) || !next) throw err;
      return create(next, all);
    }
  }

  /** With reduced motion the grown nebula comes first; the pictures wait for it. It stands still until Play. */
  async function begin() {
    const current = nebula;
    if (!current) return;
    const mine = ++begun;
    const old = () => nebula !== current || mine !== begun;
    current.setSpeed(speed);
    if (calm) {
      message = 'The nebula grows. This takes a few seconds.';
      growing = true;
      await current.finish(old);
      if (old()) return;
      growing = false;
      paused = true;
    }
    message = '';
    last = undefined;
    still = 0;
    slow = false;
    soft.begin();
  }

  const size = (of: KindPlan) =>
    pictureSize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, of.pixels, soft.part);

  function fit() {
    if (!nebula || filming) return;
    softer = soft.part < 1;
    const [w, h] = size(plan);
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    nebula.resize(w, h);
    aim();
    still = 0;
  }

  /** The open text covers a part of the picture: the nebula shows in the middle of the rest. */
  function aim(atOnce = calm) {
    const box = cover?.getBoundingClientRect();
    if (!nebula) return;
    const [w, h] = [Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight)];
    // The text lies at the right, or on a tall screen below.
    if (!box?.width) nebula.aim?.(0, 0, atOnce);
    else if (box.left > 0.3 * w) nebula.aim?.((box.left / w - 1) / 2, 0, atOnce);
    else nebula.aim?.(0, (1 - box.top / h) / 2, atOnce);
    still = 0;
  }
  let panel = $state<HTMLElement>();
  const cover = $derived((explain || filmCard) && !hidden ? panel : undefined);
  $effect(() => {
    aim();
  });

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    if (!nebula || growing || saving || measuring || filming || inFlight >= MOST_IN_FLIGHT) return;
    const dt = last === undefined ? 0 : Math.max(0, now - last) / 1000;
    last = now;
    still = paused && !nebula.camera.moving ? still + 1 : 0;
    if (refit) {
      refit = false;
      fit();
    }
    if (still <= SETTLE_PICTURES) draw(dt);
  }

  function draw(dt: number) {
    if (!nebula || !context || !device) return;
    try {
      nebula.frame(dt, context.getCurrentTexture().createView(), paused);
    } catch (err) {
      fail(`The nebula stopped: ${reason(err)}`);
      return;
    }
    inFlight++;
    const [current, from] = [nebula, performance.now()];
    const done = () => {
      inFlight = Math.max(0, inFlight - 1);
      if (current !== nebula || paused || saving || measuring || document.hidden) return;
      const now = performance.now();
      const news = soft.picture(now, now - from, current.heavy);
      if (news === 'size') refit = true;
      else if (news === 'slow') slow = plans.choices[0] !== plan;
      else if (news === 'well') slow = false;
    };
    device.queue.onSubmittedWorkDone().then(done, done);
  }

  function another() {
    if (failed) return;
    // Any other seed. The address keeps it, so a link brings the same nebula again, and it names the picture of Save PNG.
    seed = 1 + Math.floor(Math.random() * 999_999);
    seedPicked = true;
    keepAddress();
    show();
  }

  const keepAddress = () => {
    history.replaceState(history.state, '', nebulaHash(kind.id, seed));
  };

  /** Runs the seed. While a nebula is built, that one takes the seed when it is ready. */
  function show() {
    paused = false;
    if (!nebula) return;
    running = seed;
    nebula.seed(seed);
    void begin();
  }

  /** Another kind or another seed put into the address while the view is open. */
  function onpopstate() {
    addressWaits = filming;
    if (addressWaits) return;
    const next = parseNebula(location.hash);
    if (!next || final) return;
    const [other, before] = [KINDS[next.kind ?? kind.id], seed];
    if (next.seed) [seed, seedPicked] = [next.seed, true];
    if (other !== kind || failed) use(other);
    else if (seed !== before) show();
    if (!next.kind || !next.seed) keepAddress();
  }

  /** After a failure also the kind that failed: it gets a new device. */
  function pickKind(id: KindId) {
    if (failed ? final : id === kind.id) return;
    use(KINDS[id]);
    keepAddress();
  }

  function use(next: typeof kind) {
    if (failed) card = thisDevice();
    kind = next;
    text?.scrollTo(0, 0);
    lastKind = next.id;
    if (!seedPicked) ({ seed } = next);
    void start(plans.own);
  }

  function pickAgents(agents: number) {
    const wanted = plans.choices.find((p) => p.agents === agents);
    if (!wanted) return;
    // Other work for the graphics card: sharp again. Another kind or seed keeps the size, or a slow card would be late anew.
    soft = new Softness(card.fullPower);
    void start(wanted);
  }

  function sharpen() {
    soft.keepSharp();
    refit = true;
    // The button goes away with its line.
    dialog.focus();
  }

  async function start(wanted: KindPlan) {
    const mine = run;
    paused = false;
    growing = false;
    if (failed) {
      failed = false;
      plan = wanted;
      message = 'Starting…';
      soft = new Softness(card.fullPower);
      await tick(); // the canvas has a size again
      if (mine === run && !gone) void open();
      return;
    }
    if (!ready) {
      plan = wanted; // open() makes it when the device is there
      return;
    }
    try {
      await make(wanted);
    } catch (err) {
      if (mine === run) stopped(err);
    }
  }

  function pause() {
    if (!growing) paused = !paused;
  }

  function pickPalette(id: PaletteId) {
    palette = lastPalette = id;
    nebula?.setPalette?.(id);
    still = 0;
  }

  function pickSpeed(value: number) {
    speed = value;
    nebula?.setSpeed(value);
    soft.reset();
    slow = false;
  }

  /** A canvas keeps its picture only until the end of the task that drew it: call this in the same one. */
  const png = (from: HTMLCanvasElement) =>
    new Promise<Blob | null>((resolve) => {
      from.toBlob(resolve);
    });

  /** Saves this moment as a still in the size of the window, also when the live picture is smaller. */
  async function save() {
    if (!nebula || !device || saving || growing) return;
    const [current, on, name] = [nebula, device, `nebula-${kind.id}-${running}.png`];
    saving = true;
    try {
      const { clientWidth: w, clientHeight: h } = canvas;
      const most = tiny ? plan.pixels : Math.min(PHOTO_PIXELS, card.budget / 4 / PHOTO_BYTES);
      const photo = document.createElement('canvas');
      [photo.width, photo.height] = pictureSize(w, h, Math.max(devicePixelRatio, PHOTO_SIDE / Math.max(w, h)), most);
      let taken: Promise<Blob | null> | undefined;
      const errors = await scoped(on, () => {
        const from = photo.getContext('webgpu');
        from?.configure({ device: on, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
        if (from) current.photo(from.getCurrentTexture().createView(), photo.width, photo.height);
        taken = png(photo);
      });
      let blob = await taken;
      if (current !== nebula) return;
      fit();
      // Too little memory for the large one: then the live picture.
      if (errors.length > 0 || !blob) {
        draw(0);
        blob = (await png(canvas)) ?? undefined;
      }
      if (blob) download(blob, name);
    } catch (err) {
      if (current === nebula) fail(`The nebula stopped: ${reason(err)}`);
    } finally {
      if (current === nebula) {
        saving = false;
        last = undefined;
        soft.reset();
      }
    }
  }

  /** The nebula runs and shows. */
  const runs = $derived(message === '' && !growing && !saving);

  function toggleFilm() {
    // It always closes: the graphics card can stop, or the browser say late that it has no encoder.
    if (!filmCard && (failed || cannotExport())) return;
    filmCard = !filmCard;
    said = undefined;
    moreControls = false;
    text?.scrollTo(0, 0);
    if (!filmCard) dialog.focus();
  }

  /** How long this computer draws, for the time that the card says; undefined when another nebula or a film came in between. */
  async function measure(): Promise<Measured | undefined> {
    const [current, on] = [nebula, device];
    if (!current || !on || !runs) return {};
    const over = () => current !== nebula || filming;
    const limit = performance.now() + GROW_FIRST;
    while (!over() && !paused && tooYoung(current) && performance.now() < limit)
      await new Promise((done) => setTimeout(done, 100));
    if (over()) return undefined;
    measuring = true;
    try {
      const unit = await probe(on, current, tiny ? SIZES.tiny : SIZES.hd, over);
      return over() ? undefined : { unit };
    } catch {
      return {}; // the time is only a help
    } finally {
      if (current === nebula) {
        measuring = false;
        last = undefined;
        fit();
      }
    }
  }

  /**
   * Makes a film. From the beginning the nebula of the page gives its memory to the colony of the film, and starts again
   * after it: no browser says how much memory is free. From now it is the nebula of the page itself.
   */
  async function record({ choice, colony, plan: { times, work } }: FilmOrder) {
    if (filming || !runs || !nebula || !device || !context) return;
    const [live, on, screen, { size, start, fade }] = [nebula, device, context, choice];
    const fresh = start === 'beginning';
    const named = {
      kind: kind.id,
      seed: running,
      palette,
      agents: colony.agents,
      now: !fresh,
      speed: fresh ? choice.speed : speed,
    };
    said = undefined;
    filming = app.nebulaFilm = true;
    try {
      said = await exportTo({
        name: nebulaFilmName(named, SIZES[size]),
        youTube: nebulaYouTube(named, location.origin + location.pathname),
        size,
        pictures: times.length,
        fade,
        work: (n) => work[n] ?? 0,
        said: { memory: 'The memory of the graphics card is too small. Take a smaller colony or Full HD.' },
        source() {
          if (fresh) clear();
          return nebulaSource({
            device: on,
            canvas,
            context: screen,
            plan: colony,
            seed: named.seed,
            palette,
            speed: choice.speed,
            times,
            running: fresh ? undefined : live,
          });
        },
      });
    } finally {
      filming = app.nebulaFilm = false;
      last = undefined;
      soft.reset();
      if (!gone && !failed) goOn();
      if (addressWaits && !gone) onpopstate();
    }
    // Back during the film closed the view at its end, and the card with it.
    await tick();
    if (gone && said) showNotice(said.text);
  }
  /** After a film: the nebula that was filmed, or a new one in place of the one that made room. */
  function goOn() {
    if (nebula) fit();
    else void start(plan);
  }

  function download(blob: Blob, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    // Revoking at once can cancel the download in some browsers.
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
    }, 10_000);
  }

  function hide(on: boolean) {
    hidden = on && !failed;
    // The button that was pressed goes away: the keys must still reach the view.
    dialog.focus();
  }

  /** Height of the bar of buttons: the text ends above it. */
  let bar = $state(60);
  let text = $state<HTMLElement>();
  let words = $state<HTMLElement>();
  /** More of the explanation follows below: its lower edge fades out. */
  let more = $state(false);
  const look = () => (more = !!text && text.scrollHeight - text.scrollTop - text.clientHeight > 8);
  $effect(() => {
    if (!text || !words) return;
    const observer = new ResizeObserver(look);
    // The words too: another kind has other ones in a box of the same size.
    observer.observe(text);
    observer.observe(words);
    return () => {
      observer.disconnect();
    };
  });

  function toggleExplanation() {
    explain = chosen = filmCard || !explain;
    filmCard = false;
    moreControls = false;
  }
  /** Only a small screen has this button. There is no room for all controls and the text. */
  function toggleMore() {
    moreControls = !moreControls;
    if (moreControls) explain = chosen = filmCard = false;
  }

  /** The last press came from the mouse, a pen or a finger: then the nebula has the keys (ADR 0125). */
  let pressed = false;
  function giveKeys(ev: Event) {
    const { target } = ev;
    if (pressed && target instanceof Element && target.closest('.toolbar, .kinds, .slow')) dialog.focus();
  }

  function onkeydown(ev: KeyboardEvent) {
    pressed = false;
    const target = ev.target as HTMLElement;
    if (filming) {
      // A second Escape closes a dialog also when `cancel` was prevented, and that would end the film.
      if (ev.key === 'Escape') ev.preventDefault();
      return;
    }
    if (ev.metaKey || ev.ctrlKey || ev.altKey || target.closest('select')) return;
    // A button, a link and the title of a fold use Space themselves, and the open text scrolls with the arrows.
    if (target.closest('input[type="number"]')) return;
    if (ev.key === ' ' && target.closest('button, a, summary, input')) return;
    if (ev.key.startsWith('Arrow') && target.closest('.explanation')) return;
    if (ev.key === ' ') pause();
    else if (ev.key.toLowerCase() === 'n') another();
    else if (ev.key.toLowerCase() === 'h') hide(!hidden);
    else if (ev.key.toLowerCase() === 'v' && !hidden) toggleFilm();
    else if (!nebula?.camera.key(ev.key)) return;
    ev.preventDefault();
  }
</script>

<svelte:window {onpopstate} />

<!-- A modal dialog: the rest of the page rests and takes no focus, and Escape closes it. -->
<dialog
  bind:this={dialog}
  tabindex="-1"
  class:explain={explain || filmCard}
  class:hidden
  class:filming
  style:--bar="{bar}px"
  aria-labelledby="nebula-title"
  {onkeydown}
  onpointerdown={() => (pressed = true)}
  onclick={(ev) => {
    if (!(ev.target as Element).closest('select')) giveKeys(ev);
  }}
  onchange={giveKeys}
  oncancel={(ev) => {
    ev.preventDefault();
    if (filming) return;
    if (hidden) hide(false);
    else if (filmCard) toggleFilm();
    else onclose();
  }}
  onclose={() => {
    // The browser closed the dialog. The close above also ends here, but late: Forward may have opened the next view.
    if (!gone) onclose();
  }}
>
  <canvas
    bind:this={canvas}
    tabindex="0"
    aria-label="Nebula. {kind.label} Drag or use the arrow keys to turn it, plus and minus to zoom, Space to pause, N for another one."
    hidden={failed}
  ></canvas>

  <div class="top">
    <header>
      <h2 id="nebula-title">Nebula</h2>
      <button bind:this={closeButton} type="button" onclick={onclose} title="Escape">Close</button>
    </header>
    <div class="group kinds" role="group" aria-label="Kind of nebula">
      {#each Object.values(KINDS) as { id, name, line } (id)}
        <button
          type="button"
          aria-pressed={kind.id === id}
          title={line}
          disabled={final}
          onclick={() => {
            pickKind(id);
          }}
        >
          {name}
        </button>
      {/each}
    </div>
    <p class="chip">{kind.art}</p>
    <div class="chip slow" class:shown={slow || softer}>
      <span role="status">
        {#if slow}
          Slow here? Fewer agents give more pictures.
        {:else if softer}
          Softer picture: the graphics card is busy.
        {/if}
      </span>
      {#if softer}<button type="button" onclick={sharpen}>Sharp again</button>{/if}
    </div>
  </div>

  {#if filmCard}
    <div class="explanation video" id="nebula-video" bind:this={panel}>
      <FilmCard
        page={plan}
        all={tiny ? [] : plans.all}
        {seed}
        palette={kind.palettes ? palette : undefined}
        {speed}
        budget={filmBudget}
        {runs}
        {filming}
        {said}
        clock={() => ({ at: nebula?.clock ?? 0, pace: nebula?.pace ?? 1 })}
        probe={measure}
        onfilm={record}
        onclose={toggleFilm}
      />
    </div>
  {:else if explain}
    <div class="explanation" id="nebula-explanation" bind:this={panel}>
      <!-- The text scrolls, so the keyboard must reach it. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div
        class="text"
        class:more
        role="region"
        aria-label="What is this?"
        tabindex="0"
        bind:this={text}
        onscroll={look}
      >
        <div bind:this={words}>
          {#if kind.id === 'growing'}
            <NetExplanation agents={plan.agents} cells={plan.cells} {palette} />
          {:else}
            <Explanation agents={plan.agents} />
          {/if}
        </div>
      </div>
    </div>
  {/if}

  <p class="message" class:shown={message} class:failed role={failed ? 'alert' : 'status'}>{message}</p>

  <div class="toolbar" class:all={moreControls} role="toolbar" aria-label="Nebula controls" bind:clientHeight={bar}>
    {#if !failed}
      <div class="group">
        <button type="button" class="play" aria-pressed={!paused} disabled={growing} onclick={pause} title="Space">
          {paused ? 'Play' : 'Pause'}
        </button>
        <button type="button" onclick={another} title="N">New nebula</button>
      </div>
      <label class="group list rare">
        <span>Speed</span>
        <select
          value={speed}
          onchange={(ev) => {
            pickSpeed(Number(ev.currentTarget.value));
          }}
        >
          {#each SPEEDS as value (value)}
            <option {value}>{value} ×</option>
          {/each}
        </select>
      </label>
      <label class="group list rare">
        <span>Agents</span>
        <select
          value={plan.agents}
          disabled={!ready}
          onchange={(ev) => {
            pickAgents(Number(ev.currentTarget.value));
          }}
        >
          {#each plans.choices as { agents } (agents)}
            <option value={agents}>{agents.toLocaleString('en')}</option>
          {/each}
        </select>
      </label>
      {#if kind.palettes}
        <div class="group" role="group" aria-label="Colors">
          {#each Object.entries(PALETTE_NAMES) as [id, name] (id)}
            <button
              type="button"
              class="swatch"
              aria-pressed={palette === id}
              aria-label={name}
              title={name}
              onclick={() => {
                pickPalette(id as PaletteId);
              }}
            >
              <span style:background={paletteStripes(id as PaletteId)}></span>
            </button>
          {/each}
        </div>
      {/if}
      <div class="group">
        <button type="button" class="rare" disabled={!ready || growing || saving} onclick={save}>
          {saving ? 'Saving…' : 'Save PNG'}
        </button>
        {#if !cannotExport()}
          <button
            type="button"
            class="rare"
            aria-expanded={filmCard}
            aria-controls="nebula-video"
            onclick={toggleFilm}
            title="V"
          >
            Video
          </button>
        {/if}
        <button
          type="button"
          onclick={() => {
            hide(true);
          }}
          title="H"
        >
          Hide controls
        </button>
        <button type="button" class="more" aria-expanded={moreControls} onclick={toggleMore}> More </button>
      </div>
    {/if}
    <div class="group">
      <button
        type="button"
        aria-expanded={explain && !filmCard}
        aria-controls="nebula-explanation"
        onclick={toggleExplanation}
      >
        What is this?
      </button>
    </div>
  </div>

  {#if hidden}<HiddenControls
      onshow={() => {
        hide(false);
      }}
    />{/if}
</dialog>

<style>
  dialog {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    overflow: hidden;
    background: #000;
    color: var(--fg);
    outline: none;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
    cursor: grab;
  }
  canvas[hidden] {
    display: none;
  }
  canvas:active {
    cursor: grabbing;
  }
  canvas:focus-visible {
    outline-offset: -3px;
  }
  .hidden :is(.top, .explanation, .toolbar),
  .filming :is(.top, .toolbar, .message) {
    display: none;
  }
  /* The whole film shows beside the card. */
  .filming canvas {
    width: calc(100% - min(360px, 40vw) - 12px);
    object-fit: contain;
    pointer-events: none;
  }
  .top {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    pointer-events: none;
  }
  header,
  .group,
  .chip,
  .explanation {
    background: var(--glass);
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  header {
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 3px 3px 3px 12px;
    pointer-events: auto;
  }
  h2 {
    margin: 0 8px 0 0;
    font-size: 17px;
    font-weight: 650;
    letter-spacing: 0.04em;
  }
  header button,
  .group button {
    border: 0;
    background: transparent;
  }
  header button:hover,
  .group button:hover {
    background: rgba(255, 255, 255, 0.1);
  }
  .chip {
    margin: 0;
    padding: 2px 8px;
    border-radius: 6px;
    color: var(--muted);
    font-size: 12px;
  }
  .slow {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .slow:not(.shown) {
    display: none;
  }
  .slow button {
    padding: 0 6px;
    font-size: 12px;
    pointer-events: auto;
  }
  .swatch {
    padding: 5px 6px;
  }
  .swatch span {
    display: block;
    width: 24px;
    height: 18px;
    border-radius: 5px;
  }
  .swatch[aria-pressed='true'] span {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .explanation {
    position: absolute;
    top: 12px;
    right: 12px;
    bottom: calc(var(--bar) + 8px); /* above the buttons, however many rows they need */
    width: min(360px, 40vw);
    box-sizing: border-box;
    border-radius: 14px;
    overflow: hidden;
  }
  .explanation.video {
    display: flex;
  }
  .text {
    height: 100%;
    box-sizing: border-box;
    padding: 16px 18px;
    border-radius: 13px;
    line-height: 1.55;
    overflow-y: auto;
  }
  /* The words of both explanations. */
  .text :global(h3) {
    margin: 16px 0 6px;
    font-size: 14px;
  }
  .text :global(h3:first-child) {
    margin-top: 0;
  }
  .text :global(p) {
    margin: 0 0 8px;
  }
  .text :global(.formula) {
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--control);
    text-align: center;
    line-height: 1.9;
  }
  .text :global(sub),
  .text :global(sup) {
    font-size: 0.75em;
    line-height: 0;
  }
  .text :global(a) {
    color: var(--accent);
  }
  .text :global(ul) {
    margin: 0 0 8px;
    padding-left: 18px;
  }
  .text :global(li) {
    margin-bottom: 4px;
  }
  .text :global(details) {
    margin-bottom: 8px;
  }
  .text :global(summary) {
    margin-bottom: 4px;
    cursor: pointer;
  }
  .text:focus-visible {
    outline-offset: -2px;
  }
  .text.more {
    mask-image: linear-gradient(#000 calc(100% - 72px), transparent calc(100% - 4px));
  }
  .message {
    position: absolute;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    width: max-content;
    max-width: min(420px, calc(100vw - 48px));
    margin: 0;
    box-sizing: border-box;
    text-align: center;
    pointer-events: none;
  }
  .message.shown {
    padding: 10px 16px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--glass);
    color: var(--fg);
  }
  .message.failed {
    padding: 16px 20px;
  }
  .toolbar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 4px;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    padding: 8px;
    pointer-events: none;
  }
  .group {
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 3px;
    pointer-events: auto;
  }
  .group button[aria-expanded='true'],
  .group button[aria-pressed='true']:not(.play) {
    background: rgba(255, 255, 255, 0.12);
  }
  .list {
    gap: 8px;
    padding-left: 12px;
    color: var(--muted);
  }
  .list select {
    color: var(--fg);
  }
  @media (pointer: coarse) {
    /* Large enough for a thumb. */
    .group button,
    header button,
    .list select {
      min-height: 38px;
    }
  }
  @media (max-width: 720px) {
    /* The text lies in the lower part, so the nebula stays in sight above it. */
    .explanation {
      top: 42%;
      left: 8px;
      right: 8px;
      width: auto;
    }
    .filming canvas {
      width: 100%;
      height: 42%;
    }
    .explain .message.failed {
      top: 26%;
    }
  }
  .toolbar .more {
    display: none;
  }
  /* A phone on its side, or a very narrow one: the buttons would cover the nebula. */
  @media (pointer: coarse) and (max-height: 500px), (max-width: 359px) {
    .toolbar .more {
      display: block;
    }
    .toolbar:not(.all) .rare {
      display: none;
    }
  }
  @media (min-width: 721px) {
    .explain .message {
      left: calc(50% - min(186px, 20vw));
      max-width: 34vw;
    }
  }
</style>
