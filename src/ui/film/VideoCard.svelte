<!--
  The card Video (ADR 0123), in place of the settings: a film as a file, picture by picture, and a clean page for the screen
  recorder of the computer. What lies in the frame beside the card is the film.
-->
<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { latticeText, presetById } from '../../model/presets';
  import { COPIED, copyText } from '../copy';
  import { roundMinutes, show, showAddress, startShow } from '../show/state.svelte';
  import { app, hideControls, leaveFullScreen, toolsFor, undoLowering } from '../state.svelte';
  import './card.css';
  import FilmFields from './FilmFields.svelte';
  import FilmProgress from './FilmProgress.svelte';
  import FilmSaved from './FilmSaved.svelte';
  import {
    cannotExport,
    exportFilm,
    film,
    noExport,
    otherShape,
    planned,
    shapeGrid,
    sharpGrid,
    sharpness,
    sizes,
    speeds,
  } from './state.svelte';
  import { tip } from '../tip';

  /** `nebula`: the view Nebula is open or loads. */
  let { nebula, onclose }: { nebula: boolean; onclose: () => void } = $props();

  const why = $derived(noExport());
  const plan = $derived(planned());
  /** The engine is not reactive: its grid and its view are read again with each count of the stats (App.svelte). */
  const now = $derived.by(() => {
    const _count = app.stats;
    return { grid: sharpness(), sharp: sharpGrid(), shape: otherShape() };
  });
  const scene = $derived(presetById(app.scene));
  /** Only these scenes have names over the picture. */
  const named = $derived(scene?.gate === true || scene?.circuit !== undefined);

  let fullScreen = $state(true);
  /** Seconds until the controls hide: time to start the recorder. */
  let left = $state(0);
  let section = $state<HTMLElement>();
  let [exportButton, said] = $state<(HTMLElement | undefined)[]>([]);

  $effect(() => {
    if (left === 0) return;
    // Something else came in between, such as the key H.
    if (app.hideUi || app.learn || nebula) {
      left = 0;
      return;
    }
    const timer = setTimeout(() => {
      left--;
      if (left === 0) hideControls();
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  });

  /** The controls stay, and so the page leaves the full screen that it went to. */
  function cancel() {
    if (left === 0) return;
    left = 0;
    leaveFullScreen();
  }
  onDestroy(cancel);

  function hide() {
    if (left > 0) {
      cancel();
      return;
    }
    left = 3;
    // At once: the browser goes to full screen only for a click.
    if (fullScreen && document.fullscreenEnabled && !document.fullscreenElement)
      document.documentElement.requestFullscreen().then(
        () => {
          app.fullScreen = true;
          if (left === 0 && !app.hideUi) leaveFullScreen();
        },
        () => undefined, // the page stays in its window
      );
  }

  /** The buttons go while the film is made: the focus goes with the card, and at the end to what comes next. */
  async function start() {
    cancel();
    const made = exportFilm();
    await tick();
    section?.focus();
    await made;
    await tick();
    (said ?? exportButton)?.focus();
  }

  const GUIDE = 'https://github.com/KarstenSiemer/physarum-slime-mold/blob/main/docs/live-stream.md';
  let obs = $state('');
  async function copyAddress() {
    const said = await copyText(showAddress());
    obs = said === COPIED ? 'Copied. The guide says where it goes.' : said;
  }
</script>

<svelte:document
  onfullscreenchange={() => {
    if (!document.fullscreenElement) left = 0;
  }}
/>

{#snippet record()}
  <div class="record">
    <h3>Record the screen</h3>
    <p class="help">
      For films in which you play: paint food, flip a switch. Everything but the picture goes away. Then start the
      screen recorder of your computer or phone. The run has the speed of the scene.
    </p>
    <label class="field">
      <span>Tool in your hand</span>
      <select bind:value={app.tool}>
        {#each toolsFor(app.settings) as t (t.id)}<option value={t.id}>{t.label} ({t.key})</option>{/each}
      </select>
    </label>
    <p class="help keys">The keys 1 to 9 choose a tool too, also while the controls are hidden.</p>
    <label class="check"><input type="checkbox" bind:checked={fullScreen} /> Full screen</label>
    <button type="button" class="wide" onclick={hide}>
      {left > 0 ? `Hides in ${left} … press again to cancel` : 'Hide all controls'}
    </button>
  </div>
{/snippet}

{#snippet endless()}
  <div class="record">
    <h3>Show without end</h3>
    <p class="help">
      The app plays its best scenes one after another, each time with a new start. Good for a live stream or a screen on
      the wall. One round takes about {roundMinutes} minutes.
    </p>
    <label class="check">
      <input type="checkbox" bind:checked={show.names} /> Names of the scenes and in a circuit
    </label>
    <label class="check"><input type="checkbox" bind:checked={show.camera} /> Slow camera</label>
    <button type="button" class="wide" onclick={startShow} disabled={nebula} {@attach tip('P')}>
      Start the show
    </button>
    <p class="help stream">
      For YouTube, the free program OBS Studio opens the show by its address and sends the picture.
      <a href={GUIDE} target="_blank" rel="noopener noreferrer">How to stream with OBS</a>
    </p>
    <button type="button" class="action" onclick={() => void copyAddress()}>Copy address for OBS</button>
    <p class="help" role="status">{obs}</p>
    <p class="help keys">Escape ends the show. N goes on to the next scene.</p>
  </div>
{/snippet}

{#snippet namesBox()}
  {#if named}
    <label class="check"><input type="checkbox" bind:checked={app.names} /> Show names in the picture</label>
  {/if}
{/snippet}

{#if app.filming}
  <section class="film-card" aria-label="Video" tabindex="-1" bind:this={section}>
    <header><h2>Exporting</h2></header>
    <FilmProgress>
      <p class="help">Keep this tab in front: while another tab or window covers it, the export waits.</p>
    </FilmProgress>
  </section>
{:else}
  <section class="film-card" aria-label="Video">
    <header>
      <h2>Video</h2>
      <button type="button" class="ghost" onclick={onclose} {@attach tip('V')}>Close</button>
    </header>
    {#if cannotExport()}
      <p class="why">{why}</p>
      {@render namesBox()}
      {@render record()}
    {:else}
      {@render exporting()}
      {@render record()}
    {/if}
    {@render endless()}
  </section>
{/if}

{#snippet exporting()}
  <h3>Export a file</h3>
  <p class="help">Draws the film picture by picture. On a slow computer it takes longer, and the film stays even.</p>
  <FilmFields bind:size={film.size} bind:seconds={film.seconds} bind:fade={film.fade} {sizes}>
    <label class="field">
      <span>Speed</span>
      <select bind:value={film.steps}>
        {#each speeds() as { steps, text } (steps)}<option value={steps}>{text}</option>{/each}
      </select>
    </label>
    <p class="help">
      For a time lapse take a higher speed. The film stays even, but the export takes longer. The frame shows this speed
      if your computer keeps up.
    </p>
    <fieldset>
      <legend>Start</legend>
      <label>
        <input type="radio" name="film-start" value="beginning" bind:group={film.start} /> From the beginning
      </label>
      <label><input type="radio" name="film-start" value="now" bind:group={film.start} /> From now</label>
    </fieldset>
  </FilmFields>
  {@render namesBox()}
  {#if named}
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
  {/if}
  {#if now.sharp}
    {const { text, lattice } = $derived(now.sharp)}
    <button
      type="button"
      class="action"
      onclick={() => {
        shapeGrid(lattice);
      }}
    >
      {text}
    </button>
  {/if}
  {#if now.shape?.button}
    <button
      type="button"
      class="action"
      onclick={() => {
        shapeGrid();
      }}
    >
      {now.shape.button}
    </button>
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
  <p class="help">Leave more room on the disk than the file needs. A full disk loses the film.</p>
  <button
    type="button"
    class="wide primary"
    bind:this={exportButton}
    onclick={() => void start()}
    disabled={why !== undefined || !film.can || nebula}
  >
    Export video
  </button>
  {#if film.said}<FilmSaved said={film.said} bind:first={said} />{/if}
{/snippet}

<style>
  .record {
    margin-top: 16px;
    padding-top: 2px;
    border-top: 1px solid var(--line);
  }
  .record .stream {
    margin-top: 12px;
  }
</style>
