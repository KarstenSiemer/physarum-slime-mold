<script lang="ts">
  import { strainSpec, type Strain, type StrainKey } from '../model/params';
  import { letter } from '../model/scene';
  import type { StrainPreset } from '../model/strain-presets';
  import PresetList from './PresetList.svelte';
  import SensorDiagram from './SensorDiagram.svelte';
  import Slider from './Slider.svelte';

  interface Props {
    strain: Strain;
    index: number;
    removable: boolean;
    /** The Jones model: food counts as the strain's own trail, and there is no light and no other strain (ADR 0022). */
    jones?: boolean;
    /** Agents share cells (sharesCells()): only then the rules of thick trail and of crowds act (SHARED_CELL_KEYS). */
    shares?: boolean;
    /** The presets that the strain can take (ADR 0118). None: the card offers no choice, as in the Jones model. */
    presets?: StrainPreset[];
    /** Those of them that change the start layout. */
    mixed?: StrainPreset[];
    /** The preset that the numbers of the strain are, if any. */
    preset?: StrainPreset | undefined;
    onpreset: (id: string) => void;
    onremove: () => void;
  }
  let {
    strain = $bindable(),
    index,
    removable,
    jones = false,
    shares = false,
    presets = [],
    mixed = [],
    preset,
    onpreset,
    onremove,
  }: Props = $props();

  const name = $derived(`Strain ${letter(index)}`);
  const MAIN: StrainKey[] = ['sensorAngle', 'sensorOffset', 'rotationAngle', 'stepSize', 'decay'];
  /** Thick trail and Look ahead act only on the two extras, so the card shows them only while one is above 0. */
  const THICK = $derived<StrainKey[]>(strain.sensorAdd > 0 || strain.stepAdd > 0 ? ['thickTrail', 'lookAhead'] : []);
  const SHARED = $derived<StrainKey[]>(shares ? ['crowdLimit', 'sensorAdd', 'stepAdd', ...THICK, 'stepNoise'] : []);
  const MORE = $derived<StrainKey[]>([
    'deposit',
    ...SHARED,
    'randomTurn',
    ...(jones ? [] : (['food', 'light'] as const)),
  ]);
  let more = $state(false);
</script>

<article class="card" aria-label={name} style:--c={strain.color}>
  <header>
    <input type="color" bind:value={strain.color} aria-label="{name} color" />
    <h3>{name}</h3>
    {#if removable}
      <button type="button" class="ghost" onclick={onremove} aria-label="Remove {name}">Remove</button>
    {/if}
  </header>
  {#if presets.length || mixed.length}
    <PresetList
      id="s{index}-preset"
      title="Preset"
      value={preset?.name ?? 'Own settings'}
      label="Presets for strain {letter(index)}"
      {presets}
      {mixed}
      current={preset?.id}
      describedby={preset ? `s${String(index)}-see` : undefined}
      onpick={(id?: string) => {
        if (id !== undefined) onpreset(id);
      }}
    >
      {#snippet intro()}
        {#if preset}
          <p class="helptext" id="s{index}-see">{preset.see} <cite>{preset.source}</cite></p>
        {/if}
      {/snippet}
    </PresetList>
  {/if}
  <SensorDiagram sa={strain.sensorAngle} so={strain.sensorOffset} ra={strain.rotationAngle} color={strain.color} />
  {#each MAIN as key (key)}
    <Slider spec={strainSpec[key]} bind:value={strain[key]} id="s{index}-{key}" />
  {/each}
  <button type="button" class="ghost more" aria-expanded={more} onclick={() => (more = !more)}>
    {more ? 'Fewer settings' : 'More settings'}
  </button>
  {#if more}
    {#each MORE as key (key)}
      <Slider spec={strainSpec[key]} bind:value={strain[key]} id="s{index}-{key}" />
    {/each}
    {#if !jones}
      <Slider spec={strainSpec.share} bind:value={strain.share} id="s{index}-share" live={false} />
    {/if}
  {/if}
</article>

<style>
  .card {
    border: 1px solid var(--line);
    border-left: 3px solid var(--c);
    border-radius: 10px;
    padding: 8px 10px;
    margin: 8px 0;
    background: rgba(255, 255, 255, 0.02);
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  h3 {
    flex: 1;
    margin: 0;
    font-size: 13px;
  }
  .more {
    margin-top: 2px;
  }
  .helptext {
    margin: 0 0 6px;
    color: var(--muted);
    font-size: 12px;
  }
  cite {
    display: block;
    font-style: normal;
    color: var(--accent);
    opacity: 0.8;
  }
</style>
