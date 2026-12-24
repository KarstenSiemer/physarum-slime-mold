<!--
  The slime gate on the card of its scene (ADR 0121): the switches of the inputs, the outputs of the run on screen, the
  truth table and the verdict. gate.svelte.ts reads the run, model/gate.ts holds the rules.
-->
<script lang="ts">
  import { foodsLeft, inputsOf, MEASURED, ON_FOOD, outputsOf, READY, ROWS, WANTED, type Bits } from '../model/gate';
  import { bothStrains, gate, tally, turned } from './gate.svelte';
  import { app, gateDrawing, runAgain, setInputs } from './state.svelte';

  const kept = $derived(gateDrawing()?.shapes ?? []);
  const inputs = $derived(inputsOf(kept));
  const both = $derived(foodsLeft(kept));
  const outputs = $derived(gate.onFood && outputsOf(gate.onFood));
  const steps = (n: number) => n.toLocaleString('en-US');
  const speed = $derived(app.settings.speed);

  const [x, y] = $derived([inputs.startsWith('1'), inputs[1] === '1']);

  const bits = (x: boolean, y: boolean): Bits => `${x ? '1' : '0'}${y ? '1' : '0'}`;
  const wanted = $derived(`OR ${WANTED[inputs][0] ?? ''}, AND ${WANTED[inputs][1] ?? ''}`);
</script>

<div class="gate" role="group" aria-label="Slime gate">
  {#if !bothStrains()}
    <p>The gate needs its two strains, one for each input. Reload the scene to get them back.</p>
  {:else}
    <p>
      Switch x and y on or off and wait for step {steps(READY)}: about {Math.round(READY / speed)} seconds at Speed {speed},
      if your device keeps up. A higher Speed is faster.
    </p>
    <div class="pairs">
      <fieldset>
        <legend>Inputs</legend>
        {#each ['x', 'y'] as name, i (name)}
          <label>
            <input
              type="checkbox"
              role="switch"
              checked={i === 0 ? x : y}
              onchange={(e) => {
                const on = e.currentTarget.checked;
                setInputs(i === 0 ? bits(on, y) : bits(x, on));
              }}
            />
            <span class="dot" style:--c={app.settings.strains[i]?.color} aria-hidden="true"></span>
            <span>
              <span class="sr-only">Input</span> <strong>{name}</strong><span class="sr-only">, from the</span>
              <span class="where">{i === 0 ? 'left' : 'right'}</span>
            </span>
          </label>
        {/each}
      </fieldset>
      <div role="group" aria-labelledby="gate-outputs">
        <p class="head" id="gate-outputs">Outputs</p>
        <dl>
          {#each ['OR', 'AND'] as name, i (name)}
            <div>
              <dt>{name} <span class="where">{i === 0 ? 'below' : 'above'}</span></dt>
              <dd class:on={outputs?.[i] === '1'}>
                {outputs ? (outputs[i] === '1' ? 'on' : 'off') : '–'}
                {#if gate.onFood}<span class="where">
                    {gate.onFood[i] ?? 0}
                    {gate.onFood[i] === 1 ? 'agent' : 'agents'}
                  </span>{/if}
              </dd>
            </div>
          {/each}
        </dl>
      </div>
    </div>

    {#if !both}
      <p class="state">A food is gone, so the outputs cannot be read. Reload the scene to get it back.</p>
    {:else if !gate.verdict}
      <p class="state">
        <strong>{app.paused ? 'Paused' : inputs === '00' ? 'Running' : 'Still growing'}:</strong>
        step {steps(gate.step)} of {steps(READY)}.
        {#if inputs === '00' && !gate.changed}
          No input is on, so nothing grows.
        {:else}
          The outputs can still change, and an early answer can be wrong.
        {/if}
      </p>
    {/if}
    <p class="verdict {gate.verdict ?? ''}" role="status">
      {#if both && gate.verdict}
        <strong>{gate.verdict === 'right' ? 'Right' : 'Wrong'}</strong> at step {steps(gate.judgedAt)}: this row should
        give {wanted}.
        {#if turned(inputs)}The outputs have changed since then.{/if}
      {/if}
    </p>
  {/if}
  {#if gate.changed}
    <p class="state">
      This run is not the measured scene: the walls, the food, the rules, the grid or the agents are different. The
      measured rate ({MEASURED.webgpu} of {MEASURED.webgpu} runs right in each row with an input, on WebGPU) does not hold
      for it, and the table does not count it.
    </p>
  {/if}

  <table>
    <caption>What the outputs should be, and your runs since you opened the page</caption>
    <thead>
      <tr>
        <th scope="col">x</th>
        <th scope="col">y</th>
        <th scope="col">OR</th>
        <th scope="col">AND</th>
        <th scope="col">Right</th>
        <th scope="col">Wrong</th>
      </tr>
    </thead>
    <tbody>
      {#each ROWS as row (row)}
        {@const { right, wrong } = tally(row)}
        <tr aria-current={row === inputs && bothStrains() ? 'true' : undefined}>
          <td>{row[0]}</td>
          <td>{row[1]}</td>
          <td>{WANTED[row][0]}</td>
          <td>{WANTED[row][1]}</td>
          <td>{right}</td>
          <td>{wrong}</td>
        </tr>
      {/each}
    </tbody>
  </table>
  <button type="button" onclick={runAgain}>Run again with another seed</button>

  <p>
    We tuned the layout and the weights by hand. This is no full computer: a half adder does not work yet, and no gate
    feeds another one.
  </p>

  <details>
    <summary>How it counts, and its limits</summary>
    <p>
      An output is on with at least {ON_FOOD} living agents of either color on its food. The card judges a run once, at its
      first reading from step {steps(READY)} on. On WebGPU, with both inputs on, {MEASURED.slow[2000]} of {MEASURED.of} runs
      were right at step 2,000, {MEASURED.slow[4000]} at step 4,000, {MEASURED.slow[6000]} at step 6,000 and {MEASURED
        .slow[8000]} at step 8,000. After that a run can still turn wrong. With one input on, {MEASURED.late.webgpu
        .wrong} of
      {MEASURED.late.webgpu.of} runs on WebGPU and {MEASURED.late.webgl2.wrong} of {MEASURED.late.webgl2.of} on WebGL2 were
      wrong at step 16,000.
    </p>
    <p>
      The number of covered foods is the number of colonies. So AND says that OR is taken already, and not that both
      signals arrived. An output is a covered food, not a signal that a next gate can use.
    </p>
    <p>
      Living slime mold has made gates with these outputs, with another plan. Adamatzky (2010): 32 of 42 trials were
      right in the three rows with an input (our sum). Tsuda, Aono and Gunji (2004) built single gates from channels and
      food. A later paper gives 100 % right for their OR and 69 % for their AND.
    </p>
  </details>
</div>

<style>
  .gate > p {
    margin: 8px 0;
  }
  .gate > p:first-child {
    margin-top: 0;
  }
  .gate {
    margin: 10px 0;
    padding: 10px 0;
    border: solid var(--line);
    border-width: 1px 0;
  }
  .pairs {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 20px;
  }
  fieldset {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend,
  .head {
    margin: 0;
    padding: 0;
    color: var(--muted);
    font-size: 12px;
  }
  dl {
    margin: 0;
  }
  label,
  dl div {
    display: flex;
    gap: 6px;
    align-items: center;
    min-height: 28px;
  }
  label {
    cursor: pointer;
  }
  dt {
    min-width: 68px;
    font-weight: 600;
  }
  dd {
    margin: 0;
    color: var(--muted);
  }
  dd.on {
    color: var(--accent);
    font-weight: 600;
  }
  .where {
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }
  /* A switch drawn from the checkbox: a knob in a track, on the right while it is on. */
  input {
    appearance: none;
    flex: none;
    box-sizing: border-box;
    width: 32px;
    height: 18px;
    margin: 0;
    padding: 2px;
    border: 1px solid var(--muted);
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
  }
  input::before {
    content: '';
    display: block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--muted);
  }
  input:checked {
    border-color: var(--accent);
    background: var(--accent);
  }
  input:checked::before {
    translate: 14px 0;
    background: var(--bg);
  }
  .dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c);
  }
  .state {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .gate > .verdict:empty {
    margin: 0;
  }
  .verdict.right strong {
    color: #8fd694;
  }
  .verdict.wrong strong {
    color: #ff9d8a;
  }
  table {
    width: 100%;
    margin: 8px 0;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  caption {
    padding-bottom: 4px;
    color: var(--muted);
    font-size: 12px;
    text-align: left;
  }
  th {
    color: var(--muted);
    font-size: 12px;
    font-weight: 400;
  }
  th,
  td {
    padding: 2px 4px;
    border-bottom: 1px solid var(--line);
  }
  /* A line down the table: the inputs, the outputs, and the runs of this visit. */
  :is(th, td):is(:nth-child(3), :nth-child(5)) {
    border-left: 1px solid var(--line);
  }
  tr[aria-current] td {
    background: rgba(255, 255, 255, 0.1);
    font-weight: 600;
  }
  tr[aria-current] td:first-child {
    box-shadow: inset 3px 0 0 var(--accent);
  }
  details {
    margin-top: 8px;
    color: var(--muted);
  }
  summary {
    min-height: 24px;
    padding: 4px 0;
    color: var(--fg);
    cursor: pointer;
  }
  details p {
    margin: 4px 0 8px;
  }
</style>
