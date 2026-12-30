<!--
  What the show without end lays over the picture (ADR 0126): the name of the scene, and the black between two scenes. The
  growing net has a canvas of its own here, over that of the slime mold (ADR 0130). The attributes tell the tests and the
  scripts what shows.
-->
<script lang="ts">
  import { lineOf, titleOf } from './show';
  import { show } from './state.svelte';

  const name = $derived(show.entry && titleOf(show.entry));
  const line = $derived(show.entry && lineOf(show.entry));
</script>

<div class="show-layer" data-entry={show.entry?.id} data-phase={show.phase}>
  {#if show.net}
    <canvas
      bind:this={show.canvas}
      data-seed={show.net.seed}
      data-palette={show.net.palette}
      aria-label="A net of glowing tubes that grows in space."
    ></canvas>
  {/if}
  {#if show.names && name}
    <p class="scene-name">
      {name}{#if line}<span>{line}</span>{/if}
    </p>
  {/if}
  <div class="curtain" style:opacity={show.curtain}></div>
  {#if show.waiting}<p class="wait" role="status">The show goes on in a moment.</p>{/if}
</div>

<style>
  .show-layer,
  canvas,
  .curtain {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    background: #000;
  }
  .curtain {
    background: #000;
  }
  p {
    position: absolute;
    margin: 0;
    color: rgba(255, 255, 255, 0.8);
    /* It grows with the picture. A stream is mostly watched small: in a player 844 pixels wide this is 16 pixels. */
    font-size: max(16px, 3.4vmin);
  }
  .scene-name {
    left: 2.6vmin;
    bottom: 2.2vmin;
    font-weight: 600;
    /* Readable over bright slime too, without a box. */
    text-shadow:
      0 0 0.12em #000,
      0 0 0.3em #000,
      0 0 0.8em #000;
  }
  .scene-name span {
    display: block;
    /* 13 pixels in that player. */
    font-size: max(13px, 0.8em);
    font-weight: 500;
  }
  .wait {
    left: 50%;
    top: 50%;
    translate: -50% -50%;
  }
</style>
