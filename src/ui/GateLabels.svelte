<!--
  The names x, y, OR and AND with their values, the state of the run, and a lamp on each of the foods OR and AND, over the
  picture of the slime gate (ADR 0121, ADR 0122). They follow the zoom and the pan.
-->
<script lang="ts">
  import { flushSync } from 'svelte';
  import type { Engine } from '../engine/engine';
  import { GATE, inputsOf, LABELS, LAMPS, outputsOf, READY } from '../model/gate';
  import { presetById } from '../model/presets';
  import { bothStrains, gate, turned, watchGate } from './gate.svelte';
  import { layers, type Layer } from './film/layers';
  import Lamp from './Lamp.svelte';
  import { frameToCanvas, railsKey } from './rails';
  import { app, gateDrawing, getEngine } from './state.svelte';

  const shown = $derived(presetById(app.scene)?.gate === true);
  const inputs = $derived(inputsOf(gateDrawing()?.shapes ?? []));
  const outputs = $derived(gate.onFood && outputsOf(gate.onFood));
  const steps = (n: number) => n.toLocaleString('en-US');
  /** The text of a label. A value that nobody knows is left out: before the first reading, without a food or a strain. */
  const text = (name: (typeof LABELS)[number]['name']): string => {
    const known = bothStrains();
    if (name === 'state') {
      if (!known || !gate.onFood) return '';
      if (!gate.verdict) return `step ${steps(gate.step)} of ${steps(READY)}`;
      const verdict = `${gate.verdict === 'right' ? 'Right' : 'Wrong'} at step ${steps(gate.judgedAt)}`;
      return turned(inputs) ? `${verdict}, changed since then` : verdict;
    }
    const value = known ? { x: inputs[0], y: inputs[1], OR: outputs?.[0], AND: outputs?.[1] }[name] : undefined;
    return value === undefined ? name : `${name} = ${value}`;
  };

  /**
   * Once per animation frame, while the scene is the gate: reads the outputs when a reading is due, and moves the
   * names when the view, the canvas or the grid changed. The engine is not reactive, so it is read in the frame. While a
   * film is made, each of its pictures does that instead.
   */
  function follow(layer: HTMLElement) {
    let key = '';
    let raf = 0;
    const move = (engine: Engine) => {
      const arena = app.sceneBase?.boundary ?? 'box';
      const next = `${railsKey(engine, arena)}|${layer.clientWidth}`;
      if (next === key) return;
      key = next;
      const toCanvas = frameToCanvas(engine, arena);
      if (!toCanvas) return;
      const k = layer.clientWidth / Math.max(1, engine.canvas.width);
      const wide = ((engine.gridOnScreen?.[0] ?? 0) / engine.view.scale) * k;
      layer.style.setProperty('--round', `${Math.max(18, (wide / GATE.lattice[0]) * 14)}px`);
      [...LABELS, ...LAMPS].forEach(({ at, shift }, i) => {
        const spot = toCanvas(at[0], at[1]);
        const label = layer.children[i];
        if (label instanceof HTMLElement)
          label.style.translate = spot.map((v, j) => `calc(${v * k}px + ${(shift[j] ?? 0) * 100}%)`).join(' ');
      });
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const engine = getEngine();
      if (!engine || app.filming) return;
      void watchGate(engine);
      move(engine);
    };
    const own: Layer = {
      root: layer,
      advance: async () => {
        const engine = getEngine();
        if (!engine) return;
        // The reading that runs is one of an older step.
        await watchGate(engine);
        await watchGate(engine);
        flushSync();
        move(engine);
      },
    };
    layers.add(own);
    // Not at once: the first turn would tie this attachment to the state that it reads and writes.
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      layers.delete(own);
    };
  }
</script>

{#if shown}
  <!-- The card says the same in words, so a screen reader skips the picture's names while the panel is open. -->
  <div class="gate-labels" aria-hidden={app.panel || app.video} {@attach follow}>
    {#each LABELS as { name } (name)}
      <span class={['text names', gate.verdict]} class:state={name === 'state'}>{text(name)}</span>
    {/each}
    {#each LAMPS as { name }, i (name)}
      <span class="lamp"><Lamp on={bothStrains() && outputs?.[i] === '1'} /></span>
    {/each}
  </div>
{/if}

<style>
  .gate-labels {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .text,
  .lamp {
    position: absolute;
    top: 0;
    left: 0;
    /* Out of the picture until the first frame places it. */
    translate: -200vw 0;
  }
  .lamp {
    width: var(--round);
    height: var(--round);
  }
  /* On glass like the stats: readable over bright trails and over the white paper style. */
  .text {
    padding: 0 6px;
    border-radius: 6px;
    background: var(--glass);
    color: var(--fg);
    font-size: 12px;
    font-weight: 600;
    line-height: 18px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .text:empty {
    display: none;
  }
  .state.right {
    color: #8fd694;
  }
  .state.wrong {
    color: #ff9d8a;
  }
</style>
