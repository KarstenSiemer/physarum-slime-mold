<!-- How far the film is that is being made, and the button that ends it. `before`: what happens before the first picture. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { bytesText, FPS, timeText } from './film';
  import { film, stopFilm } from './state.svelte';

  let { before = '', children }: { before?: string; children: Snippet } = $props();

  const run = $derived(film.run);
  const percent = $derived(run ? Math.floor((100 * run.pictures) / run.of) : 0);
</script>

{#if run}
  <div class="head">
    <span class="grow">
      {#if before && run.pictures === 0}{before}{:else}Picture {run.pictures.toLocaleString('en-US')} of {run.of.toLocaleString(
          'en-US',
        )}{/if}
    </span>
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
  {@render children()}
  <button type="button" class="wide" onclick={stopFilm} disabled={run.stopping}>
    {run.stopping ? 'Stopping…' : 'Stop and keep the film so far'}
  </button>
{:else}
  <p class="help">Choose a place for the file.</p>
{/if}
