<script lang="ts">
  import type { StrainPreset } from '../model/strain-presets';

  interface Props {
    id: string;
    label: string;
    presets: StrainPreset[];
    /** The presets that change the start layout: they stand in a group of their own that says so. */
    mixed?: StrainPreset[];
    /** The preset that the strain holds now. */
    current?: string | undefined;
    /** One more entry at the end, without a preset. */
    copy?: { name: string; see: string } | undefined;
    onpick: (id?: string) => void;
    onclose: () => void;
  }
  let { id, label, presets, mixed = [], current, copy, onpick, onclose }: Props = $props();

  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onclose();
  }
</script>

{#snippet entry(name: string, see: string, preset?: string)}
  <li>
    <button
      type="button"
      {onkeydown}
      aria-current={preset !== undefined && preset === current ? 'true' : undefined}
      onclick={() => {
        onpick(preset);
      }}
    >
      <strong>{name}</strong>
      <span>{see}</span>
    </button>
  </li>
{/snippet}

<div class="presets" {id} role="group" aria-label={label}>
  <ul>
    {#each presets as p (p.id)}{@render entry(p.name, p.see, p.id)}{/each}
  </ul>
  {#if mixed.length}
    <p id="{id}-mixed">These need a start on the whole grid. They set Start layout to Mixed everywhere:</p>
    <ul aria-labelledby="{id}-mixed">
      {#each mixed as p (p.id)}{@render entry(p.name, p.see, p.id)}{/each}
    </ul>
  {/if}
  {#if copy}
    <ul class="copy">
      {@render entry(copy.name, copy.see)}
    </ul>
  {/if}
</div>

<style>
  .presets {
    margin: 4px 0 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .copy,
  p {
    border-top: 1px solid var(--line);
  }
  p {
    margin: 0;
    padding: 8px 10px 2px;
    color: var(--muted);
    font-size: 12px;
  }
  button {
    display: block;
    width: 100%;
    padding: 6px 10px;
    border: 0;
    border-left: 3px solid transparent;
    border-radius: 0;
    background: transparent;
    text-align: left;
  }
  /* The group cuts off what lies outside it, so the ring of the focus lies inside. */
  button:focus-visible {
    outline-offset: -2px;
  }
  button[aria-current] {
    border-left-color: var(--accent);
    background: var(--control);
  }
  strong {
    display: block;
    font-weight: 500;
  }
  span {
    color: var(--muted);
    font-size: 12px;
  }
</style>
