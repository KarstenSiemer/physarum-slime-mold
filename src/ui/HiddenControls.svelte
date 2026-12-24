<!--
  What is left of the page while all controls are hidden (ADR 0123), in the app and in the view Nebula: a way back, and a
  pointer that hides when it rests. The button shows while the pointer is near the lower edge, and always on a touch screen.
-->
<script module lang="ts">
  /** The text about the key H came in this session. */
  let told = false;
</script>

<script lang="ts">
  import { onMount } from 'svelte';

  let { onshow }: { onshow: () => void } = $props();

  /** The pointer hides after this time without a move, in ms. */
  const REST_MS = 2000;
  const HINT_MS = 3000;
  /** The button shows while the pointer is this close to the lower edge, in CSS pixels. */
  const NEAR = 90;

  /** On a touch screen the button is always there, and there is no key H to tell about. */
  const touch = matchMedia('(pointer: coarse)').matches;
  let near = $state(false);
  let hint = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const { classList } = document.documentElement;
  function rest() {
    classList.add('pointer-rests');
    near = false;
  }
  function moved(ev?: PointerEvent) {
    classList.remove('pointer-rests');
    near = ev !== undefined && ev.pointerType !== 'touch' && innerHeight - ev.clientY <= NEAR;
    clearTimeout(timer);
    timer = setTimeout(rest, REST_MS);
  }

  onMount(() => {
    moved();
    hint = !told && !touch;
    told = true;
    const over = setTimeout(() => (hint = false), HINT_MS);
    return () => {
      clearTimeout(over);
      clearTimeout(timer);
      classList.remove('pointer-rests');
    };
  });
</script>

<svelte:window onpointermove={moved} onpointerdown={moved} />

<button type="button" class="show" class:near class:touch onclick={onshow} title="H">Show controls</button>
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
    opacity: 1;
    pointer-events: auto;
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
