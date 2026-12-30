<!-- A button that opens the list of the presets of single strains (ADR 0118), on a strain card and as Add strain. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { StrainPreset } from '../model/strain-presets';

  interface Props {
    /** Id of the button; the list has it with an s. */
    id: string;
    /** The text of the button, and beside it the preset that the strain holds. */
    title: string;
    value?: string;
    label: string;
    presets: StrainPreset[];
    /** The presets that change the start layout: they stand in a group of their own that says so. */
    mixed?: StrainPreset[];
    /** The id of the preset that the strain holds now. */
    current?: string | undefined;
    /** One more entry at the end, without a preset. */
    copy?: { name: string; see: string } | undefined;
    /** Id of the text that describes the button. */
    describedby?: string | undefined;
    /** Between the button and the list. */
    intro?: Snippet<[open: boolean]>;
    onpick: (id?: string) => void;
  }
  let { id, title, value, label, presets, mixed = [], current, copy, describedby, intro, onpick }: Props = $props();

  let open = $state(false);
  let toggle = $state<HTMLButtonElement>();

  /** The list goes with the entry that has the focus: the focus returns to its button. */
  function close() {
    open = false;
    toggle?.focus();
  }
  function pick(preset?: string) {
    onpick(preset);
    close();
  }
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return;
    e.stopPropagation();
    close();
  }
</script>

{#snippet entry(name: string, see: string, preset?: string)}
  <li>
    <button
      type="button"
      {onkeydown}
      aria-current={preset !== undefined && preset === current ? 'true' : undefined}
      onclick={() => {
        pick(preset);
      }}
    >
      <strong>{name}</strong>
      <span>{see}</span>
    </button>
  </li>
{/snippet}

<button
  bind:this={toggle}
  type="button"
  class={{ toggle: value !== undefined }}
  {id}
  aria-expanded={open}
  aria-controls="{id}s"
  aria-describedby={describedby}
  {onkeydown}
  onclick={() => (open = !open)}
>
  {#if value === undefined}
    {title}
  {:else}
    <span>{title}</span>
    <strong>{value}</strong>
  {/if}
</button>
{@render intro?.(open)}
{#if open}
  <div class="presets" id="{id}s" role="group" aria-label={label}>
    {#if presets.length}
      <ul>
        {#each presets as p (p.id)}{@render entry(p.name, p.see, p.id)}{/each}
      </ul>
    {/if}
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
{/if}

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
  ul + p {
    border-top: 1px solid var(--line);
  }
  p {
    margin: 0;
    padding: 8px 10px 2px;
    color: var(--muted);
    font-size: 12px;
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    margin: 8px 0 4px;
    text-align: left;
  }
  .toggle strong {
    flex: 1;
    font-weight: 500;
  }
  .toggle::after {
    content: '▾';
    color: var(--muted);
  }
  .toggle[aria-expanded='true']::after {
    content: '▴';
  }
  li button {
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
  li button:focus-visible {
    outline-offset: -2px;
  }
  li button[aria-current] {
    border-left-color: var(--accent);
    background: var(--control);
  }
  li strong {
    display: block;
    font-weight: 500;
  }
  span {
    color: var(--muted);
  }
  li span {
    font-size: 12px;
  }
</style>
