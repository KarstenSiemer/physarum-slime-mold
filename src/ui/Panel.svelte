<script lang="ts">
  import { tick } from 'svelte';
  import { netOn } from '../engine/net';
  import { slimeSteps } from '../engine/slime';
  import {
    BOUNDARIES,
    capacityOf,
    collisionsHelp,
    coveredFoodHelp,
    decayForReach,
    flowEdgesHelp,
    flowHelp,
    lightShutsHelp,
    globalSpec,
    repellentSpec,
    growthHelp,
    JOINED_MODEL,
    LAYOUTS,
    MAX_STRAINS,
    modelHelp,
    offJoined,
    RESOLUTIONS,
    RULE_SET_NAME,
    ruleSet,
    sameLattice,
    scentReach,
    scentReachSpec,
    sharesCells,
    frontViewHelp,
    slimeViewHelp,
    snap,
    STEP_ORDERS,
    stepOrderHelp,
    GEL_COLORS,
    STYLES,
    territoryHelp,
    tubeViewHelp,
    type Lattice,
    type RuleSet,
    type Spec,
    type Strain,
  } from '../model/params';
  import {
    figureLattice,
    GROUPS,
    latticeLostNotice,
    latticeNotice,
    latticeOrigin,
    latticeText,
    PRESETS,
    presetById,
  } from '../model/presets';
  import { letter, list } from '../model/scene';
  import { grows, needsMixed, presetOf, presetsFor, rulesRest } from '../model/strain-presets';
  import Bench from './bench/Bench.svelte';
  import Matrix from './Matrix.svelte';
  import PresetList from './PresetList.svelte';
  import { RAILS_ATTRIBUTION } from './rails';
  import SceneCard from './SceneCard.svelte';
  import Section from './Section.svelte';
  import Slider from './Slider.svelte';
  import {
    addStrain,
    app,
    clearEnvironment,
    clearLabel,
    getEngine,
    latticeLeft,
    LAYOUT_LABEL,
    latticeValue,
    loadPreset,
    pickGrid,
    pickPreset,
    removeStrain,
    sceneNow,
    setFullPower,
    setModel,
    setFlow,
    setRule,
    setRules,
    useSceneLattice,
  } from './state.svelte';
  import StrainCard from './StrainCard.svelte';

  const s = $derived(app.settings);
  /** The choice of the model decides which settings the panel offers (ADR 0138): Jones only his own (ADR 0022). */
  const choice = $derived(ruleSet(s));
  const jones = $derived(choice === 'jones');
  /** Slime mold fixes its rules: the panel has sliders for its values and no switch for a rule (JOINED_MODEL). */
  const joined = $derived(choice === 'joined');
  /** Extended has every rule as a switch, but for Growth on the trail: that one makes the choice Slime mold. */
  const extended = $derived(choice === 'extended');
  /** The rules that a link holds in another way than Slime mold fixes them. The panel shows no control for them. */
  const off = $derived(offJoined(s));
  /** The scene's lattice while the grid is another one: the panel says why the result differs (ADR 0026). */
  const left = $derived(latticeLeft());
  /** The scene's lattice that this device could not hold, while it runs on another grid (ADR 0026). */
  const lost = $derived(
    app.lostLattice &&
      (!s.lattice || sameLattice(s.lattice, app.sceneBase?.lattice ?? null)) &&
      sameLattice(app.lostLattice, sceneNow()?.settings().lattice ?? null)
      ? app.lostLattice
      : undefined,
  );
  /** The lattice of the scene is that of a figure of Jones 2010: only then the texts about the grid name the paper. */
  const figure = $derived(figureLattice(presetById(app.scene)));
  /** The scene has the real rail network to draw over it (Preset.rails): only then the panel offers it. */
  const hasRails = $derived(presetById(app.scene)?.rails !== undefined);
  const railsOpacity: Spec = {
    label: 'Opacity of the rails',
    help: 'How strongly the real rail network shows over the simulation: 0 hides it, 1 draws it solid. Only the view changes.',
    min: 0,
    max: 1,
    step: 0.05,
  };
  let powerHelp = $state(false);
  let gridSelect = $state<HTMLSelectElement>();
  let modelSelect = $state<HTMLSelectElement>();

  // The button removes itself with the hint: the focus goes to the grid choice it changed, not to the page.
  async function useLattice() {
    useSceneLattice();
    await tick();
    gridSelect?.focus();
  }
  /** The lattices the grid choice offers: the one that runs and the scene's own. */
  const lattices = $derived(
    [s.lattice, app.sceneBase?.lattice ?? null].filter(
      (l, i, all): l is Lattice => l !== null && all.findIndex((m) => sameLattice(m, l)) === i,
    ),
  );

  const BOUNDARY_LABEL: Record<(typeof BOUNDARIES)[number], string> = {
    wrap: 'Wrap around (no edges)',
    box: 'Closed box',
    dish: 'Petri dish',
  };
  /** In the order of the choice: the model for new work comes first. */
  const MODEL_CHOICE: [RuleSet, string][] = [
    ['joined', 'this app’s own model'],
    ['extended', 'rules as switches'],
    ['jones', 'only Jones’ published rules'],
  ];
  const GEL_COLOR_LABEL: Record<(typeof GEL_COLORS)[number], string> = {
    mild: 'Mild: thin gel a little pale',
    strong: 'Strong: thin gel nearly white',
  };
  const STYLE_LABEL: Record<(typeof STYLES)[number], string> = {
    glow: 'Glow',
    gel: 'Gel relief',
    paper: 'Paper (like the article)',
    agents: 'Agents only',
  };

  /** The presets of ADR 0118 for strain `i`, or for a new one; apart from the others those that change the start. */
  function offered(i?: number) {
    const all = presetsFor(s, i);
    const alone = i !== undefined && s.strains.length < 2;
    return { presets: all.filter((p) => !needsMixed(p, s, alone)), mixed: all.filter((p) => needsMixed(p, s, alone)) };
  }

  /** For the list of Add strain: strains that are set for shared cells spoil the picture of every preset (ADR 0118). */
  const restingHint = $derived.by(() => {
    const names = s.strains.flatMap((_, i) => (rulesRest(s, i) ? [letter(i)] : []));
    if (names.length === 0) return '';
    return names.length === 1
      ? `Strain ${list(names)} is set for shared cells and makes only grains here: first pick a preset on its card.`
      : `Strains ${list(names)} are set for shared cells and make only grains here: first pick presets on their cards.`;
  });

  /** The new strain gets the focus: with the fourth strain the button and its list go. */
  async function add(id?: string) {
    const n = s.strains.length;
    addStrain(id);
    await tick();
    document.getElementById(`s${String(n)}-preset`)?.focus();
  }

  let ruleHelp = $state(false);
  let modelHelpOpen = $state(false);
  let orderHelpOpen = $state(false);
  const ORDER_LABEL: Record<(typeof STEP_ORDERS)[number], string> = {
    'move-first': 'Move first (Jones 2010)',
    'sense-first': 'Sense first (Jones 2011, Fogleman)',
  };
  let coveredHelp = $state(false);
  let growthHelpOpen = $state(false);
  let flowHelpOpen = $state(false);
  let edgesHelpOpen = $state(false);
  let shutsHelpOpen = $state(false);
  let territoryHelpOpen = $state(false);
  let tubeHelpOpen = $state(false);
  let slimeHelpOpen = $state(false);
  let frontHelpOpen = $state(false);
  /** The model has slime (ADR 0055): the extended model with a Slime life time above 0. */
  const slimy = $derived(slimeSteps(s) > 0);
  /** Growth and shrinkage need one agent per cell: their window counts assume it (ADR 0025). */
  const canGrow = $derived(app.canCollide && s.collisions);
  /**
   * The rules of the growth front run (engine/territory.ts territoryOn(), ADR 0068): their switch, with the flow and
   * growth, which needs the rule of one agent per cell.
   */
  const rules = $derived(s.flow && s.growth && canGrow && s.territory);
  /** The most Capacity can be: one agent per cell with the rule (capacityOf()). */
  const capacityMax = $derived(s.collisions ? 1 : globalSpec.capacity.max);
  /**
   * Growth is on, but every agent the simulation holds lives, so no agent can divide (ADR 0025): from the alive count
   * of the current run (app.stats), as deadLeft() reads it.
   */
  const noRoom = $derived.by(() => {
    const e = getEngine();
    if (!s.growth || !canGrow || app.stats.run !== e?.restarts) return false;
    return app.stats.alive.reduce((a, b) => a + b, 0) >= e.sim.agents;
  });
  /** The Capacity that the hint offers: room for an agent in every cell (growth runs only with the rule). */
  const roomy = $derived(capacityMax);
  // The button goes with the hint: the focus goes to the choice of the model above it.
  async function fixRules() {
    Object.assign(s, JOINED_MODEL.fixed);
    await tick();
    modelSelect?.focus();
  }
  // The button removes itself at once: the focus goes to the Capacity it changed, not to the page.
  async function raiseCapacity() {
    s.capacity = roomy;
    await tick();
    document.getElementById('capacity')?.focus();
  }
</script>

<aside class="panel" aria-label="Simulation settings">
  <!-- The two settings that matter most come first (ADR 0125). -->
  <div class="first">
    <label class="field">
      <span>Style</span>
      <select bind:value={s.style}>
        {#each STYLES as st (st)}<option value={st}>{STYLE_LABEL[st]}</option>{/each}
      </select>
    </label>
    <Slider spec={globalSpec.speed} bind:value={s.speed} id="speed" />
  </div>

  <Section title="Scene" bind:open={app.sceneSection}>
    <label class="field">
      <span>Preset</span>
      <select
        value={app.scene}
        onchange={(e) => {
          loadPreset(e.currentTarget.value);
        }}
      >
        {#if !app.scene}<option value="" disabled>Choose a preset…</option>{/if}
        {#each GROUPS as g (g.id)}
          <optgroup label={g.label}>
            {#each PRESETS.filter((p) => p.group === g.id) as p (p.id)}
              <option value={p.id}>{p.name}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </label>
    <button type="button" class="all" onclick={() => (app.scenes = true)}>All scenes with pictures</button>
    <SceneCard />
    {#if hasRails}
      <div class="check">
        <label>
          <input type="checkbox" bind:checked={app.rails} />
          <span>Show the real rail network</span>
        </label>
      </div>
      <Slider spec={railsOpacity} bind:value={app.railsOpacity} id="rails-opacity" />
      <p class="helptext">{RAILS_ATTRIBUTION}</p>
    {/if}
    <label class="field">
      <span>Start layout</span>
      <select bind:value={s.layout}>
        {#each LAYOUTS as l (l)}<option value={l}>{LAYOUT_LABEL[l]}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Edges</span>
      <select bind:value={s.boundary}>
        {#each BOUNDARIES as b (b)}<option value={b}>{BOUNDARY_LABEL[b]}</option>{/each}
      </select>
    </label>
    <Slider spec={globalSpec.density} bind:value={s.density} id="density" live={false} />
    <label class="field">
      <span>Grid</span>
      <select
        bind:this={gridSelect}
        value={s.lattice ? latticeValue(s.lattice) : String(s.resolution)}
        aria-describedby={left || lost ? 'lattice-help' : undefined}
        onchange={(e) => {
          pickGrid(e.currentTarget.value);
        }}
      >
        {#each lattices as l (latticeValue(l))}
          <option value={latticeValue(l)}>
            {latticeText(l)}{sameLattice(l, app.sceneBase?.lattice ?? null) ? latticeOrigin(figure) : ''}
          </option>
        {/each}
        {#each RESOLUTIONS as r (r)}<option value={String(r)}>{r} cells on the long side</option>{/each}
      </select>
    </label>
    {#if left}
      <div class="lattice" id="lattice-help">
        <p class="helptext">{latticeNotice(app.lostLattice ?? left, s, figure)}</p>
        <button type="button" class="action" onclick={useLattice}>Use {latticeText(left)}</button>
      </div>
    {:else if lost}
      <p class="helptext" id="lattice-help">{latticeLostNotice(lost, s, figure)}</p>
    {/if}
    <div class="check">
      <label>
        <input
          type="checkbox"
          checked={app.fullPower}
          aria-describedby={powerHelp ? 'power-help' : undefined}
          onchange={(e) => {
            setFullPower(e.currentTarget.checked);
          }}
        />
        <span>Full power</span>
      </label>
      <button
        class="help"
        type="button"
        aria-expanded={powerHelp}
        aria-controls="power-help"
        aria-label="About Full power"
        onclick={() => (powerHelp = !powerHelp)}
      >
        ?
      </button>
    </div>
    {#if powerHelp}
      <p class="helptext" id="power-help">
        For a computer with a strong graphics card, such as an RTX 4080. The app may use up to 4 GB of memory in place
        of 1, so finer grids and more agents fit. Try Closed rim, then Video, New run, sharpest in 4K: 10 million
        agents. The Nebula then starts with 7.5 million, but not on a phone or tablet. Best with the scenes under Looks.
        Scenes with flow get very slow on a large grid, and a weak graphics card can stop. The app never lowers the grid
        for speed: the run gets slower. If the memory does not suffice, the grid still gets smaller, and a notice says
        so. This browser keeps the switch. A link does not hold it.
      </p>
    {/if}
    <Bench />
    <div class="check">
      <label class="field model">
        <span>{modelHelp.label}</span>
        <select
          bind:this={modelSelect}
          value={choice}
          aria-describedby={modelHelpOpen ? 'model-help' : undefined}
          onchange={(e) => {
            setModel(e.currentTarget.value as RuleSet);
          }}
        >
          {#each MODEL_CHOICE as [m, what] (m)}
            <option value={m} disabled={m === 'jones' && !app.canCollide}>{RULE_SET_NAME[m]} ({what})</option>
          {/each}
        </select>
      </label>
      <button
        class="help"
        type="button"
        aria-expanded={modelHelpOpen}
        aria-controls="model-help"
        aria-label="About {modelHelp.label}"
        onclick={() => (modelHelpOpen = !modelHelpOpen)}
      >
        ?
      </button>
    </div>
    {#if modelHelpOpen}
      <p class="helptext" id="model-help">{modelHelp.help} <cite>{modelHelp.ref}</cite></p>
    {/if}
    {#if off.length}
      <p class="hint">
        Some rules differ from those of Slime mold here: {list(off)}. The panel has no control for them under Slime
        mold.
        <button type="button" class="action" onclick={fixRules}>Use the rules of Slime mold</button>
      </p>
    {/if}
    {#if extended}
      <div class="check">
        <label>
          <input
            type="checkbox"
            checked={s.collisions && app.canCollide}
            disabled={!app.canCollide}
            aria-describedby={ruleHelp ? 'rule-help' : undefined}
            onchange={(e) => {
              setRule(e.currentTarget.checked);
            }}
          />
          <span>One agent per cell (Jones 2010){app.canCollide ? '' : ': not available here'}</span>
        </label>
        <button
          class="help"
          type="button"
          aria-expanded={ruleHelp}
          aria-controls="rule-help"
          aria-label="About {collisionsHelp.label}"
          onclick={() => (ruleHelp = !ruleHelp)}
        >
          ?
        </button>
      </div>
      {#if ruleHelp}
        <p class="helptext" id="rule-help">
          {collisionsHelp.help}
          {#if !app.canCollide}Not available in this browser: it lacks the GPU feature EXT_float_blend.{/if}
          <cite>{collisionsHelp.ref}</cite>
        </p>
      {/if}
    {/if}
    {#if !joined}
      <!-- The order of a step, in Extended and in Jones: each scene sets its own (ADR 0027). -->
      <div class="check">
        <label class="field model">
          <span>{stepOrderHelp.label}</span>
          <select bind:value={s.stepOrder} aria-describedby={orderHelpOpen ? 'order-help' : undefined}>
            {#each STEP_ORDERS as o (o)}
              <option value={o}>{ORDER_LABEL[o]}</option>
            {/each}
          </select>
        </label>
        <button
          class="help"
          type="button"
          aria-expanded={orderHelpOpen}
          aria-controls="order-help"
          aria-label="About {stepOrderHelp.label}"
          onclick={() => (orderHelpOpen = !orderHelpOpen)}
        >
          ?
        </button>
      </div>
      {#if orderHelpOpen}
        <p class="helptext" id="order-help">{stepOrderHelp.help} <cite>{stepOrderHelp.ref}</cite></p>
      {/if}
    {/if}
    {#if !jones}
      <!-- What Jones does not have, where the choice of the model is. -->
      <Slider spec={globalSpec.scentDecay} bind:value={s.scentDecay} id="scent" />
      <!-- Scent decay in cells (ADR 0036): no setting of its own. Without diffusion the scent does not spread. -->
      {#if s.diffusion > 0}
        <Slider
          spec={scentReachSpec(s.diffusion)}
          bind:value={
            () => scentReach(s.scentDecay, s.diffusion),
            (reach: number) => (s.scentDecay = snap(decayForReach(reach, s.diffusion), globalSpec.scentDecay))
          }
          id="scent-reach"
        />
      {/if}
      {#if extended}
        <Slider spec={globalSpec.trailSaturation} bind:value={s.trailSaturation} id="saturation" />
      {/if}
    {/if}
  </Section>

  <Section title="Strains" open>
    {#each s.strains as strain, i (i)}
      <StrainCard
        bind:strain={() => strain, (v: Strain) => (s.strains[i] = v)}
        index={i}
        removable={s.strains.length > 1}
        {jones}
        shares={sharesCells(s)}
        {...offered(i)}
        preset={presetOf(s, i)}
        onpreset={(id: string) => {
          pickPreset(i, id);
        }}
        onremove={() => {
          removeStrain(i);
        }}
      />
    {/each}
    {#if !jones && s.strains.length < MAX_STRAINS}
      <PresetList
        id="add-preset"
        title="Add strain"
        label="Presets for the new strain"
        {...offered()}
        copy={{ name: 'Copy of strain A', see: 'The same numbers in another color. It brings no agents of its own.' }}
        onpick={add}
      >
        {#snippet intro(open)}
          {#if open}
            <p class="helptext adding">
              {joined
                ? 'Two strains break into fine threads where they meet. There are no presets for this model yet.'
                : grows(s)
                  ? 'Only the presets that grow well in a scene with growth.'
                  : 'A preset brings its own agents, so a step can take longer.'}
              The run starts again.
              {restingHint}
            </p>
          {/if}
        {/snippet}
      </PresetList>
    {/if}
  </Section>

  {#if s.strains.length > 1}
    <Section title="Interactions" open>
      <Matrix bind:strains={s.strains} />
    </Section>
  {/if}

  <Section title="Environment">
    {#if extended}
      <Slider spec={globalSpec.diffusion} bind:value={s.diffusion} id="diffusion" />
    {:else if jones}
      <!-- The window of the one mean of the Jones model (ADR 0046); the extended model has passes of 3 × 3. -->
      <Slider spec={globalSpec.meanWindow} bind:value={s.meanWindow} id="mean-window" />
    {/if}
    <Slider spec={globalSpec.foodStrength} bind:value={s.foodStrength} id="food" />
    <!-- The Jones model reads drawn light as a repellent source of its trail map, and names it so (ADR 0044). -->
    <Slider spec={jones ? repellentSpec : globalSpec.lightStrength} bind:value={s.lightStrength} id="light" />
    {#if !jones}
      <!-- A lit cell as a closed door, a rule that Jones does not have (ADR 0132). It acts at the next step. -->
      <div class="check">
        <label>
          <input
            type="checkbox"
            bind:checked={s.lightShuts}
            aria-describedby={shutsHelpOpen ? 'shuts-help' : undefined}
          />
          <span>{lightShutsHelp.label}</span>
        </label>
        <button
          class="help"
          type="button"
          aria-expanded={shutsHelpOpen}
          aria-controls="shuts-help"
          aria-label="About {lightShutsHelp.label}"
          onclick={() => (shutsHelpOpen = !shutsHelpOpen)}
        >
          ?
        </button>
      </div>
      {#if shutsHelpOpen}
        <p class="helptext" id="shuts-help">{lightShutsHelp.help} <cite>{lightShutsHelp.ref}</cite></p>
      {/if}
    {/if}
    <!-- The strength of the poles of the Electrode tool, in both models (ADR 0047). -->
    <Slider spec={globalSpec.electrodeStrength} bind:value={s.electrodeStrength} id="electrode" />
    {#if !joined}
      <div class="check">
        <label>
          <input
            type="checkbox"
            bind:checked={s.coveredFood}
            aria-describedby={coveredHelp ? 'covered-help' : undefined}
          />
          <span>{coveredFoodHelp.label}</span>
        </label>
        <button
          class="help"
          type="button"
          aria-expanded={coveredHelp}
          aria-controls="covered-help"
          aria-label="About {coveredFoodHelp.label}"
          onclick={() => (coveredHelp = !coveredHelp)}
        >
          ?
        </button>
      </div>
      {#if coveredHelp}
        <p class="helptext" id="covered-help">{coveredFoodHelp.help} <cite>{coveredFoodHelp.ref}</cite></p>
      {/if}
      {#if s.coveredFood}
        <Slider spec={globalSpec.coveredFoodFactor} bind:value={s.coveredFoodFactor} id="covered-factor" />
      {/if}
      <Slider spec={globalSpec.shrink} bind:value={s.shrink} id="shrink" />
    {/if}
    <button type="button" onclick={clearEnvironment}>{clearLabel(s)}</button>
  </Section>

  <Section title="Growth">
    {#if joined}
      <!-- The growth of the joined rules (ADR 0133). At 0 it is another model, so the slider ends above it. -->
      <Slider
        spec={{ ...globalSpec.trailGrowth, min: globalSpec.trailGrowth.step }}
        bind:value={s.trailGrowth}
        id="trail-growth"
      />
      <Slider spec={globalSpec.lightGrowth} bind:value={s.lightGrowth} id="light-growth" />
    {:else}
      <div class="check">
        <label>
          <input
            type="checkbox"
            checked={s.growth && canGrow}
            disabled={!canGrow}
            aria-describedby={growthHelpOpen ? 'growth-help' : undefined}
            onchange={(e) => {
              s.growth = e.currentTarget.checked;
            }}
          />
          <span>
            {growthHelp.label} (Jones 2011){app.canCollide
              ? s.collisions
                ? ''
                : ': needs one agent per cell'
              : ': not available here'}
          </span>
        </label>
        <button
          class="help"
          type="button"
          aria-expanded={growthHelpOpen}
          aria-controls="growth-help"
          aria-label="About {growthHelp.label}"
          onclick={() => (growthHelpOpen = !growthHelpOpen)}
        >
          ?
        </button>
      </div>
      {#if growthHelpOpen}
        <p class="helptext" id="growth-help">{growthHelp.help} <cite>{growthHelp.ref}</cite></p>
      {/if}
      {#if s.growth && canGrow}
        {#if s.growthEvery === 0 && s.shrinkEvery === 0}
          <p class="hint">Both tests are off, so growth and shrinkage do nothing.</p>
        {/if}
        {#if noRoom}
          <p class="hint">
            Growth has no room: every agent that the simulation holds is alive, and a child needs a dead agent.
            {#if roomy > capacityOf(s)}
              Raise Capacity to make room. This restarts the scene.
              <button type="button" class="action" onclick={raiseCapacity}>Set Capacity to {roomy}</button>
            {/if}
          </p>
        {/if}
        <Slider spec={globalSpec.growthEvery} bind:value={s.growthEvery} id="growth-every" />
        <Slider spec={globalSpec.growthWindow} bind:value={s.growthWindow} id="growth-window" />
        <!-- Each minimum stays at most its maximum, and each maximum within its window (constrain()). -->
        <Slider spec={{ ...globalSpec.growthMin, max: s.growthMax }} bind:value={s.growthMin} id="growth-min" />
        <Slider
          spec={{ ...globalSpec.growthMax, min: Math.max(1, s.growthMin), max: s.growthWindow ** 2 }}
          bind:value={s.growthMax}
          id="growth-max"
        />
        <Slider spec={globalSpec.shrinkEvery} bind:value={s.shrinkEvery} id="shrink-every" />
        <Slider spec={globalSpec.shrinkWindow} bind:value={s.shrinkWindow} id="shrink-window" />
        <Slider spec={{ ...globalSpec.shrinkMin, max: s.shrinkMax }} bind:value={s.shrinkMin} id="shrink-min" />
        <Slider
          spec={{ ...globalSpec.shrinkMax, min: Math.max(1, s.shrinkMin), max: s.shrinkWindow ** 2 }}
          bind:value={s.shrinkMax}
          id="shrink-max"
        />
        {#if extended}
          <Slider spec={globalSpec.lightGrowth} bind:value={s.lightGrowth} id="light-growth" />
        {/if}
      {/if}
    {/if}
    <!-- Capacity is at least Agents per cell and at most 1 with the rule: the slider shows what the simulation holds
    (capacityOf()). A value at or below Agents per cell stores 0, as many as Agents per cell. -->
    <Slider
      spec={{ ...globalSpec.capacity, max: capacityMax }}
      bind:value={() => capacityOf(s), (v: number) => (s.capacity = v <= s.density ? 0 : v)}
      id="capacity"
      live={false}
    />
  </Section>

  {#if !jones}
    <!-- Jones has no flow in the tubes (ADR 0029). In Slime mold it always runs. -->
    <Section title="Flow">
      {#if extended}
        <div class="check">
          <label>
            <input
              type="checkbox"
              checked={s.flow}
              aria-describedby={flowHelpOpen ? 'flow-help' : undefined}
              onchange={(e) => {
                setFlow(e.currentTarget.checked);
              }}
            />
            <span>{flowHelp.label}</span>
          </label>
          <button
            class="help"
            type="button"
            aria-expanded={flowHelpOpen}
            aria-controls="flow-help"
            aria-label="About {flowHelp.label}"
            onclick={() => (flowHelpOpen = !flowHelpOpen)}
          >
            ?
          </button>
        </div>
        {#if flowHelpOpen}
          <p class="helptext" id="flow-help">{flowHelp.help} <cite>{flowHelp.ref}</cite></p>
        {/if}
      {/if}
      {#if s.flow}
        <Slider spec={globalSpec.flowStrength} bind:value={s.flowStrength} id="flow-strength" />
        {#if extended}
          <!-- The neighbours and the base conductance of the flow act in every scene with the flow (ADR 0086); a change
          acts at the next step. -->
          <div class="check">
            <label>
              <input
                type="checkbox"
                checked={s.flowEdges === 8}
                aria-describedby={edgesHelpOpen ? 'edges-help' : undefined}
                onchange={(e) => {
                  s.flowEdges = e.currentTarget.checked ? 8 : 4;
                }}
              />
              <span>{flowEdgesHelp.label}</span>
            </label>
            <button
              class="help"
              type="button"
              aria-expanded={edgesHelpOpen}
              aria-controls="edges-help"
              aria-label="About {flowEdgesHelp.label}"
              onclick={() => (edgesHelpOpen = !edgesHelpOpen)}
            >
              ?
            </button>
          </div>
          {#if edgesHelpOpen}
            <p class="helptext" id="edges-help">{flowEdgesHelp.help}</p>
          {/if}
          <Slider spec={globalSpec.flowBase} bind:value={s.flowBase} id="flow-base" />
          <Slider spec={globalSpec.flowFull} bind:value={s.flowFull} id="flow-full" />
        {/if}
        <!-- The supply from the foods (ADR 0132): plasm that no way of plasm joins to a food starves. Slime mold needs it, so
        its slider ends above 0 (ADR 0143). -->
        <Slider
          spec={joined ? { ...globalSpec.supplyReach, min: globalSpec.supplyReach.step } : globalSpec.supplyReach}
          bind:value={s.supplyReach}
          id="supply-reach"
        />
        <!-- The rules of the growth front run only with growth, and so with one agent per cell, and the flow
        (territoryOn(), ADR 0068); a switch restarts the scene. Their drift and their flux to the front act only with
        them (ADR 0070, ADR 0086). Their switch on also sets the levers of the Crown of veins (setRules(),
        ADR 0098). -->
        {#if s.growth && canGrow}
          <div class="check">
            <label>
              <input
                type="checkbox"
                checked={s.territory}
                aria-describedby={territoryHelpOpen ? 'territory-help' : undefined}
                onchange={(e) => {
                  setRules(e.currentTarget.checked);
                }}
              />
              <span>{territoryHelp.label}</span>
            </label>
            <button
              class="help"
              type="button"
              aria-expanded={territoryHelpOpen}
              aria-controls="territory-help"
              aria-label="About {territoryHelp.label}"
              onclick={() => (territoryHelpOpen = !territoryHelpOpen)}
            >
              ?
            </button>
          </div>
          {#if territoryHelpOpen}
            <p class="helptext" id="territory-help">{territoryHelp.help} <cite>{territoryHelp.ref}</cite></p>
          {/if}
          {#if s.territory}
            <Slider spec={globalSpec.drift} bind:value={s.drift} id="drift" />
            <Slider spec={globalSpec.frontFlux} bind:value={s.frontFlux} id="front-flux" />
          {/if}
        {/if}
        <!-- The picture of the tubes changes the view only (ADR 0034). -->
        <div class="check">
          <label>
            <input
              type="checkbox"
              bind:checked={s.showTubes}
              aria-describedby={tubeHelpOpen ? 'tube-help' : undefined}
            />
            <span>{tubeViewHelp.label}</span>
          </label>
          <button
            class="help"
            type="button"
            aria-expanded={tubeHelpOpen}
            aria-controls="tube-help"
            aria-label="About {tubeViewHelp.label}"
            onclick={() => (tubeHelpOpen = !tubeHelpOpen)}
          >
            ?
          </button>
        </div>
        {#if tubeHelpOpen}
          <p class="helptext" id="tube-help">{tubeViewHelp.help}</p>
        {/if}
      {/if}
    </Section>

    <!-- Jones has no slime (ADR 0055). It needs no flow, so it has a section of its own. -->
    <Section title="Slime">
      <!-- How long the slime stays where the colony was. At 0 the model has no slime, and the switch below goes. -->
      <Slider spec={globalSpec.slimeLife} bind:value={s.slimeLife} id="slime-life" />
      <!-- Slime that repels (ADR 0134) needs no other rule than the slime. -->
      {#if slimy}
        <Slider spec={globalSpec.slimeRepels} bind:value={s.slimeRepels} id="slime-repels" />
      {/if}
      <!-- The growth front avoids slime by a rule of its own (ADR 0088): its two settings show while the rules of the
      growth front run and the model has slime, and a line names the switch of the rules while they do not run. A change
      acts at the next step. -->
      {#if slimy && rules}
        <Slider spec={globalSpec.slimeWeight} bind:value={s.slimeWeight} id="slime-weight" />
        <Slider spec={globalSpec.freshReach} bind:value={s.freshReach} id="fresh-reach" />
      {:else if slimy && extended}
        <p class="hint">
          The weight of slime for the growth front needs the switch Rules of the growth front in the Flow section, which
          shows with Flow in the tubes and Growth and shrinkage.
        </p>
      {/if}
      {#if slimy}
        <!-- The film of the slime changes the view only (decision 8). -->
        <div class="check">
          <label>
            <input
              type="checkbox"
              bind:checked={s.showSlime}
              aria-describedby={slimeHelpOpen ? 'slime-help' : undefined}
            />
            <span>{slimeViewHelp.label}</span>
          </label>
          <button
            class="help"
            type="button"
            aria-expanded={slimeHelpOpen}
            aria-controls="slime-help"
            aria-label="About {slimeViewHelp.label}"
            onclick={() => (slimeHelpOpen = !slimeHelpOpen)}
          >
            ?
          </button>
        </div>
        {#if slimeHelpOpen}
          <p class="helptext" id="slime-help">{slimeViewHelp.help}</p>
        {/if}
        <!-- The skirt of the growth front changes the view only (ADR 0060). The front field is a part of the slime. -->
        {#if s.growth && s.collisions}
          <div class="check">
            <label>
              <input
                type="checkbox"
                bind:checked={s.showFront}
                aria-describedby={frontHelpOpen ? 'front-help' : undefined}
              />
              <span>{frontViewHelp.label}</span>
            </label>
            <button
              class="help"
              type="button"
              aria-expanded={frontHelpOpen}
              aria-controls="front-help"
              aria-label="About {frontViewHelp.label}"
              onclick={() => (frontHelpOpen = !frontHelpOpen)}
            >
              ?
            </button>
          </div>
          {#if frontHelpOpen}
            <p class="helptext" id="front-help">{frontViewHelp.help}</p>
          {/if}
        {/if}
      {/if}
    </Section>
  {/if}

  <Section title="Look">
    {#if s.style === 'gel' && !netOn(s)}
      <!-- How pale and how clear thin gel is against thick gel (ADR 0009). The whole net (ADR 0145) is always clear. -->
      <label class="field">
        <span>Gel color</span>
        <select bind:value={s.gelColor}>
          {#each GEL_COLORS as c (c)}<option value={c}>{GEL_COLOR_LABEL[c]}</option>{/each}
        </select>
      </label>
    {/if}
    <Slider spec={globalSpec.exposure} bind:value={s.exposure} id="exposure" />
    {#if s.style === 'glow'}
      <Slider spec={globalSpec.bloom} bind:value={s.bloom} id="bloom" />
    {/if}
    <!-- The looks of ADR 0113 and ADR 0116: display only. -->
    {#if s.style !== 'agents' && s.strains.length > 1}
      <Slider spec={globalSpec.balance} bind:value={s.balance} id="balance" />
    {/if}
    {#if s.style === 'gel'}
      <Slider spec={globalSpec.gelDepth} bind:value={s.gelDepth} id="gel-depth" />
      {#if !netOn(s)}<Slider spec={globalSpec.clearGel} bind:value={s.clearGel} id="clear-gel" />{/if}
      <Slider spec={globalSpec.relief} bind:value={s.relief} id="relief" />
    {/if}
    {#if s.style === 'gel' || s.style === 'glow'}
      <Slider spec={globalSpec.fineTraces} bind:value={s.fineTraces} id="fine-traces" />
    {/if}
  </Section>
</aside>

<style>
  .panel {
    overflow-y: auto;
    padding: 4px 14px 14px;
  }
  .first {
    padding: 6px 2px 8px;
  }
  .all {
    width: 100%;
    margin: 0 0 8px;
  }
  .field {
    display: grid;
    gap: 4px;
    margin: 6px 0 8px;
  }
  .field span,
  .check span {
    color: var(--fg);
  }
  .check {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 8px 0;
  }
  .check label {
    flex: 1;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .check label.model {
    display: grid;
    /* A long name in the choice does not push the button for help out of the panel. */
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    gap: 4px;
    margin: 0;
  }
  /* WCAG 2.2 target size (2.5.8): at least 24 × 24 px. */
  .help {
    flex: none;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 50%;
    font-size: 12px;
    line-height: 1;
  }
  .helptext {
    margin: -2px 0 8px;
    color: var(--muted);
    font-size: 12px;
  }
  .adding {
    margin: 6px 0 4px;
  }
  .hint {
    margin: 4px 0 8px;
    font-size: 12px;
    color: var(--fg);
  }
  .hint button {
    display: block;
    margin-top: 4px;
  }
  .lattice {
    margin: -2px 0 10px;
  }
  .lattice .helptext {
    margin: 0 0 6px;
  }
  /* An action, like Reload scene in the scene card. */
  .action {
    color: var(--accent);
    font-size: 13px;
  }
  cite {
    display: block;
    font-style: normal;
    color: var(--accent);
    opacity: 0.8;
  }
</style>
