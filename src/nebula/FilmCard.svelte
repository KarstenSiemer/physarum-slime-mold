<!-- The card Video of the Nebula (ADR 0129): a film of a nebula as a file, picture by picture. -->
<script module lang="ts">
  import { TINY } from '../ui/film/state.svelte';
  import type { FilmChoice } from './film';

  /** 18 s of growth and 22 s of flight. */
  const LENGTH = 40;
  /** The choices of this page: they hold when the card opens again. */
  const choice = $state<FilmChoice>({
    size: TINY ? 'tiny' : 'uhd',
    seconds: LENGTH,
    // Without it the film ends in the middle of the flight.
    fade: 'end',
    start: 'beginning',
    cells: undefined,
    speed: 1,
    slow: true,
  });
  /** The speed of the page that the choice last came from. */
  let paced = 1;
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import '../ui/film/card.css';
  import { bytesOf, bytesText, FPS, SIZES, timeText, type SizeId } from '../ui/film/film';
  import FilmFields from '../ui/film/FilmFields.svelte';
  import FilmProgress from '../ui/film/FilmProgress.svelte';
  import FilmSaved from '../ui/film/FilmSaved.svelte';
  import { cannotExport, film, noExport, sizes, TINY_PICTURES, type Said } from '../ui/film/state.svelte';
  import { filmColonies, insideAt, orderOf, sizesOf, type FilmOrder, type Measured } from './film';
  import { FILM_SPEEDS, PALETTE_NAMES, SPEEDS, type KindPlan, type PaletteId } from './kinds';
  import { tip } from '../ui/tip';

  interface Props {
    /** The nebula of the page, and all plans of its kind. */
    page: KindPlan;
    all: readonly KindPlan[];
    seed: number;
    palette: PaletteId | undefined;
    /** That of the page: a film from the beginning takes it over, until a person picks another one. */
    speed: number;
    /** Bytes that the film may take. */
    budget: number;
    /** The nebula of the page runs. */
    runs: boolean;
    filming: boolean;
    said: Said | undefined;
    /** The clock of the nebula of the page, and how fast it goes per second. */
    clock: () => { at: number; pace: number };
    /** Measures this computer; undefined: another nebula or a film came in between. */
    probe: () => Promise<Measured | undefined>;
    onfilm: (order: FilmOrder) => Promise<void>;
    onclose: () => void;
  }
  let { page, all, seed, palette, speed, budget, runs, filming, said, clock, probe, onfilm, onclose }: Props = $props();
  untrack(() => {
    if (speed !== paced) choice.speed = paced = speed;
  });

  const net = $derived(page.kind === 'growing');
  /** The sizes that suit the kind and that this browser can encode. */
  const offered = $derived(sizesOf(page.kind, sizes).filter((id) => film.can?.[id] !== false));
  const size = $derived(offered.includes(choice.size) ? choice.size : (offered[0] ?? 'hd'));
  const why = $derived(noExport(size));
  const now = $derived(choice.start === 'now');
  const colonies = $derived(filmColonies(page, all, SIZES[size], budget));
  const pictures = $derived(size === 'tiny' ? TINY_PICTURES : choice.seconds * FPS);

  /** Only the net has a time lapse. The choice can come from it when the star web opens. */
  const fast = $derived(net ? choice.speed : Math.min(choice.speed, SPEEDS[SPEEDS.length - 1] ?? 1));
  const ordered = () => orderOf({ ...$state.snapshot(choice), size, speed: fast }, page, colonies, pictures, clock());
  const order = $derived(ordered());
  const colony = $derived(order.colony);

  /** What the measurements of this nebula gave; undefined until the first one is there. */
  let measured = $state.raw<Measured>();
  let asked: { page: KindPlan; size: SizeId } | undefined;
  /** The nebula that `measured` is about. A measurement that a film broke off does not take it away. */
  let known: KindPlan | undefined;
  let busy = $state(false);
  /** Measures for every nebula and every size, once it runs. Other work only slows a measurement: the fastest counts. */
  $effect(() => {
    const mine = { page, size };
    if (!runs || filming || busy || cannotExport() || (asked?.page === page && asked.size === size)) return;
    if (known !== page) measured = undefined;
    known = page;
    asked = mine;
    busy = true;
    void probe().then((now) => {
      busy = false;
      if (!now) asked = undefined;
      else if (mine.page === page) measured = { unit: Math.min(now.unit ?? Infinity, measured?.unit ?? Infinity) };
    });
  });
  const time = $derived.by(() => {
    if (!measured) return 'Measures how long it takes…';
    const seconds = ((measured.unit ?? Infinity) * (order.plan.work.at(-1) ?? 0)) / 1000;
    if (!Number.isFinite(seconds)) return 'It is not known how long it takes on this computer.';
    return `Takes ${timeText(seconds)} on this computer, longer if it does other work.`;
  });

  /** When the camera is inside of the net: the best part of the film begins. */
  const inside = $derived(insideAt(order.plan.times, colony.cells));

  let section = $state<HTMLElement>();
  let [exportButton, first] = $state<(HTMLElement | undefined)[]>([]);
  /** The buttons go while the film is made: the focus goes with the card, and at the end to what comes next. */
  async function start() {
    // The clock of the page went on since the last choice.
    const made = onfilm(ordered());
    await tick();
    section?.focus();
    await made;
    await tick();
    (first ?? exportButton)?.focus();
  }

  const agents = (p: KindPlan) =>
    `${p.agents.toLocaleString('en-US')} agents${p === page ? ', as on this page' : p === colonies[0] ? `, finest ${net ? 'tubes' : 'threads'}` : ''}`;
</script>

{#if filming}
  <section class="film-card" aria-label="Video" tabindex="-1" bind:this={section}>
    <header><h2>Exporting</h2></header>
    <FilmProgress before={net ? 'The colony gets ready.' : 'The web gets ready.'}>
      <p class="help">
        You can use other tabs meanwhile. For a long film leave this one in front: else the computer may go to sleep.
      </p>
    </FilmProgress>
  </section>
{:else}
  <section class="film-card" aria-label="Video">
    <header>
      <h2>Video</h2>
      <button type="button" class="ghost" onclick={onclose} {@attach tip('V')}>Close</button>
    </header>
    <!-- First: below the choices it would lie out of sight. -->
    {#if said}<FilmSaved {said} bind:first />{/if}
    {#if cannotExport()}
      <p class="why">This browser cannot save a film. Use Chrome or Edge on a computer.</p>
      <p class="help">
        Or record the screen: the button Hide controls (key H) leaves only the picture. Then start the screen recorder
        of your computer or phone.
      </p>
    {:else}
      <h3>Export a file</h3>
      <p class="help">
        Draws the film picture by picture. It takes much longer than the film lasts, and the film stays even.
      </p>
      <FilmFields
        bind:size={() => size, (id: SizeId) => (choice.size = id)}
        bind:seconds={choice.seconds}
        bind:fade={choice.fade}
        sizes={offered}
      >
        <fieldset>
          <legend>Start</legend>
          <label>
            <input type="radio" name="nebula-film-start" value="beginning" bind:group={choice.start} /> From the beginning
          </label>
          <label><input type="radio" name="nebula-film-start" value="now" bind:group={choice.start} /> From now</label>
        </fieldset>
        {#if now}
          <p class="help">
            Films this nebula as you turned it, with its own agents and its speed. You cannot turn it during the film.
          </p>
        {:else}
          {#if colonies.length > 1}
            <label class="field">
              <span>Colony</span>
              <select bind:value={() => colony.cells, (cells: number) => (choice.cells = cells)}>
                {#each colonies as p (p)}<option value={p.cells}>{agents(p)}</option>{/each}
              </select>
            </label>
            {#if colony !== page}
              <p class="help">
                This is not the {net ? 'net' : 'web'} on the page: a larger colony {net ? 'grows' : 'makes'} another one.
                For the same {net ? 'net' : 'web'} take {page.agents.toLocaleString('en-US')} agents.
              </p>
            {/if}
          {/if}
          <label class="field">
            <span>Speed</span>
            <select bind:value={() => fast, (speed: number) => (choice.speed = speed)}>
              {#each net ? FILM_SPEEDS : SPEEDS as value (value)}<option {value}>{value} ×</option>{/each}
            </select>
          </label>
          {#if net}
            <label class="check"><input type="checkbox" bind:checked={choice.slow} /> Slow start</label>
            <p class="help">
              The colony grows at half the speed until the camera flies in.
              {#if inside !== undefined}The camera is inside after about {Math.round(inside)} seconds.{/if}
            </p>
            {#if inside === undefined}
              <p class="why">
                This film ends before the camera is inside. Take a longer film, a higher speed or no slow start.
              </p>
            {/if}
          {:else}
            <p class="help">The web needs a few seconds to appear. For a finished web take From now.</p>
          {/if}
        {/if}
      </FilmFields>
      <dl>
        <dt>Film</dt>
        <dd>{FPS} pictures per second, seed {seed}{palette ? `, colors ${PALETTE_NAMES[palette]}` : ''}</dd>
        {#if now || colonies.length === 1}
          <dt>Agents</dt>
          <dd>{colony.agents.toLocaleString('en-US')}, as on this page</dd>
        {/if}
      </dl>
      {#if !net}<p class="help">In 4K the threads would look like sand, so 1440p is the largest size here.</p>{/if}
      {#if why}<p class="why">{why}</p>{/if}
      <p class="help">Leave more room on the disk than the file needs. A full disk loses the film.</p>
      {#if !now}
        <p class="help">The nebula on this page makes room for the film and starts again after it.</p>
      {/if}
      <div class="export">
        <p class="cost">{time} An MP4 of at most about {bytesText(bytesOf(pictures, SIZES[size]))}.</p>
        <button
          type="button"
          class="wide primary"
          bind:this={exportButton}
          onclick={() => void start()}
          disabled={why !== undefined || !film.can || !runs}
        >
          Export video
        </button>
      </div>
    {/if}
  </section>
{/if}

<style>
  .cost {
    margin: 0 0 8px;
    font-size: 12px;
  }
  /* The button stays in sight while the choices scroll, with what the film costs. A small screen has no room for that. */
  @media (min-width: 721px) and (min-height: 501px) {
    .export {
      position: sticky;
      /* At the edge: sticky counts from inside the padding of 14 px. */
      bottom: -14px;
      margin: 0 -14px -14px;
      padding: 8px 14px 10px;
      border-top: 1px solid var(--line);
      background: #0d0e12;
    }
    /* A field that gets the focus by the keyboard then lies above it. */
    .film-card {
      scroll-padding-bottom: 110px;
    }
  }
</style>
