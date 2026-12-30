<!--
  The text about a control under the pointer: the `aria-description` of the control. The app draws it itself, because no page
  can close a `title` of the browser (ADR 0139). It goes when the pointer leaves the control, with a press, a key or the
  wheel, and after the time to read it. It is a popover, so it also lies over a modal dialog, such as the view Nebula.
-->
<script lang="ts">
  import { readingMs } from './reading';

  /** The pointer rests this long on a control before its text comes, in ms. */
  const REST_MS = 600;
  const LEAST_MS = 4000;
  /** Between the text and its control, and between the text and the edge of the window, in CSS pixels. */
  const GAP = 8;

  let shown = $state<{ text: string; box: DOMRect } | undefined>();
  let over: Element | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** The text goes, and it comes again only after the pointer was elsewhere. */
  function hide() {
    clearTimeout(timer);
    shown = undefined;
  }

  function enter(el: Element | null) {
    if (el === over) return;
    over = el;
    hide();
    if (el) timer = setTimeout(show, REST_MS);
  }

  function show() {
    const text = over?.getAttribute('aria-description');
    if (!over?.isConnected || !text) return;
    shown = { text, box: over.getBoundingClientRect() };
    timer = setTimeout(hide, readingMs(text, LEAST_MS));
  }

  /** Above a control in the lower half of the window, else below it, and never beyond the edge. */
  function place(tip: HTMLElement) {
    if (!shown) return;
    const { box } = shown;
    tip.showPopover();
    const { offsetWidth: w, offsetHeight: h } = tip;
    const x = box.left + box.width / 2 - w / 2;
    tip.style.left = `${Math.max(GAP, Math.min(innerWidth - w - GAP, x))}px`;
    tip.style.top = `${box.top > innerHeight / 2 ? box.top - h - GAP : box.bottom + GAP}px`;
  }
</script>

<svelte:window
  onpointermove={({ pointerType, target }) => {
    // Not `pointerover`: it also comes when a press moves the controls under a pointer that rests. A finger never rests.
    if (pointerType !== 'touch') enter(target instanceof Element ? target.closest('[aria-description]') : null);
  }}
  onpointerdowncapture={hide}
  onkeydowncapture={hide}
  onwheelcapture={hide}
  onblur={hide}
/>
<svelte:document
  onpointerout={(ev: PointerEvent) => {
    if (!ev.relatedTarget) enter(null); // the pointer left the page
  }}
/>

{#if shown}
  {#key shown}
    <!-- The control has the text as its description already. -->
    <div class="tip ui" popover="manual" aria-hidden="true" {@attach place}>{shown.text}</div>
  {/key}
{/if}

<style>
  .tip {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    width: max-content;
    max-width: min(320px, calc(100vw - 16px));
    margin: 0;
    padding: 6px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--glass);
    color: var(--fg);
    font-size: 12px;
    pointer-events: none;
  }
</style>
