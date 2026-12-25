<script module lang="ts">
  /** Whether the explanation is open; it starts so on a large screen. A choice holds until the page loads again. */
  let chosen: boolean | undefined;
  /** The last choices of this page: they hold when the view opens again. */
  let lastKind: KindId = 'growing';
  let lastPalette: PaletteId = 'nebula';
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { GpuUnavailableError, initGpu, OutOfMemoryError } from '../engine/gpu';
  import { memoryBudget } from '../engine/sizing';
  import HiddenControls from '../ui/HiddenControls.svelte';
  import { nebulaHash, parseNebula, type KindId } from './address';
  import Explanation from './Explanation.svelte';
  import {
    KINDS,
    PALETTE_NAMES,
    paletteStripes,
    smaller,
    type Device,
    type KindPlan,
    type PaletteId,
    type Running,
  } from './kinds';
  import { Lateness } from './late';
  import NetExplanation from './rim/Explanation.svelte';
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
  /**
   * Both sides of the picture when pictures come late: it gets softer, once or twice, and never finer again by itself.
   * Fewer pixels help more than fewer rays per pixel, and leave no combs at the edges of tubes (ADR 0127).
   */
  const PARTS = [1, 0.8, 0.65];
  const SPEEDS = [0.25, 0.5, 1, 2];

  const query = new URLSearchParams(location.search);
  const tiny = query.get('nebula') === 'tiny';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const card: Device = {
    // The switch counts when the view opens: a change of the plan would begin a new nebula.
    budget: memoryBudget(
      (navigator as { deviceMemory?: number }).deviceMemory,
      untrack(() => fullPower),
    ),
    touch: matchMedia('(pointer: coarse)').matches,
    fullPower: untrack(() => fullPower),
    tiny,
  };

  const asked = parseNebula(location.hash);
  let kind = $state.raw(KINDS[asked?.kind ?? lastKind]);
  const plans = $derived(kind.plans(card));
  /** A person picked the seed, or the address names it: then the other kind takes the same one. */
  let seedPicked = asked?.seed !== undefined;
  let seed = asked?.seed ?? untrack(() => kind).seed;
  let plan = $state.raw<KindPlan>(untrack(() => plans).own);
  let palette = $state(lastPalette);
  let speed = $state(1);
  /** The pictures come late, and only fewer agents would help. */
  let slow = $state(false);
  let paused = $state(false);
  let explain = $state(chosen ?? matchMedia('(min-width: 721px) and (pointer: fine)').matches);
  /** A sentence over the picture: what the view waits for, or why there is none. */
  let message = $state('Starting…');
  let failed = $state(false);
  /** Only the nebula shows, for a film of the screen (ADR 0123). */
  let hidden = $state(false);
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
  const late = new Lateness();
  /** The place in PARTS. */
  let soft = 0;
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
    void open();
    return () => {
      observer.disconnect();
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
  }

  function clear() {
    release?.();
    nebula?.destroy();
    release = nebula = globalThis.nebula = undefined;
  }

  function fail(text: string) {
    end();
    failed = true;
    hidden = false;
    message = `${text} The slime mold goes on when you close this view.`;
    closeButton.focus();
  }

  const reason = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/\.?$/, '.');

  async function open() {
    const mine = run;
    if (query.get('backend') === 'webgl2') {
      fail('The nebula needs WebGPU, and the address of this page asks for WebGL2.');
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
        if (mine !== run) return;
        if (error instanceof GPUOutOfMemoryError) fail('The graphics memory is too small for the nebula.');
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
        fail(`The nebula needs WebGPU. ${reason(err)} A current Chrome, Edge or Safari has it.`);
      else if (err instanceof OutOfMemoryError) fail('The graphics memory is too small for the nebula.');
      else fail(`The nebula stopped: ${reason(err)}`);
    }
  }

  /** Makes the nebula of a plan in place of the last one. A later call or the end makes this one stop. */
  async function make(wanted: KindPlan) {
    const mine = ++making;
    clear();
    plan = wanted;
    message = 'Starting…';
    slow = false;
    soft = 0;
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
      return { plan: wanted, nebula: await wanted.create(device, navigator.gpu.getPreferredCanvasFormat(), running) };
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
    late.reset();
  }
  let growing = false;

  function fit() {
    if (!nebula) return;
    const [w, h] = pictureSize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, plan.pixels, PARTS[soft]);
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    nebula.resize(w, h);
    still = 0;
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    if (!nebula || growing || inFlight >= MOST_IN_FLIGHT) return;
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
      if (current !== nebula || paused || document.hidden) return;
      const now = performance.now();
      if (!late.picture(now, now - from)) return;
      // With full power a person asked for the best picture (ADR 0124).
      if (soft < PARTS.length - 1 && !card.fullPower) [soft, refit] = [soft + 1, true];
      else slow = plans.choices[0] !== plan;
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
    const next = parseNebula(location.hash);
    if (!next || failed) return;
    const [other, before] = [KINDS[next.kind ?? kind.id], seed];
    if (next.seed) [seed, seedPicked] = [next.seed, true];
    if (other !== kind) use(other);
    else if (seed !== before) show();
  }

  function pickKind(id: KindId) {
    if (id === kind.id || failed) return;
    use(KINDS[id]);
    keepAddress();
  }

  function use(next: typeof kind) {
    kind = next;
    lastKind = next.id;
    if (!seedPicked) ({ seed } = next);
    void start(plans.own);
  }

  function pickAgents(agents: number) {
    const wanted = plans.choices.find((p) => p.agents === agents);
    if (wanted) void start(wanted);
  }

  async function start(wanted: KindPlan) {
    const mine = run;
    paused = false;
    growing = false;
    if (!ready) {
      plan = wanted; // open() makes it when the device is there
      return;
    }
    try {
      await make(wanted);
    } catch (err) {
      if (mine === run) fail(`The nebula stopped: ${reason(err)}`);
    }
  }

  function pickPalette(id: PaletteId) {
    palette = lastPalette = id;
    nebula?.setPalette?.(id);
    still = 0;
  }

  function pickSpeed(value: number) {
    speed = value;
    nebula?.setSpeed(value);
    late.reset();
    slow = false;
  }

  function save() {
    if (!nebula) return;
    // The canvas keeps its picture only until the end of this task.
    draw(0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nebula-${kind.id}-${seed}.png`;
      a.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 10_000);
    });
  }

  function hide(on: boolean) {
    hidden = on && !failed;
    // The button that was pressed goes away: the keys must still reach the view.
    dialog.focus();
  }

  let text = $state<HTMLElement>();
  /** More of the explanation follows below: its lower edge fades out. */
  let more = $state(false);
  const look = () => (more = !!text && text.scrollHeight - text.scrollTop - text.clientHeight > 8);
  $effect(() => {
    if (!text) return;
    const observer = new ResizeObserver(look);
    observer.observe(text);
    return () => {
      observer.disconnect();
    };
  });

  function toggleExplanation() {
    explain = chosen = !explain;
  }

  /** The last press came from the mouse, a pen or a finger: then the nebula has the keys (ADR 0125). */
  let pressed = false;
  function giveKeys(ev: Event) {
    const { target } = ev;
    if (pressed && target instanceof Element && target.closest('.toolbar, .kinds')) dialog.focus();
  }

  function onkeydown(ev: KeyboardEvent) {
    pressed = false;
    const target = ev.target as HTMLElement;
    if (ev.metaKey || ev.ctrlKey || ev.altKey || target.closest('select')) return;
    // A button and a link use Space themselves, and the open text scrolls with the arrows.
    if (ev.key === ' ' && target.closest('button, a')) return;
    if (ev.key.startsWith('Arrow') && target.closest('.explanation')) return;
    if (ev.key === ' ') paused = !paused;
    else if (ev.key.toLowerCase() === 'n') another();
    else if (ev.key.toLowerCase() === 'h') hide(!hidden);
    else if (!nebula?.camera.key(ev.key)) return;
    ev.preventDefault();
  }
</script>

<svelte:window {onpopstate} />

<!-- A modal dialog: the rest of the page rests and takes no focus, and Escape closes it. -->
<dialog
  bind:this={dialog}
  tabindex="-1"
  class:explain
  class:hidden
  aria-labelledby="nebula-title"
  {onkeydown}
  onpointerdown={() => (pressed = true)}
  onclick={(ev) => {
    if (!(ev.target as Element).closest('select')) giveKeys(ev);
  }}
  onchange={giveKeys}
  oncancel={(ev) => {
    ev.preventDefault();
    if (hidden) hide(false);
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
          disabled={failed}
          onclick={() => {
            pickKind(id);
          }}
        >
          {name}
        </button>
      {/each}
    </div>
    <p class="chip">{kind.art}</p>
    <p class="chip slow" role="status" class:shown={slow}>
      {slow ? 'Slow here? Fewer agents give more pictures.' : ''}
    </p>
  </div>

  {#if explain}
    <div class="explanation" id="nebula-explanation">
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
        {#if kind.id === 'growing'}
          <NetExplanation agents={plan.agents} {palette} />
        {:else}
          <Explanation agents={plan.agents} />
        {/if}
      </div>
    </div>
  {/if}

  <p class="message" class:shown={message} class:failed role={failed ? 'alert' : 'status'}>{message}</p>

  <div class="toolbar" role="toolbar" aria-label="Nebula controls">
    {#if !failed}
      <div class="group">
        <button type="button" class="play" aria-pressed={!paused} onclick={() => (paused = !paused)} title="Space">
          {paused ? 'Play' : 'Pause'}
        </button>
        <button type="button" onclick={another} title="N">New nebula</button>
      </div>
      <label class="group list">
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
      <label class="group list">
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
        <button type="button" onclick={save}>Save PNG</button>
        <button
          type="button"
          onclick={() => {
            hide(true);
          }}
          title="H"
        >
          Hide controls
        </button>
      </div>
    {/if}
    <div class="group">
      <button type="button" aria-expanded={explain} aria-controls="nebula-explanation" onclick={toggleExplanation}>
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
  .hidden :is(.top, .explanation, .toolbar) {
    display: none;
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
  .slow:not(.shown) {
    display: none;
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
    bottom: 68px;
    width: min(360px, 40vw);
    box-sizing: border-box;
    border-radius: 14px;
    overflow: hidden;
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
  @media (max-width: 1000px) {
    .explanation {
      bottom: 120px; /* above two rows of buttons */
    }
  }
  @media (max-width: 720px) {
    /* The text lies in the lower part, so the nebula stays in sight above it. */
    .explanation {
      top: 42%;
      left: 8px;
      right: 8px;
      bottom: 144px; /* above three rows of buttons */
      width: auto;
    }
    .explain .message.failed {
      top: 26%;
    }
  }
  @media (max-width: 720px) and (pointer: coarse) {
    .explanation {
      bottom: 172px; /* above three taller rows of buttons */
    }
  }
  @media (min-width: 721px) {
    .explain .message {
      left: calc(50% - min(186px, 20vw));
      max-width: 34vw;
    }
  }
</style>
