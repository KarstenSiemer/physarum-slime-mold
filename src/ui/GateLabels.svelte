<!-- The names x, y, OR and AND over the picture of the slime gate (ADR 0121). They follow the zoom and the pan. -->
<script lang="ts">
  import { inputsOf, LABELS } from '../model/gate';
  import { presetById } from '../model/presets';
  import { watchGate } from './gate.svelte';
  import { frameToCanvas, railsKey } from './rails';
  import { app, gateDrawing, getEngine } from './state.svelte';

  const shown = $derived(presetById(app.scene)?.gate === true);
  const inputs = $derived(inputsOf(gateDrawing()?.shapes ?? []));
  const value = (name: string) => (name === 'x' ? inputs[0] : name === 'y' ? inputs[1] : undefined);

  /**
   * Once per animation frame, while the scene is the gate: reads the outputs when a reading is due, and moves the
   * names when the view, the canvas or the grid changed. The engine is not reactive, so it is read in the frame.
   */
  function follow(layer: HTMLElement) {
    let key = '';
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const engine = getEngine();
      if (!engine) return;
      watchGate(engine);
      const arena = app.sceneBase?.boundary ?? 'box';
      const next = railsKey(engine, arena);
      if (next === key) return;
      key = next;
      const toCanvas = frameToCanvas(engine, arena);
      if (!toCanvas) return;
      const k = engine.canvas.clientWidth / Math.max(1, engine.canvas.width);
      LABELS.forEach(({ at }, i) => {
        const [x, y] = toCanvas(at[0], at[1]);
        const label = layer.children[i];
        if (label instanceof HTMLElement) label.style.translate = `calc(${x * k}px - 50%) calc(${y * k}px - 50%)`;
      });
    };
    // Not at once: the first turn would tie this attachment to the state that it reads and writes.
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
    };
  }
</script>

{#if shown}
  <!-- The card says the same in words, so a screen reader skips the picture's names. -->
  <div class="names ui" aria-hidden="true" {@attach follow}>
    {#each LABELS as { name } (name)}
      <span>
        {name}{#if value(name)}&nbsp;=&nbsp;{value(name)}{/if}
      </span>
    {/each}
  </div>
{/if}

<style>
  .names {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  /* On glass like the stats: readable over bright trails and over the white paper style. */
  span {
    position: absolute;
    top: 0;
    left: 0;
    /* Out of the picture until the first frame places it. */
    translate: -200% 0;
    padding: 0 6px;
    border-radius: 6px;
    background: var(--glass);
    color: var(--fg);
    font-size: 12px;
    font-weight: 600;
    line-height: 18px;
    white-space: nowrap;
  }
</style>
