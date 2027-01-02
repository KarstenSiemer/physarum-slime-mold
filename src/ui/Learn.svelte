<script lang="ts">
  import {
    collisionsHelp,
    coveredFoodHelp,
    flowEdgesHelp,
    flowHelp,
    lightShutsHelp,
    globalSpec,
    repellentSpec,
    scentReachSpec,
    growthHelp,
    modelHelp,
    stepOrderHelp,
    scentViewHelp,
    frontViewHelp,
    slimeViewHelp,
    strainSpec,
    territoryHelp,
    tubeViewHelp,
  } from '../model/params';
  import { figureLead, GROUPS, JONES_PDF, PRESETS } from '../model/presets';
  import { letter, strainNumbers } from '../model/scene';
  import { app, LEARN_TABS, loadPreset } from './state.svelte';

  let dialog: HTMLDialogElement;

  $effect(() => {
    if (app.learn && !dialog.open) dialog.showModal();
    if (!app.learn && dialog.open) dialog.close();
  });

  /** The browser says in a later task that the dialog is closed. It can be open again by then. */
  function closed() {
    if (!dialog.open) app.learn = false;
  }

  function run(id: string) {
    loadPreset(id);
    app.paused = false;
    app.learn = false;
  }

  // The switch Growth and shrinkage comes before its values and Capacity, as in the panel.
  const GROWTH_KEYS = new Set<string>([
    'growthEvery',
    'growthWindow',
    'growthMin',
    'growthMax',
    'shrinkEvery',
    'shrinkWindow',
    'shrinkMin',
    'shrinkMax',
    'capacity',
  ]);
  // The values below the switch Flow in the tubes, listed after it.
  const FLOW_KEYS = new Set<string>([
    'flowStrength',
    'flowBase',
    'flowFull',
    'supplyReach',
    'trailGrowth',
    'drift',
    'frontFlux',
  ]);
  const specs: { label: string; help: string; ref?: string }[] = [
    ...Object.values(strainSpec),
    // The values of the flow and of the rules of the growth front come after their switches, as in the panel.
    ...Object.entries(globalSpec)
      .filter(([k]) => !GROWTH_KEYS.has(k) && !FLOW_KEYS.has(k))
      .map(([, v]) => v),
    // Light strength under the name that the Jones model gives it (ADR 0044).
    repellentSpec,
    lightShutsHelp,
    scentReachSpec(),
    collisionsHelp,
    modelHelp,
    stepOrderHelp,
    coveredFoodHelp,
    growthHelp,
    ...Object.entries(globalSpec)
      .filter(([k]) => GROWTH_KEYS.has(k))
      .map(([, v]) => v),
    // The switch Flow in the tubes comes before its values, and the rules of the growth front after them, as in the
    // panel (ADR 0087).
    flowHelp,
    globalSpec.flowStrength,
    flowEdgesHelp,
    globalSpec.flowBase,
    globalSpec.flowFull,
    globalSpec.supplyReach,
    globalSpec.trailGrowth,
    territoryHelp,
    globalSpec.drift,
    globalSpec.frontFlux,
    // The view switches last: they change only the picture.
    tubeViewHelp,
    slimeViewHelp,
    frontViewHelp,
    scentViewHelp,
  ];

  // Each scene's strains with the numbers of its own settings (not the live ones).
  const sceneStrains = new Map(
    PRESETS.map((p) => {
      const s = p.settings();
      return [p.id, s.strains.map((st, i) => ({ color: st.color, text: strainNumbers(s, i, p.env) }))] as const;
    }),
  );
  let details = $state<Record<string, boolean>>({});

  function onTabKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = (LEARN_TABS.indexOf(app.learnTab) + step + LEARN_TABS.length) % LEARN_TABS.length;
    app.learnTab = LEARN_TABS[i] ?? app.learnTab;
    document.getElementById(`learn-tab-${i}`)?.focus();
  }
</script>

<dialog bind:this={dialog} oncancel={() => (app.learn = false)} onclose={closed} aria-labelledby="learn-title">
  <header>
    <h2 id="learn-title">Learn</h2>
    <button type="button" class="ghost" onclick={() => (app.learn = false)} aria-label="Close">Close</button>
  </header>
  <!-- Tabs pattern (WAI-ARIA APG): roving tabindex, arrow keys move between tabs. -->
  <div class="tabs" role="tablist" aria-label="Topics" tabindex="-1" onkeydown={onTabKey}>
    {#each LEARN_TABS as t, i (t)}
      <button
        type="button"
        role="tab"
        id="learn-tab-{i}"
        aria-selected={app.learnTab === t}
        aria-controls="learn-panel"
        tabindex={app.learnTab === t ? 0 : -1}
        onclick={() => (app.learnTab = t)}
      >
        {t}
      </button>
    {/each}
  </div>

  <div
    class="tabpanel"
    role="tabpanel"
    tabindex="0"
    id="learn-panel"
    aria-labelledby="learn-tab-{LEARN_TABS.indexOf(app.learnTab)}"
  >
    {#if app.learnTab === 'Physarum'}
      <p>
        <em>Physarum polycephalum</em>, the “many-headed slime”, is a slime mold. Its feeding stage is one giant cell
        with many nuclei: a yellow sheet that can grow larger than a hand. It has no brain and no nerves.
      </p>
      <p>
        Still, it finds food and connects food sources with an efficient network of tubes. Inside, the cell squeezes its
        liquid back and forth about every two minutes (shuttle streaming). Tubes that carry much flow grow thicker;
        tubes with little flow fade. In experiments it kept tubes on short ways through a maze (Nakagaki 2000) and built
        a network like the Tokyo rail system (Tero 2010). Jones’ model has no flow. The models Slime mold and Extended
        can have one: with Flow in the tubes, a tube that carries flow between foods stays, and the others starve. All
        scenes on Slime mold use it, and so do Tokyo with light, the Crown of veins and the map of Japan. In Rival
        networks and Tokyo, two networks, two strains each have a flow of their own.
      </p>
      <p>
        It moves toward food by chemotaxis: it follows chemical gradients. It avoids bright light: Tero and colleagues
        lit the mountains and lakes of their map, and it grew on the low ground (scene Tokyo with light). Dry or lit, it
        can turn into a dormant form, the sclerotium (Jones 2010, p. 142). After it has covered an area, it shrinks to a
        network of tubes between the food sources (Jones 2010, p. 147). In the simulation food never runs out. In the
        scenes Shrinking plasmodium, Shortest path and Steiner tree a full sheet thins to tubes between the foods. On
        Slime mold the flow does this. On Jones agents die off by chance (Random shrinkage), or a network of few agents
        contracts.
      </p>
      <p>
        A real plasmodium also grows: from one oat flake it spreads over the agar until it finds more food. Agents do
        not grow by themselves. On Slime mold new agents come to life on the trail of the colony. In Extended and Jones
        the switch Growth and shrinkage adds the rule of Jones’ later papers: agents divide at the thin edge of the
        colony and die where they crowd. In the scene Foraging maze a small colony on one food grows through a maze
        until it reaches the other food.
      </p>
    {:else if app.learnTab === 'The model'}
      <p>
        The model comes from a research paper: Jeff Jones, “Characteristics of Pattern Formation and Evolution in
        Approximations of Physarum Transport Networks”, <em>Artificial Life</em>, 2010. Jones worked at the Centre for
        Unconventional Computing of the University of the West of England in Bristol. This app calls the paper Jones
        2010.
      </p>
      <p>
        Jones showed that thousands of simple agents build networks like the slime mold’s without any plan: each agent
        only follows a chemical trail and adds to it. He mapped which settings give networks, sheets, spots or stripes,
        and showed how food turns a network into short paths between the food.
      </p>
      <p>
        Sage Jenson’s GPU version (2019) and Michael Fogleman’s version with several species (2020) build on the same
        rules, and this app draws on all three. A scene marked “Jones 2010, Fig. 4” uses the settings of figure 4 of the
        paper, on the grid of that figure: 200&nbsp;×&nbsp;200 cells.
      </p>
      <p>
        Like the paper, the app imitates the plasmodium with many tiny agents on a grid. Each agent stands for a bit of
        the cell. The agents leave a chemical trail and follow it. Every step has six parts. In Jones 2010 all agents
        move, then all agents sense, then the trail spreads. In his later papers and in Fogleman’s version all agents
        sense first, then move, then the trail spreads. The setting Step order chooses. Slime mold moves first, and a
        scene on Jones uses the order of its paper. The picture always shows the trail after it spread in the step.
      </p>
      <ol>
        <li>
          <strong>Move</strong> one step forward. In Jones’ original, only one agent may sit in each cell (the switch One
          agent per cell).
        </li>
        <li><strong>Deposit</strong> some trail after a successful move.</li>
        <li>
          <strong>Sense.</strong> Three sensors in front of the agent read the trail: front, front-left and front-right.
        </li>
        <li>
          <strong>Rotate.</strong> Front strongest: keep going. Front weakest: turn left or right at random. Otherwise: turn
          toward the stronger side.
        </li>
        <li>
          <strong>Diffuse:</strong> the trail spreads to the 8 neighbour cells (a 3 × 3 average). Trail that spreads past
          the edge of a dish or box is lost.
        </li>
        <li><strong>Decay:</strong> a fixed fraction of the trail disappears.</li>
      </ol>
      <p>
        No agent knows the network. The network appears because trails attract agents, and agents strengthen trails.
        With Jones’ settings, diffusion and decay alone do not keep it from collapsing into lines; his rule of one agent
        per cell does. A blocked agent turns to a random direction, and these turns start new branches (p. 135). Without
        the rule, agents pile up in the same cells and the network contracts into a few lines.
      </p>
      <p>
        Jones gives every length in cells: how far ahead the sensors are, how far an agent moves in a step, and how far
        one 3 × 3 average spreads the trail. So a pattern keeps its size in cells. A scene on the model Jones runs on
        the grid of its figure on every screen, with free space beside it. Around a grid with wrapping edges, its copies
        show dimmed. On another grid the same settings make more or fewer meshes, and the result is different from the
        paper. You can choose another grid under Scene → Grid. The panel then names Jones’ grid and has a button to go
        back to it. Other scenes have a grid of their own or use one shaped like your screen.
      </p>
      <p>
        The setting Model chooses the rules. <strong>Slime mold</strong> is this app’s own model of the organism, with
        one fixed set of rules: agents share cells, the colony grows on its trail, flow in the tubes decides which of
        them stay, and the colony turns away from its own slime. The growth on the trail is an invention of this app. It
        takes the arm of a Y-maze without slime first, and it joins new food. In the Foraging maze it often takes a
        detour, between many foods it keeps too many tubes, and the nets of two strains lie on each other.
        <strong>Extended</strong> has every other rule as a switch, to try things: Jones’ rules and the additions of
        this app. <strong>Jones</strong> has only the rules that Jeff Jones published. Most scenes that ask what the organism
        does start with Slime mold. The scenes with several strains, Tokyo with light, the Crown of veins, Japan, the circuits
        and the looks start with Extended. The patterns of Jones, the Coarsening network, the Voronoi diagram and Electrotaxis
        start with Jones. You can change the model in every scene. All settings then change with it, so that the scene runs
        on the model. A scene that moved to Slime mold has its settings of before for one of the other models. For the rest
        the app makes them from those of the scene. Such a version can show less than the scene was made for, and the card
        of the scene says so.
      </p>
      <p>
        In the Jones model, one strain follows its own trail, or flees it as in Jones’ Turing patterns. One agent fits
        in a cell, and one 3 × 3 average spreads the trail in each step; the setting Mean window widens it to the 5 × 5
        or 15 × 15 of Jones’ later papers, as in the scenes Voronoi diagram and Electrotaxis. Food goes into the trail
        map, so its scent spreads and fades with the trail. A repellent source, such as salt or a current source, goes
        into the same map with a value below 0, and agents turn away from it (Jones and Adamatzky 2015). The Electrode
        tool paints the two poles of an electric current as Tsuda, Jones and colleagues model it (2011): a cathode puts
        255 into the map in every step and an anode takes 255 away, so agents move to the cathode, as the real slime
        mold grows toward it. Walls mark where agents cannot go, and the trail spreads through them as through any cell.
        Agents can die off, as in Shrinking plasmodium on Jones. In later papers Jones lets food release almost no scent
        while agents cover it: the switch Covered food releases less. Slime mold always does this.
      </p>
      <p>
        From 2011 on, Jones also lets the population grow and shrink (Nat. Comput. 10: 1345). Every few steps, an agent
        that moved counts the agents in a square around it, itself included. If the square holds few agents, the agent
        divides: a new agent appears in an empty cell next to it. If its shrinkage square holds too many agents, the
        agent dies. So a colony grows at its thin edge, and crowded paths stay thin. Each of his later papers uses its
        own squares, limits and intervals. The switch Growth and shrinkage has the values of 2011 as its defaults. A new
        agent needs a dead one: Capacity sets how many agents the simulation can hold. To see this growth, choose the
        scene Three strains, or switch on one agent per cell and Growth and shrinkage, then raise Capacity or start with
        the layout Empty and use Inoculate.
      </p>
      <p>
        Extended adds what Jones did not publish. Several strains can share the dish, each with its own trail. A table
        sets how strongly each strain follows or flees the trails of the others, an idea from Michael Fogleman’s
        version. Light releases a repellent that spreads like the food scent: the rule of Jones’ repellent sources, used
        for light. The field of a cathode spreads with the food scent and that of an anode with the repellent. The scent
        has a decay of its own, and a strain has its own weight for food and light. Agents can share cells, the trail
        can spread in more passes, and walls also block what the sensors read. Walls take in the trail and the scents,
        so nothing spreads through them. Where agents share cells, thick trail can make an agent look farther ahead and
        take longer steps, steps can have uneven lengths, and a crowd in one cell can leave less trail per agent. These
        rules are off by default. All scenes on Slime mold run them, and so do Closed rim and Siege.
      </p>
      <p>
        On Extended only one agent fits in a cell where a colony grows. Slime mold joins growth and shared cells. The
        setting Growth on the trail brings dead agents to life where the colony already has plasm. The flow in the tubes
        then chooses: a tube that carries no flow starves, and its plasm streams back through it toward the food, so a
        dead end empties from its tip, as in the real slime mold. Hardly any plasm goes into an empty tube from outside.
        New food smells, and only the part of the net nearest to it grows out, as in a real one. That smell, that plasm
        grows on its own trail, how starved plasm finds its way back, and the 4 hours after which a tube without flow
        starves are inventions of this app.
      </p>
      <p>
        With Scent decay 0.1 the scent fades within a few cells, so an agent notices food only when a sensor comes
        close. Only on Slime mold a new food also has a smell that reaches 300 cells. In a dense network, food becomes a
        hub with paths that lead in, and the rest of the network goes on as before. On Jones a whole network reorganizes
        around food only when agents are few and the network contracts, as in Shortest path and Steiner tree, or when
        agents die off, as in Shrinking plasmodium. On Slime mold the flow between the foods does it.
      </p>
      <p>
        In Slime mold and in Extended, a lower Scent decay spreads the food scent farther. Food then releases less
        scent, so the scent reaches farther, but it does not become stronger. Trail saturation makes a dense trail count
        less, so a weak scent can still turn an agent on it. With Scent decay 0.1, a strain decay of 0.1 and Trail
        saturation 0, Extended runs a scene of Jones as Jones does, until you paint a wall or use the Cut tool.
      </p>
      <p>
        To see the scent, select Scent in the toolbar or press S. A green glow shows the scent of food, and a pink glow
        the repellent. The glow fades out as the scent gets weaker, down to 0.01 per cell. The scale is the same in
        every scene and in every model. An agent steers by the difference between its left and right sensors. A thin
        green line shows where food steers an agent as strongly as a strand of trail holds it. Inside the line, food
        steers it more. Compare a scene in Jones with the same scene in Extended at a low Scent decay: the glow reaches
        much farther, but the line stays about 12 to 14 cells from a food in both. The wider scent does not steer from
        farther away. The view changes only the picture, not the simulation.
      </p>
      <p>
        The wet film on the ground is slime. A slime mold leaves slime where it was, and the models Slime mold and
        Extended mark that ground. The film is thick where a tube stayed for a long time, so you still see where a tube
        ran after it is gone. The film gets thinner as the slime gets older, and it is gone after the Slime life time.
        While the Rules of the growth front run, a colony grows away from slime: its rim takes less flux on slime than
        near fresh ground. With Slime repels above 0, every cell with slime gives off a repellent, and the agents of
        every strain turn away from it. No other rule reads the slime. The switch Show slime, in the panel under Slime,
        hides the film.
      </p>
    {:else if app.learnTab === 'Controls'}
      <dl>
        {#each specs as spec (spec.label)}
          <dt>{spec.label}</dt>
          <dd>
            {spec.help}{#if spec.ref}<cite> {spec.ref}</cite>{/if}
          </dd>
        {/each}
      </dl>
      <p>
        Keys: Space play/pause, . step, R reset, 1–9 tools, [ and ] brush size, F fit view, S scent, H hide all
        controls, G scenes, V video, L this dialog. After a click with the mouse the keys go to the picture. A field for
        a number or a text keeps them.
      </p>
      <p>
        Food, Light, Wall, Erase, Electrode and Slime paint where you drag. The Slime tool is there in Slime mold and in
        Extended while Slime life time is above 0. For a straight line, hold Shift, click the start and then click the
        end. A preview shows the line as wide as the brush until the second click. While you hold Shift, each further
        click adds a line from the last end, so you can draw a wall with corners. Press Escape or let go of Shift to
        stop. A touch screen without a keyboard has no straight lines.
      </p>
      <p>
        Back in the browser returns to the scene before, with its settings and your drawing, and starts it again. Agents
        that you placed with Inoculate do not come back. The page address is a link to what you see: the settings, the
        scene, and the food, light, walls, electrodes and slime you painted. Copy it to share the scene or to come back
        to it. The agents and their trails start again when the link opens. If the drawing is too large for a link, a
        notice says so. The link then opens the scene as it loads, without the drawing. If this app cannot read the
        drawing in a link, a notice says so, and only the settings load.
      </p>
    {:else if app.learnTab === 'Scenes'}
      <p>
        Each scene loads its settings with its food, light and walls. Mazes, Networks and Light, slime and current are
        experiments, sorted by what they ask. Most of them run the model Slime mold, with a cell of 0.077 mm where the
        experiment has a size. The map of Tokyo is smaller than the real one. What does not work on Slime mold yet keeps
        its model: the scenes with several strains, Tokyo with light and the Crown of veins run on Extended, the
        Coarsening network, the Voronoi diagram and Electrotaxis on Jones with the values of their papers. Cities and
        Countries ask the question of the Tokyo experiment of other maps, and each can draw the real rail network over
        the colony. Patterns of Jones show what his model does by itself, on the grid of the figure in his paper. Looks
        are made to be looked at and copy no experiment: Fogleman 2020 scenes are his saved settings, and the weaves,
        Closed rim and Siege were made for this app. Most scenes have a grid of their own on every screen, so a dish
        stays round, a corridor keeps its width and north stays up on the map of Tokyo. Under Looks, all but Wide weave,
        Closed rim and Siege use a grid shaped like your screen.
      </p>
      {#each GROUPS as g (g.id)}
        <h3>{g.label}</h3>
        <ul class="scenes">
          {#each PRESETS.filter((p) => p.group === g.id) as p (p.id)}
            <li class="scene">
              <div class="head">
                <h4>{p.name}</h4>
                <span class="chip">{p.source}</span>
              </div>
              <p>{p.summary}</p>
              <div class="actions">
                <button
                  type="button"
                  onclick={() => {
                    run(p.id);
                  }}
                >
                  Load<span class="sr-only"> {p.name}</span>
                </button>
                <button
                  type="button"
                  class="ghost"
                  aria-expanded={details[p.id] === true}
                  aria-controls="details-{p.id}"
                  onclick={() => (details[p.id] = !details[p.id])}
                >
                  Details<span class="sr-only"> of {p.name}</span>
                </button>
              </div>
              {#if details[p.id]}
                <div class="details" id="details-{p.id}">
                  {#if p.watch}<p><strong>What to watch:</strong> {p.watch}</p>{/if}
                  {#if p.figure}
                    <p>
                      <strong>{figureLead(p)}:</strong>
                      <a href={p.figure.href} target="_blank" rel="noreferrer">
                        {p.figure.label}<span class="sr-only"> (opens in a new tab)</span>
                      </a>, {p.figure.note}.
                    </p>
                  {/if}
                  <p>{p.about}</p>
                  <ul class="strains" aria-label="Strains">
                    {#each sceneStrains.get(p.id) ?? [] as st, i (i)}
                      <li>
                        <span class="dot" style:--c={st.color} aria-hidden="true"></span>
                        <span><strong>{letter(i)}</strong> {p.strainRoles[i]}: {st.text}.</span>
                      </li>
                    {/each}
                  </ul>
                  <p><strong>Why these settings:</strong> {p.why}</p>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/each}
    {:else}
      <p>
        Model: J. Jones, “Characteristics of Pattern Formation and Evolution in Approximations of Physarum Transport
        Networks”, <em>Artificial Life</em> 16(2): 127–153, 2010,
        <a href="https://doi.org/10.1162/artl.2010.16.2.16202" rel="noreferrer">doi:10.1162/artl.2010.16.2.16202</a>
        (<a href={JONES_PDF} rel="noreferrer">free PDF</a>).
      </p>
      <p>
        The scene Coarsening network: W. Baumgarten, J. Jones and M. J. B. Hauser, “Network coarsening dynamics in a
        plasmodial slime mould: modelling and experiments”, <em>Acta Physica Polonica B</em> 46(6): 1201–1218, 2015,
        <a href="https://doi.org/10.5506/APhysPolB.46.1201" rel="noreferrer">doi:10.5506/APhysPolB.46.1201</a>.
      </p>
      <p>
        The scene Voronoi diagram: J. Jones and A. Adamatzky, “Slime mould inspired generalised Voronoi diagrams with
        repulsive fields”, 2015,
        <a href="https://arxiv.org/abs/1503.06973" rel="noreferrer">arXiv:1503.06973</a>.
      </p>
      <p>
        The three scenes of the Y-maze and Slime everywhere: C. R. Reid, T. Latty, A. Dussutour and M. Beekman, “Slime
        mold uses an externalized spatial ‘memory’ to navigate in complex environments”, <em>PNAS</em> 109(43):
        17490–17494, 2012,
        <a href="https://doi.org/10.1073/pnas.1215037109" rel="noreferrer">doi:10.1073/pnas.1215037109</a>.
      </p>
      <p>
        The idea of the scene Slime gate: J. Jones and A. Adamatzky, “Towards Physarum binary adders”,
        <em>BioSystems</em> 101(1): 51–58, 2010,
        <a href="https://arxiv.org/abs/1005.2303" rel="noreferrer">arXiv:1005.2303</a>.
      </p>
      <p>
        GPU approach and visual inspiration: Sage Jenson,
        <a href="https://cargocollective.com/sagejenson/physarum" rel="noreferrer">physarum</a> (2019). Multiple species
        and presets “Cyclones”, “Dunes”, “Dot grid”: Michael Fogleman,
        <a href="https://github.com/fogleman/physarum" rel="noreferrer">physarum</a> (MIT license).
      </p>
      <p>
        The idea that settings of an agent depend on the trail (Extra sensor distance, Extra step): “36 Points” by Sage
        Jenson, <a href="https://www.sagejenson.com/36points" rel="noreferrer">sagejenson.com/36points</a>, and the
        notes of Etienne Jacob (Bleuje),
        <a href="https://bleuje.com/physarum-explanation/" rel="noreferrer">physarum explanation</a> and
        <a href="https://github.com/Bleuje/interactive-physarum" rel="noreferrer">interactive-physarum</a>. The notes
        also describe two more ideas: an agent reads that trail at a point ahead of it (Look ahead), and a crowd in a
        cell leaves the root of its deposits, up to a largest number of agents (Crowd limit). Both sources are CC
        BY-NC-SA 3.0. This app takes the ideas only: no code and no numbers come from there.
      </p>
      <p>
        Flow in the tubes: after A. Tero, R. Kobayashi and T. Nakagaki, “A mathematical model for adaptive transport
        network in path finding by true slime mold”, <em>Journal of Theoretical Biology</em> 244: 553–564, 2007, and A.
        Tero and colleagues, “Rules for biologically inspired adaptive network design”, <em>Science</em> 327: 439–442,
        2010. The map of the Tokyo scenes: coastline and Lake Kasumigaura ©
        <a href="https://www.openstreetmap.org/copyright" rel="noreferrer">OpenStreetMap</a> contributors (Open Database License),
        station positions from Wikidata (CC0), elevations of the light on the mountains from SRTM (NASA and USGS, public domain).
      </p>
      <p>
        This page runs fully in your browser on your graphics card with WebGPU. It sends no data anywhere and uses no
        cookies or tracking.
        <a href="https://github.com/KarstenSiemer/physarum-slime-mold" rel="noreferrer">Source code</a> (MIT license).
      </p>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    /* The width includes padding and border: content-box sizing made it 385 px wide on a 375 px phone. */
    box-sizing: border-box;
    width: min(720px, calc(100vw - 32px));
    max-height: min(80vh, 760px);
    /* The header (about 43 px) sticks to the top: a control that gets focus scrolls into view below it. */
    scroll-padding-top: 56px;
    padding: 0 20px 20px;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: rgba(12, 13, 18, 0.94);
    color: var(--fg);
    line-height: 1.55;
  }
  dialog::backdrop {
    background: rgba(0, 0, 0, 0.6);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    position: sticky;
    top: 0;
    background: inherit;
    padding-top: 12px;
  }
  h2 {
    margin: 0;
  }
  h3 {
    margin: 18px 0 8px;
    font-size: 14px;
  }
  h4 {
    margin: 0;
    font-size: 14px;
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 10px 0 6px;
  }
  [role='tab'][aria-selected='true'] {
    background: rgba(255, 255, 255, 0.14);
  }
  dt {
    font-weight: 600;
    margin-top: 8px;
  }
  dd {
    margin: 2px 0 0;
    color: var(--muted);
  }
  cite {
    font-style: normal;
    color: var(--accent);
  }
  /* Two columns where they fit, one on phones (a card needs about 280 px). */
  .scenes {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
    gap: 10px;
    align-items: start;
  }
  .scene {
    min-width: 0;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.03);
  }
  .scene p {
    margin: 6px 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 8px;
    align-items: baseline;
  }
  .chip {
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 999px;
    color: var(--accent);
    font-size: 12px;
    overflow-wrap: anywhere;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .details {
    margin-top: 8px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .details strong {
    color: var(--fg);
  }
  .strains {
    list-style: none;
    margin: 6px 0;
    padding: 0;
    display: grid;
    gap: 4px;
  }
  .strains li {
    display: flex;
    gap: 8px;
    align-items: baseline;
  }
  .dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--c);
  }
  a {
    color: var(--accent);
  }
</style>
