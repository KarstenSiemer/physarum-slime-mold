<!-- The cross that closes a box over the picture (ADR 0139). -->
<script lang="ts">
  let { label, onclose }: { label: string; onclose: () => void } = $props();
</script>

<button type="button" class="close" aria-label={label} onclick={onclose}>
  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" /></svg>
</button>

<style>
  .close {
    display: grid;
    place-items: center;
    flex: none;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    pointer-events: auto;
  }
  .close:hover {
    background: rgba(255, 255, 255, 0.1);
    color: var(--fg);
  }
  svg {
    width: 12px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  /* A finger needs more room than the cross. */
  @media (pointer: coarse) {
    .close {
      width: 44px;
      height: 44px;
      margin: -8px;
    }
  }
</style>
