<!--
  The dialog Scenes (ADR 0125): twelve scenes with a picture, and below them every scene by its name in its group. It
  holds nothing while it is closed, so the browser loads the pictures only when it opens.
-->
<script lang="ts">
  import { GROUPS, PRESETS, presetById } from '../model/presets';
  import { creditOf } from './rails';
  import { NEBULA_ID, pictureOf, SCENE_PICTURES } from './scene-pictures';
  import { app, getEngine, loadPreset, sceneNote } from './state.svelte';

  interface Props {
    /** Height of the bar at the top of the page: the dialog lies below it. */
    top: number;
    onnebula: () => void;
  }
  let { top, onnebula }: Props = $props();

  let dialog: HTMLDialogElement | undefined;
  /**
   * The browser gives the focus back to where it was. It says only in a later task that the dialog is closed. A person can
   * open the dialog again before that, so the state changes here, and `closed` hears only of a dialog that still counts.
   */
  const close = () => {
    dialog?.close();
    dialog = undefined;
    app.scenes = false;
  };
  /** The browser closed the dialog by itself, without asking first. */
  const closed = (ev: Event) => {
    if (ev.currentTarget === dialog) close();
  };

  function pick(id: string) {
    close();
    // On a phone the settings would cover the new scene.
    if (matchMedia('(max-width: 720px)').matches) app.panel = false;
    if (id === NEBULA_ID) {
      onnebula();
      return;
    }
    // The scene of today on screen, picked again: a new run of it.
    if (id === app.scene && !sceneNote()) getEngine()?.reset();
    else loadPreset(id);
    app.paused = false;
  }

  /** Opens the dialog on the picture of the scene on screen, or on the first picture. */
  function open(el: HTMLDialogElement) {
    dialog = el;
    el.showModal();
    (el.querySelector<HTMLElement>('.card[aria-current]') ?? el.querySelector<HTMLElement>('.card'))?.focus();
  }

  /**
   * A click beside the dialog closes it. A click on the bar above also does what its button says: a modal dialog keeps the
   * page from getting it. The button Scenes only closes the dialog.
   */
  function onclick(ev: MouseEvent & { currentTarget: HTMLDialogElement }) {
    if (ev.target !== ev.currentTarget) return;
    const r = ev.currentTarget.getBoundingClientRect();
    if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) return;
    close();
    const button = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('header button');
    if (button && !button.classList.contains('open')) button.click();
  }

  /** The nearest choice above or below: a step to the side counts three times as much as one up or down. */
  function beside(all: HTMLElement[], from: HTMLElement, down: boolean): HTMLElement | undefined {
    const a = from.getBoundingClientRect();
    let [best, least]: [HTMLElement | undefined, number] = [undefined, Infinity];
    for (const el of all) {
      const b = el.getBoundingClientRect();
      const gap = down ? b.top - a.bottom : a.top - b.bottom;
      const aside = Math.max(0, b.left - a.right, a.left - b.right) * 3 + Math.abs(b.left - a.left) / 100;
      if (gap > -2 && gap + aside < least) [best, least] = [el, gap + aside];
    }
    return best;
  }

  /** The arrows go through the pictures and the names, Home and End to the first and the last one. */
  function onkeydown(ev: KeyboardEvent & { currentTarget: HTMLDialogElement }) {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === 'g') {
      ev.preventDefault();
      if (!ev.repeat) close(); // the key that opened the dialog can still be down
      return;
    }
    const all = [...ev.currentTarget.querySelectorAll<HTMLElement>('.pick')];
    const from = document.activeElement as HTMLElement;
    const at = all.indexOf(from);
    const to = {
      ArrowRight: all[at + 1],
      ArrowLeft: all[at - 1],
      ArrowDown: beside(all, from, true),
      ArrowUp: beside(all, from, false),
      Home: all[0],
      End: all.at(-1),
    }[ev.key];
    if (!to) return;
    ev.preventDefault();
    to.focus();
  }
</script>

{#if app.scenes}
  <dialog
    {@attach open}
    aria-label="Scenes"
    style:--top="{top}px"
    {onkeydown}
    oncancel={close}
    onclose={closed}
    {onclick}
  >
    <div class="bar">
      <strong aria-hidden="true">Scenes</strong>
      <button type="button" class="close" onclick={close}>Close</button>
    </div>
    <div class="body">
      <ul class="cards">
        {#each SCENE_PICTURES as { id, line } (id)}
          <li>
            <button
              type="button"
              class="pick card"
              aria-current={id === app.scene ? 'true' : undefined}
              onclick={() => {
                pick(id);
              }}
            >
              <img src={pictureOf(id)} alt="" width="600" height="350" decoding="async" />
              {#if id === app.scene}<small aria-hidden="true">On screen</small>{/if}
              <strong>{presetById(id)?.name ?? 'Nebula'}</strong>
              <span>{line}</span>
            </button>
          </li>
        {/each}
      </ul>
      <div class="groups">
        {#each GROUPS as g (g.id)}
          <section>
            <h2>{g.label}</h2>
            <ul>
              {#each PRESETS.filter((p) => p.group === g.id) as p (p.id)}
                <li>
                  <button
                    type="button"
                    class="pick name"
                    aria-current={p.id === app.scene ? 'true' : undefined}
                    onclick={() => {
                      pick(p.id);
                    }}
                  >
                    {p.name}
                  </button>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
        <!-- The picture of Paris: the licence of its map and its rails asks for the credit with it (ADR 0104). -->
        <p class="credit">Picture of Paris: {creditOf(presetById('city-paris'), true)}</p>
      </div>
    </div>
    <div class="fade"></div>
  </dialog>
{/if}

<style>
  dialog {
    position: fixed;
    inset: calc(20px + var(--top)) 12px 12px;
    box-sizing: border-box;
    width: auto;
    max-width: none;
    height: auto;
    max-height: none;
    margin: 0;
    padding: 0;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 14px;
    /* The colour of --glass, but opaque: the settings below hold much text. */
    background: rgb(13, 14, 19);
    color: var(--fg);
  }
  dialog::backdrop {
    background: transparent;
  }
  .body {
    padding: 16px 16px 12px;
  }
  /* More lies below while the lower edge is dark. At the end it lies over the empty edge of the body. */
  .fade {
    position: sticky;
    bottom: 0;
    height: 24px;
    margin-top: -24px;
    background: linear-gradient(transparent, rgb(13, 14, 19));
    pointer-events: none;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 12px;
  }
  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 0 0 9px;
    overflow: hidden;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.03);
    text-align: left;
  }
  /* A light frame and a label. The yellow frame is the one of the focus. */
  .card[aria-current] {
    border-color: rgba(255, 255, 255, 0.5);
  }
  small {
    position: absolute;
    top: 7px;
    left: 7px;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--glass);
    font-size: 11px;
  }
  .card:hover {
    border-color: rgba(255, 255, 255, 0.35);
  }
  .card:hover img {
    filter: brightness(1.12);
  }
  /* The colour of the ground before the picture is there. */
  img {
    display: block;
    width: 100%;
    height: auto;
    margin-bottom: 8px;
    background: #0d0d08;
  }
  .card strong,
  .card span {
    display: block;
    padding: 0 11px;
  }
  .card strong {
    font-weight: 600;
  }
  .card span {
    color: var(--muted);
    font-size: 12px;
  }
  .groups {
    columns: 6 150px;
    column-gap: 24px;
    margin-top: 18px;
  }
  section,
  .credit {
    break-inside: avoid;
    padding-bottom: 14px;
  }
  h2 {
    margin: 0 0 2px;
    color: var(--accent);
    font-size: 13px;
    font-weight: 600;
  }
  .name {
    display: block;
    min-height: 24px;
    padding: 2px 6px;
    margin-left: -7px;
    border-color: transparent;
    border-radius: 6px;
    background: transparent;
    text-align: left;
  }
  .name[aria-current] {
    background: var(--control);
    font-weight: 600;
  }
  .credit {
    margin: 0;
    color: var(--muted);
    font-size: 11px;
  }
  /* In the line of the bar above, so it covers no picture. */
  .bar strong {
    display: none;
  }
  .close {
    position: fixed;
    top: 12px;
    right: 12px;
    min-height: 34px;
    padding: 5px 14px;
    border-radius: 10px;
    background: var(--glass);
  }
  /* A small window of a computer: every name in sight without scrolling. */
  @media (min-width: 1101px) and (max-height: 860px) {
    img {
      aspect-ratio: 1.9;
      object-fit: cover;
    }
    .body {
      padding-block: 12px 10px;
    }
    .groups {
      margin-top: 14px;
    }
  }
  @media (max-width: 1100px) {
    .cards {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @media (max-width: 720px) {
    dialog {
      inset: 8px;
      scroll-padding: 60px 0 24px;
    }
    /* The dialog covers the bar of the page. Its own bar stays at the top, so Close covers no picture. */
    .bar {
      position: sticky;
      top: 0;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 4px 4px 4px 14px;
      border-bottom: 1px solid var(--line);
      background: rgb(13, 14, 19);
    }
    .bar strong {
      display: block;
      font-size: 15px;
      font-weight: 650;
    }
    .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .body {
      padding: 8px 8px 16px;
    }
    .groups {
      columns: 2 140px;
      column-gap: 12px;
      padding: 0 6px;
    }
    /* As high as a finger needs. */
    .name {
      min-height: 44px;
    }
    .close {
      position: static;
      min-height: 44px;
      padding: 5px 18px;
    }
  }
</style>
