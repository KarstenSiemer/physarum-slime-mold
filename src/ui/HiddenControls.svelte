<!--
  What is left of the page while all controls are hidden (ADR 0123), in the app and in the view Nebula: a way back, and a
  pointer that hides when it rests. The button shows while the pointer is near the lower edge, and it stays under a pointer
  that rests on it. On a touch screen it shows for
  a while at first and after a tap: a finger that paints does not bring it into the film.
-->
<script module lang="ts">
  /** The text about the key H came in this session. */
  let told = false;
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { tip } from './tip';

  /** `quiet`: nothing shows by itself, as in the show without end (ADR 0126), whose picture goes into a stream. */
  let { onshow, quiet = false }: { onshow: () => void; quiet?: boolean } = $props();

  /** The pointer hides after this time without a move, in ms. */
  const REST_MS = 2000;
  const HINT_MS = 3000;
  /** The button shows while the pointer is this close to the lower edge, in CSS pixels. */
  const NEAR = 90;

  /** A touch that moves less, in CSS pixels, and ends sooner, in ms, is a tap. */
  const TAP = { px: 10, ms: 300 } as const;
  /** A touch screen has no key H to tell about: the button shows in place of the text. */
  const touch = matchMedia('(pointer: coarse)').matches;
  let near = $state(false);
  let button: HTMLButtonElement;
  let hint = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const { classList } = document.documentElement;
  function rest() {
    classList.add('pointer-rests');
    near = false;
  }
  function onButton({ clientX: x, clientY: y }: PointerEvent) {
    const r = button.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  function moved(ev?: PointerEvent) {
    // A finger is no pointer that comes near.
    if (ev?.pointerType === 'touch') return;
    classList.remove('pointer-rests');
    near = ev !== undefined && innerHeight - ev.clientY <= NEAR;
    clearTimeout(timer);
    // A button that goes from under the pointer would give the next click to the picture.
    if (!ev || !onButton(ev)) timer = setTimeout(rest, REST_MS);
  }

  /** The button shows after a tap, or at first, until the next stroke or for HINT_MS. */
  let tapped = $state(false);
  let shows: ReturnType<typeof setTimeout> | undefined;
  let press: { x: number; y: number; at: number } | undefined;
  function show(on: boolean) {
    tapped = on;
    clearTimeout(shows);
    if (on) shows = setTimeout(() => (tapped = false), HINT_MS);
  }
  function pressed(ev: PointerEvent) {
    moved(ev);
    if (ev.pointerType === 'touch') press = { x: ev.clientX, y: ev.clientY, at: ev.timeStamp };
  }
  function released(ev: PointerEvent) {
    if (ev.pointerType !== 'touch' || !press) return;
    const { x, y, at } = press;
    press = undefined;
    show(Math.hypot(ev.clientX - x, ev.clientY - y) <= TAP.px && ev.timeStamp - at <= TAP.ms);
  }

  // The show can start while they show.
  $effect(() => {
    if (!quiet) return;
    hint = false;
    show(false);
  });

  onMount(() => {
    moved();
    if (!quiet) {
      hint = !told && !touch;
      if (touch) show(true);
      told = true;
    }
    const over = setTimeout(() => (hint = false), HINT_MS);
    return () => {
      clearTimeout(over);
      clearTimeout(timer);
      clearTimeout(shows);
      classList.remove('pointer-rests');
    };
  });
</script>

<svelte:window onpointermove={moved} onpointerdown={pressed} onpointerup={released} />

<button
  bind:this={button}
  type="button"
  class="show"
  class:near
  class:tapped
  class:touch
  onclick={onshow}
  {@attach tip('H')}
>
  Show controls
</button>
{#if hint}<p class="hint" role="status">H brings the controls back</p>{/if}

<style>
  :global(.pointer-rests, .pointer-rests *) {
    cursor: none !important;
  }
  .show,
  .hint {
    position: absolute;
    z-index: 1;
    bottom: 12px;
    background: var(--glass);
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .show {
    left: 50%;
    translate: -50% 0;
    padding: 8px 14px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease;
  }
  /* The keyboard reaches the button too. */
  .show.near,
  .show.tapped,
  .show:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }
  .show.touch {
    left: 10px;
    translate: none;
    min-height: 38px;
    padding: 4px 10px;
    font-size: 12px;
  }
  .hint {
    left: 50%;
    bottom: 60px;
    translate: -50% 0;
    margin: 0;
    padding: 8px 14px;
    pointer-events: none;
  }
</style>
