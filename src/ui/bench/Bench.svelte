<!-- The test of this computer (ADR 0124), under the switch Full power: its button, and its result to copy. -->
<script lang="ts">
  import { tick } from 'svelte';
  import { copyText } from '../copy';
  import { app } from '../state.svelte';
  import { cellsText, endText, type Times } from './bench';
  import { bench, startBench } from './state.svelte';

  let copied = $state('');
  let button = $state<HTMLButtonElement>();
  let copyButton = $state<HTMLButtonElement>();

  const middle = (t: Times | undefined) => (t ? t.middle.toFixed(1) : '–');

  /** The button hides with the panel while the test runs: the focus comes back to the result. */
  async function start() {
    copied = '';
    await startBench();
    await tick();
    (copyButton ?? button)?.focus();
  }
</script>

{#if app.fullPower}
  <button type="button" class="action" bind:this={button} onclick={() => void start()} aria-describedby="bench-help">
    Test this computer
  </button>
  <p class="helptext" id="bench-help">
    This ends the run on screen and measures four scenes. Close other programs first. Your scene starts again at the
    end. The app sends nothing: you copy the result.
  </p>
{/if}
{#if bench.result}
  {const { report, plan, text } = $derived(bench.result)}
  <div class="result">
    <p class="helptext" role="status">{endText(report)}</p>
    <table aria-label="Times of this computer">
      <thead>
        <tr>
          <th scope="col">Scene</th>
          <th scope="col">Step</th>
          <th scope="col">Picture, {plan.large.width.toLocaleString('en-US')} wide</th>
        </tr>
      </thead>
      <tbody>
        {#each report.rows as row, i (i)}
          <tr>
            <th scope="row">
              {row.name}
              <small>
                {cellsText(row.cells)} cells, {(row.agents / 1e6).toFixed(1)} M agents{row.note ? `: ${row.note}` : ''}
              </small>
            </th>
            <td>{middle(row.step)}</td>
            <td>{middle(row.large)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <p class="helptext">Middle times in milliseconds. 60 pictures per second leave 16.7 for a picture and its steps.</p>
    <button
      type="button"
      class="action"
      bind:this={copyButton}
      onclick={async () => {
        copied = await copyText(text);
      }}
    >
      Copy result
    </button>
    <span class="helptext" role="status">{copied}</span>
  </div>
{/if}

<style>
  .action {
    margin: 4px 0;
  }
  .helptext {
    margin: 4px 0 8px;
    color: var(--muted);
    font-size: 12px;
  }
  .result {
    margin: 0 0 12px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  th,
  td {
    padding: 4px 0 4px 8px;
    border-bottom: 1px solid var(--line);
    text-align: right;
    vertical-align: top;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  th:first-child {
    padding-left: 0;
    text-align: left;
  }
  thead th {
    color: var(--muted);
    vertical-align: bottom;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 11px;
  }
</style>
