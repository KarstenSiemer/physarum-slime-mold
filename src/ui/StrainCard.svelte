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
  let listOpen = $state(false);
  let toggle = $state<HTMLButtonElement>();

  /** The list goes with the entry that has the focus: the focus returns to its button. */
  function closeList() {
    listOpen = false;
    toggle?.focus();
  }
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
    <button
      bind:this={toggle}
      type="button"
      class="preset"
      id="s{index}-preset"
      aria-expanded={listOpen}
      aria-controls="s{index}-presets"
      aria-describedby={preset ? `s${index}-see` : undefined}
      onclick={() => (listOpen = !listOpen)}
    >
      <span>Preset</span>
      <strong>{preset?.name ?? 'Own settings'}</strong>
    </button>
    {#if preset}
      <p class="helptext" id="s{index}-see">{preset.see} <cite>{preset.source}</cite></p>
    {/if}
    {#if listOpen}
      <PresetList
        id="s{index}-presets"
        label="Presets for strain {letter(index)}"
        {presets}
        {mixed}
        current={preset?.id}
        onpick={(id?: string) => {
          if (id !== undefined) onpreset(id);
          closeList();
        }}
        onclose={closeList}
      />
    {/if}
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
  .preset {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    margin: 8px 0 4px;
    text-align: left;
  }
  .preset span {
    color: var(--muted);
  }
  .preset strong {
    flex: 1;
    font-weight: 500;
  }
  .preset::after {
    content: '▾';
    color: var(--muted);
  }
  .preset[aria-expanded='true']::after {
    content: '▴';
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
