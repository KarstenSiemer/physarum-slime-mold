<!-- What every film asks for: its size, its length and the fade. The fields of its card stand between them. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { SIZES, sizeText, type Fade, type SizeId } from './film';
  import FilmRange from './FilmRange.svelte';
  import { LENGTH } from './state.svelte';

  interface Props {
    size: SizeId;
    seconds: number;
    fade: Fade;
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
<FilmRange label="Length" limits={LENGTH} unit="seconds" bind:value={seconds} />
{@render children()}
<label class="field">
  <span>Fade</span>
  <select bind:value={fade}>
    <option value="none">None</option>
    <option value="end">Into black at the end</option>
    <option value="both">Out of black and into black</option>
  </select>
</label>
<p class="help">A fade takes 2.5 seconds. With both the film repeats without a hard cut.</p>
