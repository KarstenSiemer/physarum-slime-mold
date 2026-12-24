<!--
  The card Video (ADR 0123), in place of the settings: a film as a file, picture by picture, and a clean page for the screen
  recorder of the computer. What lies in the frame beside the card is the film.
-->
<script lang="ts">
  import { latticeText, presetById } from '../../model/presets';
  import { app, hideControls, undoLowering } from '../state.svelte';
  import { bytesText, FPS, SIZES, sizeText, timeText } from './film';
  import {
    closeVideo,
    exportFilm,
    film,
    LENGTH,
    noExport,
    otherShape,
    planned,
    shapeGrid,
    sharpness,
    sizes,
    STEPS,
    stopFilm,
    youTubeText,
  } from './state.svelte';

  const run = $derived(film.run);
  const percent = $derived(run ? Math.floor((100 * run.pictures) / run.of) : 0);
  const why = $derived(noExport());
  const plan = $derived(planned());
  /** The engine is not reactive: its grid and its view are read again with each count of the stats (App.svelte). */
  const now = $derived.by(() => {
    const _count = app.stats;
    return { grid: sharpness(), shape: otherShape() };
  });
  const scene = $derived(presetById(app.scene));
  /** Only these scenes have names over the picture. */
  const named = $derived(scene?.gate === true || scene?.circuit !== undefined);

  let fullScreen = $state(true);
  /** Seconds until the controls hide: time to start the recorder. */
  let left = $state(0);
  let copied = $state('');

  $effect(() => {
    if (left === 0) return;
    const timer = setTimeout(() => {
      left--;
      if (left === 0) hideControls();
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  });

  function hide() {
    if (left > 0) {
      left = 0;
      return;
    }
    left = 3;
    // At once: the browser goes to full screen only for a click.
    if (fullScreen && document.fullscreenEnabled && !document.fullscreenElement)
      document.documentElement.requestFullscreen().then(
        () => (app.fullScreen = true),
        () => undefined, // the page stays in its window
      );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(youTubeText());
      copied = 'Copied';
    } catch {
      copied = 'The browser did not allow it';
    }
  }

  const commit = (ev: Event & { currentTarget: HTMLInputElement }, { min, max }: { min: number; max: number }) => {
    const v = ev.currentTarget.valueAsNumber;
    const whole = Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : min;
    ev.currentTarget.value = String(whole);
    return whole;
  };
</script>

{#snippet range(id: 'seconds' | 'steps', label: string, limits: { min: number; max: number }, unit = '')}
  <div class="field">
    <div class="head">
      <label for="film-{id}">{label}</label>
      <input
        type="number"
        aria-label="{label} value"
        min={limits.min}
        max={limits.max}
        value={film[id]}
        onchange={(ev) => (film[id] = commit(ev, limits))}
      />
      {#if unit}<span class="unit">{unit}</span>{/if}
    </div>
    <input id="film-{id}" type="range" min={limits.min} max={limits.max} bind:value={film[id]} />
  </div>
{/snippet}

{#if run}
  <section class="video" aria-label="Video">
    <header><h2>Exporting</h2></header>
    <div class="head">
      <span class="grow">Picture {run.pictures.toLocaleString('en-US')} of {run.of.toLocaleString('en-US')}</span>
      <span class="unit">{percent} %</span>
    </div>
    <progress max={run.of} value={run.pictures} aria-label="Progress of the film"></progress>
    <dl>
      <dt>Film so far</dt>
      <dd>{(run.pictures / FPS).toFixed(1)} of {Number((run.of / FPS).toFixed(1))} seconds</dd>
      <dt>Time left</dt>
      <dd>{run.left === undefined ? '…' : timeText(run.left)}</dd>
      <dt>File</dt>
      <dd>{bytesText(run.bytes)}</dd>
    </dl>
    <p class="help">Keep this tab in front: while another tab or window covers it, the export waits.</p>
    <button type="button" class="wide" onclick={stopFilm} disabled={run.stopping}>
      {run.stopping ? 'Stopping…' : 'Stop and keep the film so far'}
    </button>
  </section>
{:else}
  <section class="video" aria-label="Video">
    <header>
      <h2>Video</h2>
      <button type="button" class="ghost" onclick={closeVideo} title="V">Close</button>
    </header>

    <h3>Export a file</h3>
    <p class="help">Draws the film picture by picture. On a slow computer it takes longer, and the film stays even.</p>
    <label class="field">
      <span>Size</span>
      <select bind:value={film.size}>
        {#each sizes as id (id)}<option value={id}>{sizeText(SIZES[id])}</option>{/each}
      </select>
    </label>
    {@render range('seconds', 'Length', LENGTH, 'seconds')}
    {@render range('steps', 'Steps per picture', STEPS)}
    <p class="help">More steps make the slime faster. 1 to 3 look calm.</p>
    <fieldset>
      <legend>Start</legend>
      <label>
        <input type="radio" name="film-start" value="beginning" bind:group={film.start} /> From the beginning
      </label>
      <label><input type="radio" name="film-start" value="now" bind:group={film.start} /> From now</label>
    </fieldset>
    {#if named}
      <label class="check"><input type="checkbox" bind:checked={app.names} /> Show names in the picture</label>
      <p class="help">An export cannot press the switches. For that, use Record the screen.</p>
    {/if}
    <dl>
      <dt>Film</dt>
      <dd>{plan.film}</dd>
      <dt>File</dt>
      <dd>{plan.file}</dd>
      <dt>Grid</dt>
      <dd>{now.grid}</dd>
    </dl>
    {#if now.shape}
      <p class="help">{now.shape.text}</p>
      {#if now.shape.button}
        <button type="button" class="action" onclick={shapeGrid}>{now.shape.button}</button>
      {/if}
    {/if}
    {#if app.lowered?.to === app.settings.resolution && !app.settings.lattice}
      <p class="help">The app lowered the grid to {app.lowered.to.toLocaleString('en-US')} cells.</p>
      <button type="button" class="action" onclick={undoLowering}>
        Go back to {typeof app.lowered.from === 'number'
          ? app.lowered.from.toLocaleString('en-US')
          : latticeText(app.lowered.from)}
      </button>
    {/if}
    {#if why}<p class="why">{why}</p>{/if}
    <button
      type="button"
      class="wide primary"
      onclick={() => void exportFilm()}
      disabled={why !== undefined || !film.can}
    >
      Export video
    </button>
    {#if film.said}
      <p class="said" class:saved={film.said.saved} role="status">{film.said.text}</p>
      {#if film.said.saved}
        <button type="button" class="action" onclick={copy}>Copy text for YouTube</button>
        <span class="help" role="status">{copied}</span>
      {/if}
    {/if}

    <div class="record">
      <h3>Record the screen</h3>
      <p class="help">
        For films in which you play: paint food, flip a switch. Everything but the picture goes away. Then start the
        screen recorder of your computer.
      </p>
      <label class="check"><input type="checkbox" bind:checked={fullScreen} /> Full screen</label>
      <button type="button" class="wide" onclick={hide}>
        {left > 0 ? `Hides in ${left} … press again to cancel` : 'Hide all controls'}
      </button>
    </div>
  </section>
{/if}

<style>
  .video {
    flex: 1;
    overflow-y: auto;
    padding: 4px 14px 14px;
  }
  header {
    display: flex;
    align-items: center;
    min-height: 40px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: 15px;
    font-weight: 650;
  }
  h3 {
    margin: 12px 0 4px;
    font-size: 13px;
    font-weight: 650;
  }
  .help {
    margin: 0 0 8px;
    color: var(--muted);
    font-size: 12px;
  }
  .field {
    display: grid;
    gap: 4px;
    margin: 6px 0 8px;
  }
  .head {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 4px;
    font-variant-numeric: tabular-nums;
  }
  .head label,
  .grow {
    flex: 1;
  }
  .head input {
    width: 56px;
    text-align: right;
  }
  .unit {
    color: var(--muted);
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin: 8px 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0 0 4px;
  }
  fieldset label,
  .check {
    display: flex;
    gap: 6px;
    align-items: center;
    min-height: 24px;
  }
  input[type='radio'] {
    accent-color: var(--accent);
  }
  .check {
    margin: 4px 0 8px;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    margin: 8px 0;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.03);
    font-variant-numeric: tabular-nums;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
  }
  .wide {
    width: 100%;
    min-height: 36px;
  }
  .primary {
    border-color: transparent;
    background: var(--accent);
    color: #17130a;
    font-weight: 650;
  }
  .primary:hover {
    background: #ffd36b;
  }
  button:disabled {
    background: var(--control);
    color: var(--muted);
    cursor: default;
  }
  .action {
    margin-bottom: 8px;
    color: var(--accent);
  }
  .why {
    margin: 8px 0;
    color: #ff9d8a;
  }
  .said {
    margin: 10px 0 8px;
    color: #ff9d8a;
  }
  .said.saved {
    color: var(--fg);
    font-weight: 600;
  }
  .record {
    margin-top: 16px;
    padding-top: 2px;
    border-top: 1px solid var(--line);
  }
  progress {
    display: block;
    width: 100%;
    height: 8px;
    margin: 8px 0 10px;
    border: 0;
    border-radius: 9px;
    background: rgba(255, 255, 255, 0.12);
    overflow: hidden;
    appearance: none;
  }
  progress::-webkit-progress-bar {
    background: transparent;
  }
  progress::-webkit-progress-value {
    border-radius: 9px;
    background: var(--accent);
  }
  progress::-moz-progress-bar {
    border-radius: 9px;
    background: var(--accent);
  }
</style>
