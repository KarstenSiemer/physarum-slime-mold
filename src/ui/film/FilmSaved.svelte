<!-- What the last export says, and the text of a saved film for YouTube. `first`: what gets the focus after the export. -->
<script lang="ts">
  import { COPIED, copyText } from '../copy';
  import type { Said } from './state.svelte';

  let { said, first = $bindable() }: { said: Said; first?: HTMLElement | undefined } = $props();

  /** Nothing goes there but the visit: the text waits in the clipboard. */
  const STUDIO = 'https://studio.youtube.com';
  let copied = $state('');
  let [line, button] = $state<(HTMLElement | undefined)[]>([]);
  $effect(() => {
    first = button ?? line;
    // The next export takes this part away: nothing may give the focus to it then.
    return () => (first = undefined);
  });

  async function copy(text: string) {
    copied = await copyText(text);
  }

  /** The text first: the new tab takes the focus, and a page without the focus cannot copy. */
  async function openYouTube(text: string) {
    await copy(text);
    if (copied === COPIED) window.open(STUDIO, '_blank', 'noopener,noreferrer');
  }
</script>

<p class={['said', { saved: said.youTube }]} role="status" tabindex="-1" bind:this={line}>{said.text}</p>
{#if said.youTube}
  {const youTube = $derived(said.youTube)}
  <button type="button" class="action" bind:this={button} onclick={() => void openYouTube(youTube)}>
    Copy text and open YouTube
  </button>
  <button type="button" class="action" onclick={() => void copy(youTube)}>Copy text only</button>
  <span class="help" role="status">{copied}</span>
{/if}
