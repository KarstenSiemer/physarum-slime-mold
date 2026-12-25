<!-- What every film asks for: its size, its length and the fade. The fields of its card stand between them. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { SIZES, sizeText, type SizeId } from './film';
  import FilmRange from './FilmRange.svelte';
  import { LENGTH } from './state.svelte';

  interface Props {
    size: SizeId;
    seconds: number;
    fade: boolean;
    sizes: readonly SizeId[];
    children: Snippet;
  }
  let { size = $bindable(), seconds = $bindable(), fade = $bindable(), sizes, children }: Props = $props();
</script>

<label class="field">
  <span>Size</span>
  <select bind:value={size}>
    {#each sizes as id (id)}<option value={id}>{sizeText(SIZES[id])}</option>{/each}
  </select>
</label>
<FilmRange id="seconds" label="Length" limits={LENGTH} unit="seconds" bind:value={seconds} />
{@render children()}
<label class="check"><input type="checkbox" bind:checked={fade} /> Fade in and out of black</label>
<p class="help">The first and the last 2.5 seconds. The film then repeats without a hard cut.</p>
