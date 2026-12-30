<!-- The length of a film, in minutes and seconds (ADR 0140). -->
<script lang="ts">
  import { LENGTH } from './state.svelte';

  let { value = $bindable() }: { value: number } = $props();
  const id = $props.id();
  const minutes = $derived(Math.floor(value / 60));

  /** Seconds beyond a minute count as minutes: 90 seconds are 1 min 30 s. */
  function commit(ev: Event & { currentTarget: HTMLInputElement }, unit: 1 | 60) {
    const field = ev.currentTarget;
    const n = Number.isFinite(field.valueAsNumber) ? Math.max(0, Math.round(field.valueAsNumber)) : 0;
    const all = unit === 60 ? n * 60 + (value % 60) : minutes * 60 + n;
    value = Math.min(LENGTH.max, Math.max(LENGTH.min, all));
    field.value = String(unit === 60 ? minutes : value % 60);
  }
</script>

<div class="field" role="group" aria-labelledby={id}>
  <div class="head">
    <span class="grow" {id}>Length</span>
    <input
      type="number"
      aria-label="Length in minutes"
      min="0"
      max={LENGTH.max / 60}
      value={minutes}
      onchange={(ev) => {
        commit(ev, 60);
      }}
    />
    <span class="unit">min</span>
    <input
      type="number"
      aria-label="Seconds of the length"
      min="0"
      value={value % 60}
      onchange={(ev) => {
        commit(ev, 1);
      }}
    />
    <span class="unit">s</span>
  </div>
</div>
