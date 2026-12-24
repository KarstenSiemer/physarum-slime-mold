<script module lang="ts">
  /** Whether the explanation is open; it starts so on a large screen. A choice holds until the page loads again. */
  let chosen: boolean | undefined;
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { GpuUnavailableError, initGpu, OutOfMemoryError } from '../engine/gpu';
  import { memoryBudget } from '../engine/sizing';
  import Explanation from './Explanation.svelte';
  import { Nebula } from './nebula';
  import { choicesFor, pictureSize, planFor, PLANS, TINY, type Plan } from './sizes';

  let { onclose }: { onclose: () => void } = $props();

  /** Pictures that are not finished yet, at most: a slow graphics card then shows fewer pictures and stays quick. */
  const MOST_IN_FLIGHT = 2;
  /** Pictures after the last change while paused: the light settles, then the graphics card rests. */
  const SETTLE_PICTURES = 90;
  /** Steps of a finished web before its first picture, with reduced motion. */
  const FINISH_STEPS = 360;

  const query = new URLSearchParams(location.search);
  const tiny = query.get('nebula') === 'tiny';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const budget = memoryBudget((navigator as { deviceMemory?: number }).deviceMemory);

  let plan = $state.raw<Plan>(tiny ? TINY : planFor(budget, matchMedia('(pointer: coarse)').matches));
  let paused = $state(false);
  let explain = $state(chosen ?? matchMedia('(min-width: 721px)').matches);
  /** A sentence over the picture: what the view waits for, or why there is none. */
  let message = $state('Starting…');
  let failed = $state(false);
  const choices = $derived(choicesFor(plan, budget));

  let dialog: HTMLDialogElement;
  let canvas: HTMLCanvasElement;
  let closeButton: HTMLButtonElement;

  let seed = 21;
  let device: GPUDevice | undefined;
  let context: GPUCanvasContext | undefined;
  let nebula: Nebula | undefined;
  let raf = 0;
  let last: number | undefined;
  let inFlight = 0;
  let still = 0;
  /** Counts the starts and the end: work of an older one stops. */
  let run = 0;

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
      dialog.close();
    };
  });

  /** Frees everything on the graphics card. The slime mold has a device of its own and does not notice. */
  function end() {
    run++;
    cancelAnimationFrame(raf);
    nebula?.destroy();
    context?.unconfigure();
    device?.destroy();
    nebula = device = context = undefined;
    globalThis.nebula = undefined;
  }

  function fail(text: string) {
    end();
    failed = true;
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
        if (mine === run) fail(`The nebula lost the graphics device (${info.message || info.reason}).`);
      });
      device.addEventListener('uncapturederror', ({ error }) => {
        if (mine !== run) return;
        if (error instanceof GPUOutOfMemoryError) fail('The graphics memory is too small for the nebula.');
        else fail(`The nebula stopped: ${reason(error.message)}`);
      });
      context = canvas.getContext('webgpu') ?? undefined;
      if (!context) throw new Error('The canvas gives no WebGPU');
      context.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
      await make(plan);
      raf = requestAnimationFrame(loop);
    } catch (err) {
      if (mine !== run) return;
      if (err instanceof GpuUnavailableError)
        fail(`The nebula needs WebGPU. ${reason(err)} A current Chrome, Edge or Safari has it.`);
      else if (err instanceof OutOfMemoryError) fail('The graphics memory is too small for the nebula.');
      else fail(`The nebula stopped: ${reason(err)}`);
    }
  }

  /** Makes the nebula of a plan in place of the last one. A plan that does not fit gives way to the next smaller one. */
  async function make(wanted: Plan) {
    const mine = run;
    if (!device) return;
    nebula?.destroy();
    nebula = globalThis.nebula = undefined;
    message = 'Starting…';
    try {
      const made = await Nebula.create(device, navigator.gpu.getPreferredCanvasFormat(), seed, wanted.settings);
      if (mine !== run) {
        made.destroy();
        return;
      }
      if (calm) made.camera.turn = 0;
      made.camera.attach(canvas);
      plan = wanted;
      nebula = globalThis.nebula = made;
      fit();
      await begin();
    } catch (err) {
      const smaller = PLANS[PLANS.indexOf(wanted) + 1];
      if (mine !== run || !(err instanceof OutOfMemoryError) || !smaller) throw err;
      await make(smaller);
    }
  }

  /** With reduced motion the finished web comes first; the pictures wait for it. */
  async function begin() {
    const current = nebula;
    if (!current) return;
    if (calm) {
      const { web } = current;
      message = 'The web grows. This takes a few seconds.';
      growing = true;
      await current.finish(tiny ? 30 : FINISH_STEPS, () => nebula !== current || current.web !== web);
      if (nebula !== current || current.web !== web) return;
      growing = false;
    }
    message = '';
    last = undefined;
    still = 0;
  }
  let growing = false;

  function fit() {
    if (!nebula) return;
    const [w, h] = pictureSize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, plan.pixels);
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
    const done = () => (inFlight = Math.max(0, inFlight - 1));
    device.queue.onSubmittedWorkDone().then(done, done);
  }

  function another() {
    if (!nebula) return;
    // Any other seed; the number names the picture that Save PNG writes.
    seed = 1 + Math.floor(Math.random() * 999_999);
    nebula.seed(seed);
    paused = false;
    void begin();
  }

  async function pick(agents: number) {
    const mine = run;
    const wanted = choices.find((p) => p.settings.agents === agents);
    if (!wanted) return;
    try {
      await make(wanted);
    } catch (err) {
      if (mine === run) fail(`The nebula stopped: ${reason(err)}`);
    }
  }

  function save() {
    if (!nebula) return;
    // The canvas keeps its picture only until the end of this task.
    draw(0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nebula-${seed}.png`;
      a.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 10_000);
    });
  }

  function toggleExplanation() {
    explain = chosen = !explain;
  }

  function onkeydown(ev: KeyboardEvent) {
    const target = ev.target as HTMLElement;
    if (ev.metaKey || ev.ctrlKey || ev.altKey || target.closest('select')) return;
    // A button and a link use Space themselves, and the open text scrolls with the arrows.
    if (ev.key === ' ' && target.closest('button, a')) return;
    if (ev.key.startsWith('Arrow') && target.closest('.explanation')) return;
    if (ev.key === ' ') paused = !paused;
    else if (ev.key.toLowerCase() === 'n') another();
    else if (!nebula?.camera.key(ev.key)) return;
    ev.preventDefault();
  }
</script>

<!-- A modal dialog: the rest of the page rests and takes no focus, and Escape closes it. -->
<dialog
  bind:this={dialog}
  tabindex="-1"
  class:explain
  aria-labelledby="nebula-title"
  {onkeydown}
  oncancel={(ev) => {
    ev.preventDefault();
    onclose();
  }}
  {onclose}
>
  <canvas
    bind:this={canvas}
    tabindex="0"
    aria-label="Nebula. Glowing threads and clouds in space. Drag or use the arrow keys to turn it, plus and minus to zoom, Space to pause, N for another one."
    hidden={failed}
  ></canvas>

  <div class="top">
    <header>
      <h2 id="nebula-title">Nebula</h2>
      <button bind:this={closeButton} type="button" onclick={onclose} title="Escape">Close</button>
    </header>
    <p class="chip">Art, no simulation of a real nebula</p>
  </div>

  {#if explain}
    <!-- The text scrolls, so the keyboard must reach it. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="explanation" id="nebula-explanation" role="region" aria-label="What is this?" tabindex="0">
      <Explanation agents={plan.settings.agents} />
    </div>
  {/if}

  <p class="message" class:failed role={failed ? 'alert' : 'status'}>{message}</p>

  <div class="toolbar" role="toolbar" aria-label="Nebula controls">
    {#if !failed}
      <div class="group">
        <button type="button" aria-pressed={!paused} onclick={() => (paused = !paused)} title="Space">
          {paused ? 'Play' : 'Pause'}
        </button>
        <button type="button" onclick={another} title="N">New nebula</button>
      </div>
      <label class="group agents">
        <span>Agents</span>
        <select value={plan.settings.agents} onchange={(ev) => void pick(Number(ev.currentTarget.value))}>
          {#each choices as { settings } (settings.agents)}
            <option value={settings.agents}>{settings.agents.toLocaleString('en')}</option>
          {/each}
        </select>
      </label>
      <div class="group"><button type="button" onclick={save}>Save PNG</button></div>
    {/if}
    <div class="group">
      <button type="button" aria-expanded={explain} aria-controls="nebula-explanation" onclick={toggleExplanation}>
        What is this?
      </button>
    </div>
  </div>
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
  .explanation {
    position: absolute;
    top: 12px;
    right: 12px;
    bottom: 68px;
    width: min(360px, 40vw);
    box-sizing: border-box;
    padding: 16px 18px;
    border-radius: 14px;
    line-height: 1.55;
    overflow-y: auto;
  }
  .message {
    position: absolute;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    width: max-content;
    max-width: min(420px, calc(100vw - 48px));
    margin: 0;
    color: var(--muted);
    text-align: center;
    pointer-events: none;
  }
  .message.failed {
    box-sizing: border-box;
    padding: 16px 20px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--glass);
    color: var(--fg);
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
  .group button[aria-expanded='true'] {
    background: rgba(255, 255, 255, 0.12);
  }
  .agents {
    gap: 8px;
    padding-left: 12px;
    color: var(--muted);
  }
  .agents select {
    color: var(--fg);
  }
  @media (max-width: 720px) {
    /* The text lies in the lower part, so the nebula stays in sight above it. */
    .explanation {
      top: 42%;
      left: 8px;
      right: 8px;
      bottom: 104px;
      width: auto;
    }
    .explain .message.failed {
      top: 26%;
    }
  }
  @media (min-width: 721px) {
    .explain .message {
      left: calc(50% - min(186px, 20vw));
      max-width: 34vw;
    }
  }
</style>
