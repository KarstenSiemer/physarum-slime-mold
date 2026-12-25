<!-- The card while the test of this computer runs (ADR 0124), in place of the settings. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { bench, stopBench } from './state.svelte';

  const run = $derived(bench.run);
  const share = $derived(run ? (run.at + run.share) / run.of : 0);
  let section: HTMLElement;
  // The panel with its button is hidden: the focus goes with the test.
  onMount(() => {
    section.focus();
  });
</script>

<section aria-label="Test of this computer" tabindex="-1" bind:this={section}>
  <h2>Testing this computer</h2>
  {#if run}
    <p role="status">Scene {run.at + 1} of {run.of}: {run.name} cells</p>
    <progress max="1" value={share} aria-label="Progress of the test"></progress>
    <p class="help">Keep this tab in front, and let the computer rest. Your scene starts again at the end.</p>
    <button type="button" onclick={stopBench} disabled={run.stopping}>{run.stopping ? 'Stopping…' : 'Stop'}</button>
  {/if}
</section>

<style>
  section {
    flex: 1;
    padding: 4px 14px 14px;
  }
  section:focus {
    outline: none;
  }
  h2 {
    margin: 8px 0;
    font-size: 15px;
    font-weight: 650;
  }
  p {
    margin: 0 0 8px;
  }
  .help {
    color: var(--muted);
    font-size: 12px;
  }
  progress {
    width: 100%;
    margin: 0 0 8px;
    accent-color: var(--accent);
  }
  button {
    width: 100%;
  }
</style>
