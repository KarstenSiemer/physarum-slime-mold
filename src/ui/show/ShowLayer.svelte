<!--
  What the show without end lays over the picture (ADR 0126): the name of the scene, and the black between two scenes. The
  attributes tell the tests and the scripts what shows.
-->
<script lang="ts">
  import { titleOf } from './show';
  import { show } from './state.svelte';

  const name = $derived(show.entry && titleOf(show.entry));
</script>

<div class="show-layer" data-entry={show.entry?.id} data-phase={show.phase}>
  {#if show.names && name}<p class="scene-name">{name}</p>{/if}
  <div class="curtain" style:opacity={show.curtain}></div>
  {#if show.waiting}<p class="wait" role="status">The show goes on in a moment.</p>{/if}
</div>

<style>
  .show-layer,
  .curtain {
    position: absolute;
    inset: 0;
    pointer-events: none;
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
  .wait {
    left: 50%;
    top: 50%;
    translate: -50% -50%;
  }
</style>
