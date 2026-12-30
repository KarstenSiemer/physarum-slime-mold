<!--
  What a slime circuit shows over its picture (ADR 0122): the light of the joined tube, the battery, the lamps, the names
  of the patches of light, the result and, while the panel is closed, the switches. Everything follows the zoom and the
  pan. One reading of the run (circuit.svelte.ts) gives the tube and the lamps. The tube shows it at once and a lamp once
  it was steady: until then a pulse runs to a lamp that goes on, and a lamp that goes off shines at half strength.
-->
<script lang="ts">
  import { flushSync } from 'svelte';
  import type { Engine } from '../engine/engine';
  import { circuitOf, planOf, SIZE, toShape, type Circuit } from '../model/circuits';
  import { presetById } from '../model/presets';
  import { beside, field, flip, patchNow, shown, watchCircuit, wire } from './circuit.svelte';
  import Lamp from './Lamp.svelte';
  import { layers, type Layer } from './film/layers';
  import { frameToCanvas, railsKey } from './rails';
  import { app, getEngine, switches } from './state.svelte';
  import { TubeLight } from './tube-light';

  const id = $derived(presetById(app.scene)?.circuit);
  const circuit = $derived<Circuit | undefined>(id && circuitOf(id));
  const plan = $derived(circuit && planOf(circuit));
  const row = $derived(switches()?.row ?? '');
  const now = $derived(shown());
  /** What happens now, or what to do until the user has turned a switch: the picture alone does not say it. */
  const hint = $derived.by(() => {
    if (app.hideUi || app.video) return '';
    const lamps = `lamp${circuit?.lamps.length === 1 ? '' : 's'}`;
    if (now.phase === 'growing') return `The slime grows to the ${lamps}`;
    const also = beside();
    if (also === 'waits') return 'The slime grows back to the lamp';
    if (also === 'shut') return 'Light or a wall shuts the way to the lamp';
    if (also === 'open') return 'A dark way leads to a lamp that should be off';
    if (also === 'dies') return 'Slime that is cut off dies soon';
    if (wire.touched) return '';
    return app.tool === 'pan' ? 'Flip a switch, or tap a bar of light' : 'Flip a switch';
  });

  /** CSS pixels of the layer per cell of the plan: the names of the patches need room. */
  let zoom = $state(0);
  /** A name fits on its patch: whole and large, whole, whole in small letters, as the name of its switch, or not at all. */
  const names = $derived.by(() => {
    const wide = zoom * SIZE.patch;
    return wide >= 140 ? 'large' : wide >= 104 ? 'whole' : wide >= 88 ? 'small' : wide >= 24 ? 'short' : 'none';
  });

  /** Places the layer: the canvas over the grid, and every part with a place on its point. */
  function place(layer: HTMLElement, engine: Engine, p: NonNullable<typeof plan>, span: [number, number]) {
    const arena = app.sceneBase?.boundary ?? 'box';
    const toCanvas = frameToCanvas(engine, arena);
    const grid = engine.gridOnScreen;
    if (!toCanvas || !grid) return;
    const k = layer.clientWidth / Math.max(1, engine.canvas.width);
    const [x0, y0] = engine.toCanvas(0, 0);
    const wide = (grid[0] / engine.view.scale) * k;
    zoom = wide / p.lattice[0];
    layer.style.setProperty('--cell', `${zoom}px`);
    layer.style.setProperty('--wide', `${wide}px`);
    const canvas = layer.querySelector('canvas');
    if (canvas) {
      canvas.style.translate = `${x0 * k}px ${y0 * k}px`;
      canvas.style.width = `${wide * span[0]}px`;
      canvas.style.height = `${(grid[1] / engine.view.scale) * k * span[1]}px`;
    }
    for (const part of layer.querySelectorAll<HTMLElement>('[data-at]')) {
      const [x = 0, y = 0] = (part.dataset.at ?? '').split(' ').map(Number);
      const [u, v] = toCanvas(...toShape(p, [x, y]));
      part.style.translate = `${u * k}px ${v * k}px`;
    }
  }

  /**
   * Once per animation frame: reads the circuit when a reading is due, fades its light, and follows the view. While a film
   * is made, each of its pictures does that instead, by the time of the film.
   */
  function follow(layer: HTMLElement) {
    let [key, raf, last, count] = ['', 0, 0, -1];
    let light: TubeLight | undefined;
    let ground = field.ground;
    let run = -1;
    const move = (engine: Engine, ms: number) => {
      // The light of an older run must not fade into the first pictures of a new one.
      if (run !== engine.restarts) [run, light, count] = [engine.restarts, undefined, -1];
      const canvas = layer.querySelector('canvas');
      const ctx = canvas?.getContext('2d');
      if (!plan || !canvas || !ctx) return;
      if (count !== field.count) {
        count = field.count;
        if (!field.ground) light = undefined;
        else if (light && field.ground !== ground && ground?.width === field.ground.width) light.lay(field.ground);
        else if (!light || field.ground !== ground) light = new TubeLight(field.ground);
        ground = field.ground;
        if (field.joined) light?.join(field.joined);
        if (!light) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      if (light) {
        // A pulse runs to each lamp that is about to go on, and is there when the lamp has waited long enough.
        for (const [i, { on, raw, since }] of field.lamps.entries())
          light.pulse(i, raw && !on ? Math.min(1, (engine.sim.step - since) / field.wait) : undefined);
        if (canvas.width !== light.width || canvas.height !== light.height)
          [canvas.width, canvas.height] = [light.width, light.height];
        if (light.tick(ms)) ctx.putImageData(new ImageData(light.pixels, light.width), 0, 0);
      }
      // Parts that just came, such as the names of the patches or the switches, need their places too.
      const span = light?.span ?? [1, 1];
      const parts = `${app.scene}|${app.panel}|${app.hideUi}|${app.video}|${app.names}|${hint}|${names}|${span.join(' ')}`;
      const next = `${railsKey(engine, app.sceneBase?.boundary ?? 'box')}|${layer.clientWidth}|${parts}`;
      if (next === key) return;
      key = next;
      place(layer, engine, plan, span);
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const engine = getEngine();
      if (!engine || app.filming) return;
      void watchCircuit(engine);
      move(engine, Math.min(100, now - last));
      last = now;
    };
    const own: Layer = {
      root: layer,
      advance: async (ms) => {
        const engine = getEngine();
        if (!engine) return;
        // The reading that runs is one of an older step.
        await watchCircuit(engine);
        await watchCircuit(engine);
        // The lamps and the names of the reading come onto the page before they are drawn.
        flushSync();
        move(engine, ms);
        flushSync();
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

{#if circuit && plan}
  {#key id}
    <div class="circuit" {@attach follow}>
      <canvas aria-hidden="true"></canvas>
      <!-- The card says the same in words. -->
      <div class="parts" aria-hidden="true">
        {#each circuit.lamps as lamp, i (lamp.node)}
          <div class="spot lamp-spot" data-at={plan.lamps[i]?.join(' ')}>
            <div class="round"><Lamp on={now.lamps[i] ?? false} dim={now.dim[i] ?? false} worth={lamp.worth} /></div>
          </div>
        {/each}
        <div class="spot" data-at={plan.battery.join(' ')}>
          <div class="round">
            <svg viewBox="0 0 40 40">
              <circle cx="20" cy="20" r="18" />
              <path d="M22.4 8.5 12.6 22h6.2l-1.6 9.5L27.4 18h-6.4z" />
            </svg>
          </div>
        </div>
        {#if names !== 'none'}
          {#each plan.patches as patch, i (i)}
            {@const { lit, text, differs } = patchNow(i)}
            <div class="spot" data-at={patch.at.join(' ')}>
              <span
                class="name names"
                class:lit
                class:differs
                class:large={names === 'large'}
                class:small={names === 'small' || names === 'short'}
              >
                {names === 'short' ? circuit.inputs[patch.input]?.id : text}
              </span>
            </div>
          {/each}
        {/if}
      </div>
      <div class="spot" data-at="{plan.lattice[0] / 2} 0">
        <p class="result names" role="status">
          <strong class:warm={now.lamps.some(Boolean)}>{circuit.says(row, now.answer)}</strong>
          <span class="phase {now.phase}">{now.word}</span>
        </p>
        <p class="hint">{hint}</p>
      </div>
      {#if !app.panel && !app.hideUi && !app.video}
        <div class="spot" data-at="{plan.lattice[0] / 2} {plan.lattice[1]}">
          <div class="switches" role="group" aria-label="Switches">
            {#each circuit.inputs as input, i (input.id)}
              <label>
                <input
                  class="toggle"
                  type="checkbox"
                  role="switch"
                  checked={row[i] === '1'}
                  onchange={() => {
                    flip(i);
                  }}
                />
                {input.label}
              </label>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {/key}
{/if}

<style>
  .circuit {
    --round: clamp(20px, calc(15 * var(--cell, 0px)), 64px);
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  canvas {
    position: absolute;
    top: 0;
    left: 0;
    /* Out of the picture until the first frame places it. */
    width: 0;
  }
  .spot {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    translate: -200vw 0;
  }
  /* The halo of a lamp lies under the names and the numbers. */
  .lamp-spot {
    z-index: 0;
  }
  .round {
    position: absolute;
    left: calc(var(--round) / -2);
    top: calc(var(--round) / -2);
    width: var(--round);
    height: var(--round);
  }
  .round > svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .round circle {
    fill: #0d2a1b;
    stroke: #7ee2a0;
    stroke-width: 1.8;
  }
  .round path {
    fill: #a6f3bf;
  }
  .name {
    position: absolute;
    translate: -50% -50%;
    padding: 1px 8px;
    border-radius: 999px;
    background: rgba(24, 18, 6, 0.55);
    color: #ffe9b8;
    font-size: 12px;
    font-weight: 600;
    line-height: 18px;
    white-space: nowrap;
    transition:
      background 0.4s ease,
      color 0.4s ease;
  }
  .name.lit {
    background: rgba(226, 240, 255, 0.92);
    color: #10243d;
  }
  .name.small {
    padding: 0 5px;
    font-size: 11px;
    line-height: 15px;
  }
  /* In a film and in the show, 1.25 % of the long side of the picture: people also watch it on a phone. */
  :global(.laid) .name.large {
    padding: 2px 10px;
    font-size: 16px;
    line-height: 22px;
  }
  :global(.laid) .phase {
    font-size: 16px;
  }
  /* The light of the patch is not that of its switch: the user changed it. */
  .name.differs {
    outline: 2px solid #ff9d8a;
  }
  .result {
    position: absolute;
    bottom: 30px;
    left: 0;
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 0;
    translate: -50% 0;
    white-space: nowrap;
  }
  .result strong {
    color: #b9b6ad;
    font-size: clamp(20px, calc(var(--wide, 0px) * 0.026), 38px);
    font-weight: 700;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    transition: color 0.6s ease;
  }
  .result strong.warm {
    color: #ffd278;
  }
  .phase {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 11px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.07);
    color: #b9b6ad;
    font-size: 13px;
    font-weight: 600;
  }
  .phase.right {
    background: rgba(98, 196, 118, 0.18);
    color: #9be3a6;
  }
  .phase.wrong {
    background: rgba(255, 120, 96, 0.16);
    color: #ff9d8a;
  }
  .hint {
    position: absolute;
    bottom: 9px;
    left: 0;
    margin: 0;
    color: #b9b6ad;
    font-size: 13px;
    line-height: 18px;
    translate: -50% 0;
    white-space: nowrap;
  }
  .switches {
    position: absolute;
    top: 10px;
    left: 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 0 18px;
    box-sizing: border-box;
    width: max-content;
    max-width: calc(100vw - 16px);
    padding: 2px 16px;
    border: 1px solid var(--line);
    border-radius: 24px;
    background: var(--glass);
    translate: -50% 0;
    white-space: nowrap;
    pointer-events: auto;
  }
  .switches label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-weight: 600;
    cursor: pointer;
  }
</style>
