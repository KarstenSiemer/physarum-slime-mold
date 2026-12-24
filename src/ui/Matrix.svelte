<script lang="ts">
  import { attractionSpec, type Strain } from '../model/params';
  import { letter } from '../model/scene';
  import { MATRIX_RELATIONS, relate } from '../model/strain-presets';

  let { strains = $bindable() }: { strains: Strain[] } = $props();

  // Diverging color: blue repels, warm attracts.
  const tint = (v: number) =>
    v >= 0 ? `rgba(242, 160, 70, ${Math.min(1, v / 2) * 0.55})` : `rgba(80, 150, 255, ${Math.min(1, -v / 2) * 0.55})`;

  function setAll(weight: (row: number, col: number, n: number) => number) {
    const rows = relate(
      strains.map((s) => s.attraction),
      weight,
    );
    strains.forEach((s, r) => (s.attraction = rows[r] ?? s.attraction));
  }
</script>

<table>
  <caption>
    How strongly each strain (row) follows the trail of another (column). Positive attracts, negative repels.
  </caption>
  <thead>
    <tr>
      <th scope="col"><span class="sr-only">Strain</span></th>
      {#each strains as s, c (c)}
        <th scope="col"><span class="dot" style:--c={s.color}></span>{letter(c)}</th>
      {/each}
    </tr>
  </thead>
  <tbody>
    {#each strains as row, r (r)}
      <tr>
        <th scope="row"><span class="dot" style:--c={row.color}></span>{letter(r)}</th>
        {#each strains as _, c (c)}
          <td style:--bg={tint(row.attraction[c] ?? 0)}>
            <input
              type="number"
              min={attractionSpec.min}
              max={attractionSpec.max}
              step={attractionSpec.step * 2}
              aria-label="Strain {letter(r)} follows strain {letter(c)}"
              value={row.attraction[c]}
              onchange={(e) => {
                const v = Math.min(
                  attractionSpec.max,
                  Math.max(attractionSpec.min, e.currentTarget.valueAsNumber || 0),
                );
                row.attraction = row.attraction.map((x, i) => (i === c ? v : x));
              }}
            />
          </td>
        {/each}
      </tr>
    {/each}
  </tbody>
</table>
<div class="quick" role="group" aria-label="Set all weights between strains">
  {#each MATRIX_RELATIONS as r (r.name)}
    <button
      type="button"
      class="ghost"
      title={r.see}
      onclick={() => {
        setAll(r.weight);
      }}
    >
      {r.name}
    </button>
  {/each}
</div>

<style>
  table {
    border-collapse: separate;
    border-spacing: 3px;
    margin: 4px 0;
  }
  caption {
    caption-side: top;
    text-align: left;
    color: var(--muted);
    font-size: 12px;
    padding-bottom: 6px;
  }
  th {
    font-weight: 500;
    color: var(--muted);
    white-space: nowrap;
  }
  td {
    background: var(--bg);
    border-radius: 6px;
  }
  td input {
    width: 6ch;
    background: transparent;
    border: 0;
    text-align: center;
  }
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-right: 4px;
    border-radius: 50%;
    background: var(--c);
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
</style>
