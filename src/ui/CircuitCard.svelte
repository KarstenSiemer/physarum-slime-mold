<!--
  A slime circuit on the card of its scene (ADR 0122): the switches, the result of the run on screen, and the table with a
  tick for every row that the user has tried. circuit.svelte.ts reads the run, model/circuits.ts holds the rules.
-->
<script lang="ts">
  import { rowsOf, type Circuit } from '../model/circuits';
  import { EVERY, STEADY } from '../model/wire';
  import { lightShutsOn } from '../engine/supply';
  import { beside, flip, shown, spoiled, starves, triedRow } from './circuit.svelte';
  import { app, sceneChanged, switches } from './state.svelte';
  import { tip } from './tip';

  const { circuit }: { circuit: Circuit } = $props();

  const at = $derived(switches());
  const row = $derived(at?.row ?? '');
  const rows = $derived(rowsOf(circuit));
  const tried = $derived(rows.filter((r) => triedRow(r)).length);
  const now = $derived(shown());
  const bad = $derived(spoiled());
  /** The adder of two numbers has 16 rows: they stand in a square, A down and B across. */
  const square = $derived(circuit.inputs.length === 4);
  const digits = [0, 1, 2, 3];
  const binary = (n: number) => n.toString(2).padStart(2, '0');

  /** An old link has the scene without the two rules of ADR 0132, and a user can turn each one off. */
  const [tight, dies] = $derived([lightShutsOn(app.settings), starves()]);
  const also = $derived(beside());

  const explain = $derived(
    {
      growing: 'The slime grows along the open channels.',
      switching: !tight
        ? 'The tube breaks under the new light and grows together where the light went off.'
        : also === 'waits'
          ? 'Where the light went off, the slime grows back. After a rest that takes longer: the channel is empty then.'
          : `No slime gets through the light. What it cuts off ${dies ? 'dies soon' : 'can live on'}.`,
      healing: 'The wire is broken without a switch. The slime grows together again.',
      right: `The lamps show what the table says.${also === 'dies' ? ' The slime that is cut off dies soon.' : ''}`,
      wrong: 'The lamps do not show what the table says.',
    }[now.phase],
  );
</script>

<div class="circuit-card" role="group" aria-label="Slime circuit">
  <fieldset class={{ pairs: square }}>
    <legend>Switches</legend>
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
  </fieldset>

  <p class={['result', { warm: now.lamps.some(Boolean) }]}>{circuit.says(row, now.answer)}</p>
  <p class="phase {now.phase}">
    <strong>{now.word}</strong>
    {explain}
  </p>
  {#if bad.length > 0}
    <p class="muted">
      You changed the light of {bad.join(' and ')}. Flip {bad.length === 1 ? 'the switch' : 'these switches'} to set it anew.
    </p>
  {:else if also === 'shut'}
    <p class="muted">Light or a wall shuts the way to a lamp that should be on. Erase it, or reload the scene.</p>
  {:else if also === 'open'}
    <p class="muted">A dark way leads to a lamp that should be off. Reload the scene to close it.</p>
  {:else if now.phase === 'wrong' && sceneChanged()}
    <p class="muted">You changed the ground or a setting. Reload the scene to get it back.</p>
  {/if}
  <p class="muted">The walls and the light do the computing. The slime is the wire.</p>

  {#if square}
    <table>
      <caption>A down, B across: the sums, with a tick for each one that you tried</caption>
      <thead>
        <tr>
          <td></td>
          {#each digits as b (b)}<th scope="col">{b}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each digits as a (a)}
          <tr>
            <th scope="row">{a}</th>
            {#each digits as b (b)}
              {const r = $derived(binary(a) + binary(b))}
              <td class={{ here: r === row }} aria-current={r === row ? 'true' : undefined}>
                {a + b}{#if triedRow(r)}<span class="tick" {@attach tip('tried')}>✓</span>{/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <table>
      <caption>All positions of the switches, with a tick for each one that you tried</caption>
      <thead>
        <tr>
          {#each circuit.inputs as input (input.id)}<th scope="col">{input.id}</th>{/each}
          <th scope="col">Result</th>
          <th scope="col">Tried</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r)}
          <tr class={{ here: r === row }} aria-current={r === row ? 'true' : undefined}>
            {#each circuit.inputs as input, i (input.id)}<td>{r[i] === '1' ? 'on' : 'off'}</td>{/each}
            <td class="wide">{circuit.says(r, circuit.table(r))}</td>
            <td>
              {#if triedRow(r)}<span class="tick" {@attach tip('tried')}>✓</span>{/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <p class="all" role="status">
    {#if tried === rows.length}
      <strong>You tried all rows. It works.</strong>
    {:else}
      <span class="muted">{tried} of {rows.length} rows tried.</span>
    {/if}
  </p>

  <details>
    <summary>How it works, and its limits</summary>
    <p>
      A bar of light closes a channel, and its name says what it waits for: “needs A on”. A click or a tap on it flips
      its switch. On a small picture it holds only the name of the switch. The app looks for an unbroken tube from the
      battery to each lamp every {EVERY} steps. The bright tube shows this search at once. After a switch a lamp follows it
      when it was steady for {STEADY} steps, about a second later: a pulse runs to a lamp that goes on, and a lamp that goes
      off is dim first.
    </p>
    <p>
      The battery is the food where the slime starts.
      {#if tight}
        No slime moves through the light: that is a rule of this app, and no study of the living slime mold has shown
        it.
      {:else}
        Some slime gets through the light.
      {/if}
      {#if dies}
        By another rule of this app only slime with a way to the battery lives: what is cut off dies within about 400
        steps, or 7 seconds. So after a rest a lamp needs longer, since the slime must first grow back through the empty
        channel.
      {:else}
        Slime that is cut off can live on.
      {/if}
      The slime does not decide anything, and no lamp can switch the light of a next circuit yet.
    </p>
    <p>
      In the sources that we found, nobody has shown yet that light cuts a tube between two foods of a living slime
      mold. Heat did: at about 40 °C a tube almost stops conducting
      <a href="https://arxiv.org/abs/1512.02483" target="_blank" rel="noreferrer">
        (Walter and colleagues<span class="sr-only">, opens in a new tab</span>)
      </a>. A living tube has carried the current for six LEDs, and after a cut it healed in 6 to 9 hours
      <a href="https://arxiv.org/abs/1309.3583" target="_blank" rel="noreferrer">
        (Adamatzky 2013<span class="sr-only">, opens in a new tab</span>)
      </a>. One study speaks against light as a switch: a main tube stayed in strong light (Nakagaki and colleagues
      2007).
    </p>
  </details>
</div>

<style>
  .circuit-card {
    margin: 10px 0;
    padding: 10px 0;
    border: solid var(--line);
    border-width: 1px 0;
  }
  fieldset {
    display: grid;
    gap: 0 16px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .pairs {
    grid-auto-flow: column;
    grid-template: auto auto / 1fr 1fr;
  }
  legend {
    padding: 0;
    color: var(--muted);
    font-size: 12px;
  }
  label {
    display: flex;
    gap: 8px;
    align-items: center;
    min-height: 32px;
    font-weight: 600;
    cursor: pointer;
  }
  @media (max-width: 720px) {
    /* Room for a finger. */
    label {
      min-height: 44px;
    }
  }
  p {
    margin: 6px 0;
  }
  .result {
    margin-top: 10px;
    color: var(--muted);
    font-size: 20px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .result.warm {
    color: #ffd278;
  }
  .phase.right strong,
  .all strong,
  .tick {
    color: #8fd694;
  }
  .phase.wrong strong {
    color: #ff9d8a;
  }
  .tick {
    padding-left: 4px;
    font-weight: 700;
  }
  .muted {
    color: var(--muted);
  }
  table {
    width: 100%;
    margin: 10px 0 4px;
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
    height: 22px;
    padding: 2px 4px;
    border-bottom: 1px solid var(--line);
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
  .here {
    background: rgba(255, 255, 255, 0.12);
    font-weight: 600;
  }
</style>
