<!-- A number of a film, by a field or by a slider. -->
<script lang="ts">
  interface Props {
    label: string;
    limits: { min: number; max: number };
    unit?: string;
    value: number;
  }
  let { label, limits, unit = '', value = $bindable() }: Props = $props();
  /** Both cards can be on the page: the one of the Nebula lies over the other. */
  const id = $props.id();

  function commit(ev: Event & { currentTarget: HTMLInputElement }) {
    const v = ev.currentTarget.valueAsNumber;
    value = Number.isFinite(v) ? Math.min(limits.max, Math.max(limits.min, Math.round(v))) : limits.min;
    ev.currentTarget.value = String(value);
  }
</script>

<div class="field">
  <div class="head">
    <label for={id}>{label}</label>
    <input type="number" aria-label="{label} value" min={limits.min} max={limits.max} {value} onchange={commit} />
    {#if unit}<span class="unit">{unit}</span>{/if}
  </div>
  <input {id} type="range" min={limits.min} max={limits.max} bind:value />
</div>
