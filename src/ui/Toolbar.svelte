<script lang="ts">
  import { letter } from '../model/scene';
  import { POLES } from '../engine/types';
  import { layersNow, withLayers } from './film/layers';
  import { app, getEngine, hideControls, lightName, showNotice, toolsFor } from './state.svelte';
  import { tip } from './tip';

  /** The poles of the Electrode tool as the toolbar shows them, in the colours of the picture (render.wgsl). */
  const POLE = {
    cathode: { label: 'Cathode −', color: '#3d99ff', help: 'The pole that attracts: the current sink' },
    anode: { label: 'Anode +', color: '#ff4a36', help: 'The pole that repels: the current source' },
  } as const;

  function step() {
    app.paused = true;
    getEngine()?.frame(performance.now(), 1);
  }

  async function savePng() {
    try {
      const engine = getEngine();
      if (!engine) return;
      // The lamps, the rails and their credit lie over the picture on the page: those of the click belong to it (ADR 0123).
      const over = layersNow(engine.canvas.width, engine.canvas.height);
      const picture = await engine.snapshot();
      const blob = over ? await withLayers(picture, over) : picture;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `physarum-${Date.now()}.png`;
      a.click();
      // Revoking at once can cancel the download in some browsers.
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 10_000);
    } catch (err) {
      showNotice(`Could not save the image: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
</script>

<div class="toolbar" role="toolbar" aria-label="Simulation controls">
  <div class="group">
    <button type="button" aria-pressed={!app.paused} onclick={() => (app.paused = !app.paused)} {@attach tip('Space')}>
      {app.paused ? 'Play' : 'Pause'}
    </button>
    <button type="button" onclick={step} {@attach tip('Period key')}>Step</button>
    <button type="button" onclick={() => getEngine()?.reset()} {@attach tip('R')}>Reset</button>
  </div>

  <!-- While the card Video is open, a drag moves the picture in its frame, and the tools rest (ADR 0123). -->
  {#if !app.video}
    <div class="group" role="radiogroup" aria-label="Tool">
      {#each toolsFor(app.settings) as t (t.id)}
        <button
          type="button"
          role="radio"
          aria-checked={app.tool === t.id}
          {@attach tip(`${t.help} (${t.key})`)}
          onclick={() => (app.tool = t.id)}
        >
          {t.label}
        </button>
      {/each}
    </div>

    {#if app.tool !== 'pan'}
      <label class="group brush">
        <span>Brush</span>
        <input type="range" min="4" max="120" bind:value={app.brush} aria-label="Brush size" />
      </label>
    {/if}

    {#if app.tool === 'inoculate' && app.settings.strains.length > 1}
      <div class="group" role="radiogroup" aria-label="Strain to place">
        {#each app.settings.strains as s, i (i)}
          <button
            type="button"
            role="radio"
            class="swatch"
            aria-checked={app.strain === i}
            aria-label="Strain {letter(i)}"
            style:--c={s.color}
            onclick={() => (app.strain = i)}
          >
            {letter(i)}
          </button>
        {/each}
      </div>
    {/if}

    {#if app.tool === 'electrode'}
      <div class="group" role="radiogroup" aria-label="Pole to place">
        {#each POLES as pole (pole)}
          <button
            type="button"
            role="radio"
            class="swatch"
            aria-checked={app.pole === pole}
            {@attach tip(POLE[pole].help)}
            style:--c={POLE[pole].color}
            onclick={() => (app.pole = pole)}
          >
            {POLE[pole].label}
          </button>
        {/each}
      </div>
    {/if}
  {/if}

  <div class="group">
    <button type="button" onclick={() => getEngine()?.fitView()} {@attach tip('F')}>Fit</button>
    <button
      type="button"
      aria-pressed={app.settings.showScent}
      {@attach tip(`Show the scent of food and ${lightName(app.settings.model)} (S)`)}
      onclick={() => (app.settings.showScent = !app.settings.showScent)}
    >
      Scent
    </button>
    <button type="button" onclick={savePng}>Save PNG</button>
    <button type="button" onclick={hideControls} {@attach tip('H')}>Hide controls</button>
  </div>
</div>

<style>
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    padding: 8px;
  }
  .group {
    display: flex;
    gap: 2px;
    align-items: center;
    padding: 3px;
    border-radius: 10px;
    background: var(--glass);
    border: 1px solid var(--line);
  }
  .group button {
    border: 0;
    background: transparent;
  }
  .group button[aria-checked='true'],
  .group button[aria-pressed='true'] {
    background: rgba(255, 255, 255, 0.12);
    color: var(--fg);
  }
  .brush {
    padding: 3px 10px;
    gap: 8px;
    color: var(--muted);
  }
  .brush input {
    width: 110px;
  }
  /* Phones: one row that scrolls sideways instead of three wrapped rows. */
  @media (max-width: 720px) {
    .toolbar {
      flex-wrap: nowrap;
      justify-content: flex-start;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .group {
      flex: none;
      padding-block: 0;
    }
    /* As high as a finger needs. */
    .group button {
      min-height: 44px;
      border-block: 5px solid transparent;
      border-radius: 13px;
    }
    .group button[aria-checked='true'],
    .group button[aria-pressed='true'] {
      background-clip: padding-box;
    }
    .brush {
      min-height: 44px;
    }
  }
  .swatch {
    min-width: 30px;
    border-bottom: 3px solid var(--c) !important;
  }
</style>
