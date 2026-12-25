<!-- A number of a film, by a field or by a slider. -->
<script lang="ts">
  interface Props {
    id: string;
    label: string;
    limits: { min: number; max: number };
    unit?: string;
    value: number;
  }
  let { id, label, limits, unit = '', value = $bindable() }: Props = $props();

  function commit(ev: Event & { currentTarget: HTMLInputElement }) {
    const v = ev.currentTarget.valueAsNumber;
    value = Number.isFinite(v) ? Math.min(limits.max, Math.max(limits.min, Math.round(v))) : limits.min;
    ev.currentTarget.value = String(value);
  }
</script>

<div class="field">
  <div class="head">
    <label for="film-{id}">{label}</label>
    <input type="number" aria-label="{label} value" min={limits.min} max={limits.max} {value} onchange={commit} />
    {#if unit}<span class="unit">{unit}</span>{/if}
  </div>
  <input id="film-{id}" type="range" min={limits.min} max={limits.max} bind:value />
</div>
