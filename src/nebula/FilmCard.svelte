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
    fade: false,
    start: 'beginning',
    cells: undefined,
    speed: 1,
    slow: true,
  });
  const SPEEDS = [0.5, 1, 2];
</script>

<script lang="ts">
  import { tick } from 'svelte';
  import '../ui/film/card.css';
  import { bytesOf, bytesText, FPS, SIZES, timeText, type SizeId } from '../ui/film/film';
  import FilmFields from '../ui/film/FilmFields.svelte';
  import FilmProgress from '../ui/film/FilmProgress.svelte';
  import FilmSaved from '../ui/film/FilmSaved.svelte';
  import { film, noExport, sizes, TINY_PICTURES, type Said } from '../ui/film/state.svelte';
  import { filmColonies, orderOf, sizesOf, type FilmOrder } from './film';
  import { PALETTE_NAMES, type KindPlan, type PaletteId } from './kinds';

  interface Props {
    /** The nebula of the page, and all plans of its kind. */
    page: KindPlan;
    all: readonly KindPlan[];
    seed: number;
    palette: PaletteId | undefined;
    /** Bytes that the film may take. */
    budget: number;
    /** The nebula of the page runs. */
    runs: boolean;
    filming: boolean;
    said: Said | undefined;
    /** The clock of the nebula of the page, and how fast it goes per second. */
    clock: () => { at: number; pace: number };
    /** Milliseconds of this computer for the unit of work. */
    probe: () => Promise<number | undefined>;
    onfilm: (order: FilmOrder) => Promise<void>;
    onclose: () => void;
  }
  let { page, all, seed, palette, budget, runs, filming, said, clock, probe, onfilm, onclose }: Props = $props();

  const net = $derived(page.kind === 'growing');
  /** The sizes that suit the kind and that this browser can encode. */
  const offered = $derived(sizesOf(page.kind, sizes).filter((id) => film.can?.[id] !== false));
  const size = $derived(offered.includes(choice.size) ? choice.size : (offered[0] ?? 'hd'));
  const why = $derived(noExport(size));
  const now = $derived(choice.start === 'now');
  const colonies = $derived(filmColonies(page, all, SIZES[size], budget));
  const pictures = $derived(size === 'tiny' ? TINY_PICTURES : choice.seconds * FPS);

  const ordered = () => orderOf({ ...$state.snapshot(choice), size }, page, colonies, pictures, clock());
  const order = $derived(ordered());
  const colony = $derived(order.colony);

  /** Milliseconds for the unit of work; undefined until it is measured. */
  let unit = $state<number>();
  let asked = false;
  $effect(() => {
    // The nebula can still start, or a card that has just closed can still measure.
    if (asked || !runs) return;
    asked = true;
    void probe().then((ms) => (unit = ms));
  });
  const seconds = $derived(unit === undefined ? undefined : (unit * (order.plan.work.at(-1) ?? 0)) / 1000);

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
    `${p.agents.toLocaleString('en-US')} agents${p === page ? ', as on this page' : p === colonies[0] ? ', the finest' : ''}`;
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
      <button type="button" class="ghost" onclick={onclose} title="V">Close</button>
    </header>
    <!-- First: below the choices it would lie out of sight. -->
    {#if said}<FilmSaved {said} bind:first />{/if}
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
          <p class="help">
            A larger colony grows another net from the same seed. To film the net that you see, take the one of this
            page.
          </p>
        {/if}
        <label class="field">
          <span>Speed</span>
          <select bind:value={choice.speed}>
            {#each SPEEDS as value (value)}<option {value}>{value} ×</option>{/each}
          </select>
        </label>
        {#if net}
          <label class="check"><input type="checkbox" bind:checked={choice.slow} /> Slow start</label>
          <p class="help">The colony grows at half the speed until the camera flies in.</p>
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
      <dt>File</dt>
      <dd>MP4, at most about {bytesText(bytesOf(pictures, SIZES[size]))}</dd>
      <dt>Time</dt>
      <dd>{seconds === undefined ? '…' : `${timeText(seconds)} on this computer, if it does nothing else`}</dd>
    </dl>
    {#if !net}<p class="help">In 4K the threads would look like sand, so 1440p is the largest size here.</p>{/if}
    {#if why}<p class="why">{why}</p>{/if}
    <p class="help">Leave more room on the disk than the file needs. A full disk loses the film.</p>
    {#if !now}
      <p class="help">The nebula on this page makes room for the film and starts again after it.</p>
    {/if}
    <button
      type="button"
      class="wide primary export"
      bind:this={exportButton}
      onclick={() => void start()}
      disabled={why !== undefined || !film.can || !runs}
    >
      Export video
    </button>
  </section>
{/if}

<style>
  /* The button stays in sight while the choices scroll: a small window and a phone show only a part of them. */
  .export {
    position: sticky;
    /* 10 px above the edge: sticky counts from inside the padding of 14 px. */
    bottom: -4px;
    box-shadow: 0 10px 0 10px #0d0e12;
  }
  /* A field that gets the focus by the keyboard then lies above that button. */
  .film-card {
    scroll-padding-bottom: 64px;
  }
</style>
