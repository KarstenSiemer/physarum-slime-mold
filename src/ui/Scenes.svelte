<!--
  The dialog Scenes (ADR 0125): twelve scenes with a picture, and below them every scene by its name in its group. It
  holds nothing while it is closed, so the browser loads the pictures only when it opens.
-->
<script lang="ts">
  import { GROUPS, PRESETS, presetById } from '../model/presets';
  import { creditOf } from './rails';
  import { NEBULA_ID, pictureOf, SCENE_PICTURES } from './scene-pictures';
  import { app, getEngine, loadPreset, sceneChanged } from './state.svelte';

  interface Props {
    /** Height of the bar at the top of the page: the dialog lies below it. */
    top: number;
    onnebula: () => void;
  }
  let { top, onnebula }: Props = $props();

  let dialog: HTMLDialogElement | undefined;
  /** The browser gives the focus back to where it was, and then says that the dialog is closed. */
  const close = () => {
    dialog?.close();
  };

  function pick(id: string) {
    close();
    if (id === NEBULA_ID) {
      onnebula();
      return;
    }
    // The scene on screen, picked again: a new run of it.
    if (id === app.scene && !sceneChanged()) getEngine()?.reset();
    else loadPreset(id);
    app.paused = false;
  }

  /** Opens the dialog on the picture of the scene on screen, or on the first picture. */
  function open(el: HTMLDialogElement) {
    dialog = el;
    el.showModal();
    (el.querySelector<HTMLElement>('.card[aria-current]') ?? el.querySelector<HTMLElement>('.card'))?.focus();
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
      close();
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
  <!-- A click beside the dialog closes it, also one on the button that opened it: the target is then the dialog itself. -->
  <dialog
    {@attach open}
    aria-label="Scenes"
    style:--top="{top}px"
    {onkeydown}
    onclose={() => (app.scenes = false)}
    onclick={(ev) => {
      if (ev.target === ev.currentTarget) close();
    }}
  >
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
      </div>
      <!-- The picture of Paris: the licence of its map and its rails asks for the credit with it (ADR 0104). -->
      <p class="credit">Picture of Paris: {creditOf(presetById('city-paris'), true)}</p>
    </div>
    <button type="button" class="close" onclick={close}>Close</button>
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
    /* Less see-through than --glass: the settings below hold much text. */
    background: rgba(13, 14, 19, 0.98);
    color: var(--fg);
  }
  dialog::backdrop {
    background: transparent;
  }
  .body {
    padding: 16px;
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
  .card[aria-current] {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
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
    margin-top: 20px;
  }
  section {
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
  .close {
    position: fixed;
    top: 12px;
    right: 12px;
    min-height: 34px;
    padding: 5px 14px;
    border-radius: 10px;
    background: var(--glass);
  }
  @media (max-width: 1100px) {
    .cards {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @media (max-width: 720px) {
    dialog {
      inset: 8px;
    }
    .cards {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .body {
      padding: 8px 8px 56px;
    }
    .groups {
      columns: 2 140px;
      column-gap: 12px;
      padding: 0 6px;
    }
    /* A finger needs more room. */
    .name {
      min-height: 36px;
    }
    .close {
      inset: auto 16px 16px auto;
      min-height: 40px;
    }
  }
</style>
