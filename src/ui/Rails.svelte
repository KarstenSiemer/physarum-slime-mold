<script lang="ts">
  import { tick } from 'svelte';
  import { presetById } from '../model/presets';
  import { layers, type Layer } from './film/layers';
  import { creditOf, drawRails, frameToCanvas, loadRails, railsKey, type Rails } from './rails';
  import { app, getEngine } from './state.svelte';

  /**
   * The real rail network of the scene over the simulation, see-through (app.rails, app.railsOpacity). A view option:
   * it stays when the UI is hidden, since it is part of the picture, and it goes into no link.
   */
  const preset = $derived(presetById(app.scene));
  const id = $derived(app.rails ? preset?.rails : undefined);
  /** The scene's shapes are painted in the preset's own arena (Engine.load()): the rails follow them there. */
  const arena = $derived(preset?.settings().boundary ?? 'dish');
  const rails = $derived(id === undefined ? undefined : loadRails(id));
  /** The coast of most maps comes from OpenStreetMap, as all rails do: its licence asks for the credit with the picture. */
  const credit = $derived(creditOf(preset, app.rails));

  /**
   * Keeps the overlay over the simulation: once per animation frame it compares what the picture depends on (the
   * view, the size of the canvas, the grid on screen) and draws again only when that changed. The engine is not
   * reactive, so it is read in the frame.
   */
  function follow(data: Rails) {
    return (overlay: HTMLCanvasElement) => {
      const ctx = overlay.getContext('2d');
      let key = '';
      let raf = 0;
      const draw = () => {
        const engine = getEngine();
        if (!ctx || !engine) return;
        const next = `${railsKey(engine, arena)}|${overlay.clientWidth}`;
        if (next === key) return;
        key = next;
        const { width, height } = engine.canvas;
        if (overlay.width !== width || overlay.height !== height) [overlay.width, overlay.height] = [width, height];
        const toCanvas = frameToCanvas(engine, arena);
        if (toCanvas) drawRails(ctx, data, toCanvas, width / Math.max(1, overlay.clientWidth));
        else ctx.clearRect(0, 0, width, height);
      };
      const loop = () => {
        raf = requestAnimationFrame(loop);
        draw();
      };
      loop();
      redraw = draw;
      return () => {
        cancelAnimationFrame(raf);
        redraw = undefined;
      };
    };
  }

  /** Draws the rails again if the picture changed. */
  let redraw: (() => void) | undefined;

  /** The rails and their credit belong to a saved picture and to a film (ADR 0104, ADR 0123). */
  function joined(root: HTMLElement) {
    const own: Layer = {
      root,
      advance: async () => {
        await rails?.catch(() => undefined);
        await tick();
        redraw?.();
      },
    };
    layers.add(own);
    return () => {
      layers.delete(own);
    };
  }
</script>

{#if credit}
  <div class="real" {@attach joined}>
    {#if rails}
      {#await rails then data}
        <canvas class="rails" aria-hidden="true" style:opacity={app.railsOpacity} {@attach follow(data)}></canvas>
      {:catch}
        <p class="failed ui">The rail network did not load.</p>
      {/await}
    {/if}
    <p class="credit">{credit}</p>
  </div>
{/if}

<style>
  .real,
  .rails {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  /* On glass like the stats: readable over bright trails and over the white paper style. Above the toolbar, right. */
  .credit,
  .failed {
    position: absolute;
    right: 10px;
    bottom: calc(4px + var(--toolbar-height));
    margin: 0;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--glass);
    color: var(--fg);
    font-size: 11px;
    line-height: 1.4;
    pointer-events: none;
  }
  .failed {
    translate: 0 calc(-100% - 6px);
  }
  /* Beside the open panel on a wide screen: the panel reaches down to 68 px above the bottom. */
  @media (min-width: 721px) {
    :global(.with-panel) :is(.credit, .failed) {
      right: 364px;
    }
  }
  /* With the controls hidden the toolbar is gone, and in the frame of a film there is none: the corner. */
  :global(.hide) .credit,
  :global(.film) :is(.credit, .failed) {
    bottom: 10px;
    right: 10px;
  }
  /* 1.1 % of the long side of a film or of the show (filmPage()), or 21 pixels in Full HD: people also watch it on a
     phone. */
  :global(.laid) .credit {
    font-size: 14px;
  }
</style>
