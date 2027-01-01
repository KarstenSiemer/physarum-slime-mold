<script lang="ts">
  import { tick } from 'svelte';
  import { flowOn } from '../engine/flow';
  import { joinedOn } from '../engine/joined';
  import { circuitOf } from '../model/circuits';
  import { RULE_SET_NAME, ruleSet } from '../model/params';
  import { figureLead, sourceKind, sourceText } from '../model/presets';
  import { letter, strainNumbers } from '../model/scene';
  import CircuitCard from './CircuitCard.svelte';
  import GateCard from './GateCard.svelte';
  import { app, loadPreset, openLearn, sceneChanged, sceneNote, sceneNow, type LearnTab } from './state.svelte';
  import { tip } from './tip';

  const scene = $derived(sceneNow());
  const changed = $derived(sceneChanged());
  const note = $derived(sceneNote());
  const model = $derived(ruleSet(app.settings));
  /**
   * The tests of growth and shrinkage that run (ADR 0025): none while growth is off or both intervals are 0. Where agents
   * share cells, the growth of the joined rules (ADR 0133).
   */
  const growthChip = $derived.by(() => {
    const s = app.settings;
    if (joinedOn(s)) return 'Growth on the trail';
    if (!s.growth || !s.collisions) return '';
    const [grow, shrink] = [s.growthEvery > 0, s.shrinkEvery > 0];
    return grow && shrink ? 'Growth and shrinkage' : grow ? 'Growth' : shrink ? 'Shrinkage by crowding' : '';
  });
  let sourceOpen = $state(false);
  let heading = $state<HTMLHeadingElement>();

  // Each strain keeps the role it had in the scene, also after an earlier strain was removed. The role of a single strain
  // names rules of the scene of today, so another version of the scene shows the numbers alone (ADR 0147).
  function role(i: number): string {
    const origin = app.strainOrigin[i] ?? -1;
    if (origin >= 0 && app.sceneVersion && scene?.strainRoles.length === 1) return '';
    return (origin >= 0 ? scene?.strainRoles[origin] : undefined) ?? 'Added strain';
  }

  // The button of the note removes itself, so the focus moves to the card's heading instead of the page.
  async function reload(id: string, version: typeof app.sceneVersion) {
    loadPreset(id, version);
    await tick();
    heading?.focus();
  }

  // Where "More in Learn" leads for each kind of source.
  const LEARN: Record<ReturnType<typeof sourceKind>, LearnTab> = {
    jones: 'The model',
    fogleman: 'About',
    nakagaki: 'Physarum',
    tero: 'Physarum',
    coarsening: 'The model',
    tsuda: 'Physarum',
    voronoi: 'The model',
    reid: 'Physarum',
    gates: 'About',
    app: 'Scenes',
  };
</script>

<section id="scene-card" class="card" aria-label="Scene">
  {#if scene}
    <header>
      <h3 bind:this={heading} tabindex="-1">{scene.name}</h3>
      {#if changed}<span class="tag">changed</span>{/if}
    </header>
    <p class="summary">{scene.summary}</p>
    {#if scene.gate}<GateCard />{/if}
    {#if scene.circuit}<CircuitCard circuit={circuitOf(scene.circuit)} />{/if}
    {#if scene.watch}
      <p class="watch"><strong>What to watch:</strong> {scene.watch}</p>
    {/if}
    {#if scene.figure}
      <!-- A link only: no figure has a licence that lets the app show it (ADR 0037). -->
      <p class="figure">
        {figureLead(scene)}:
        <a href={scene.figure.href} target="_blank" rel="noreferrer">
          {scene.figure.label}<span class="sr-only"> (opens in a new tab)</span>
        </a>, {scene.figure.note}.
      </p>
    {/if}
    {#if note}
      <p class="changed">
        <span>{note.text}</span>
        <button
          type="button"
          onclick={() => {
            void reload(scene.id, note.version);
          }}
        >
          {note.button}
        </button>
      </p>
    {/if}
    <details bind:open={app.sceneAbout}>
      <summary>About this scene</summary>
      <div class="chips">
        <button
          type="button"
          class="chip source"
          aria-expanded={sourceOpen}
          aria-controls="scene-source"
          {@attach tip('Where these settings come from')}
          onclick={() => (sourceOpen = !sourceOpen)}
        >
          {scene.source}
        </button>
        <!-- Slime mold and Jones fix what a cell holds: only Extended names it (ADR 0138). -->
        <span class="chip">Model: {RULE_SET_NAME[model]}</span>
        {#if model === 'extended' && app.settings.collisions}<span class="chip">One agent per cell</span>{/if}
        {#if growthChip}<span class="chip">{growthChip}</span>{/if}
        <!-- The flow in the tubes runs in the extended model only (ADR 0029). -->
        {#if flowOn(app.settings)}<span class="chip">Flow in the tubes</span>{/if}
      </div>
      {#if sourceOpen}
        <div class="source-text" id="scene-source">
          <p>{sourceText(scene)}</p>
          <button
            type="button"
            class="ghost"
            onclick={() => {
              openLearn(LEARN[sourceKind(scene)]);
            }}
          >
            More in Learn
          </button>
        </div>
      {/if}
      <p>{scene.about}</p>
      <ul class="strains" aria-label="Strains">
        {#each app.settings.strains as st, i (i)}
          <li>
            <span class="dot" style:--c={st.color} aria-hidden="true"></span>
            <span>
              <strong>{letter(i)}</strong>
              {role(i) && `${role(i)}: `}{strainNumbers(app.settings, i, scene.env)}.
            </span>
          </li>
        {/each}
      </ul>
      <h4>Why these settings</h4>
      <p>{scene.why}</p>
    </details>
  {:else}
    <!-- The address names the scene (docs/adr/0021): a link lands here when it names none, such as an older one, or
    when this app cannot read its drawing (url.ts decodeLink()). -->
    <p class="summary">
      These settings came from a link that names no scene this app can read, so there is no scene text. Choose a preset
      to load one.
    </p>
  {/if}
</section>

<style>
  .card {
    margin: 4px 0 10px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.03);
  }
  header {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: baseline;
  }
  h3 {
    margin: 0;
    font-size: 15px;
  }
  h4 {
    margin: 10px 0 2px;
    font-size: 13px;
  }
  .tag {
    color: var(--accent);
    font-size: 12px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 8px 0 6px;
  }
  .chip {
    min-height: 24px;
    padding: 2px 10px;
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--muted);
    font-size: 12px;
    line-height: 18px;
    background: transparent;
    overflow-wrap: anywhere;
  }
  .chip.source {
    color: var(--accent);
    text-decoration: underline dotted;
    text-underline-offset: 3px;
  }
  .source-text {
    margin: 0 0 8px;
    padding: 8px 10px;
    border-left: 2px solid var(--accent);
    background: rgba(255, 255, 255, 0.03);
    font-size: 12px;
  }
  .source-text p {
    margin: 0 0 4px;
  }
  .summary,
  .watch,
  .figure {
    margin: 6px 0;
  }
  .watch,
  .figure,
  details {
    color: var(--muted);
  }
  .figure a {
    color: var(--accent);
  }
  .changed {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    align-items: center;
    margin: 8px 0;
    color: var(--accent);
  }
  summary {
    cursor: pointer;
    min-height: 24px;
    padding: 4px 0;
    color: var(--fg);
  }
  details p {
    margin: 4px 0;
  }
  .strains {
    list-style: none;
    margin: 6px 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .strains li {
    display: flex;
    gap: 8px;
    align-items: baseline;
  }
  .strains strong {
    color: var(--fg);
  }
  .dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c);
  }
</style>
