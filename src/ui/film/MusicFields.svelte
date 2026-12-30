<!-- The music of a film (ADR 0140): none, one that the app makes, or files of the user. -->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import { lengthText } from './film';
  import { MOODS, type MoodId } from './music';
  import { listen, music, SAMPLE, stopListening, takeFiles } from './music.svelte';
  import { film } from './state.svelte';

  const moods = Object.entries(MOODS) as [MoodId, (typeof MOODS)[MoodId]][];
  const own = $derived(music.id === 'files');
  const seconds = $derived(music.tracks.reduce((sum, t) => sum + t.seconds, 0));
  onDestroy(stopListening);

  function pick(ev: Event & { currentTarget: HTMLInputElement }) {
    void takeFiles([...(ev.currentTarget.files ?? [])]);
    // The same file again is a new choice.
    ev.currentTarget.value = '';
  }
  function another() {
    const again = music.sounds;
    music.tune++;
    if (again) void listen();
  }
</script>

{#if film.canSound === false}
  <p class="help">This browser cannot encode AAC, so the film has no music.</p>
{:else}
  <label class="field">
    <span>Music</span>
    <select bind:value={music.id} onchange={stopListening}>
      <option value="none">None</option>
      <optgroup label="Made by the app">
        {#each moods as [id, { label }] (id)}<option value={id}>{label}</option>{/each}
      </optgroup>
      <option value="files">Your own files</option>
    </select>
  </label>
  {#if own}
    <label class="field">
      <span>Music files</span>
      <input type="file" accept="audio/*" multiple onchange={pick} disabled={music.reading} />
    </label>
    {#if music.reading}
      <p class="help" role="status">Reads the files…</p>
    {:else if music.tracks.length > 0}
      <p class="help" role="status">{music.tracks.map((t) => t.name).join(', ')}: {lengthText(seconds)}</p>
    {/if}
    {#if music.said}<p class="why" role="alert">{music.said}</p>{/if}
    <p class="help">
      They play one after the other, and again from the first one. YouTube looks for music that belongs to others: take
      only what you may use. The files stay on your computer.
    </p>
  {:else if music.id !== 'none'}
    <p class="help">The app makes this music from a number, here tune {music.tune}. It belongs to nobody else.</p>
  {/if}
  {#if music.id !== 'none'}
    <div class="buttons">
      <button
        type="button"
        class="action"
        onclick={() => {
          if (music.sounds) stopListening();
          else void listen();
        }}
        disabled={own && (music.reading || music.tracks.length === 0)}
      >
        {music.sounds ? 'Stop the music' : `Listen for ${SAMPLE} seconds`}
      </button>
      {#if !own}<button type="button" class="action" onclick={another}>Another tune</button>{/if}
    </div>
    <p class="help">The music fades out at the end of the film.</p>
  {/if}
{/if}

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0 8px;
  }
  input[type='file'] {
    max-width: 100%;
  }
</style>
