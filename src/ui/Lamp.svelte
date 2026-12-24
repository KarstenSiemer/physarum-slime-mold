<!--
  A lamp over the picture of a slime circuit (ADR 0121, ADR 0122): dull while it is off, warm with a halo while it is on,
  and half as bright while it is on and its tube is cut (`dim`). A bulb, or the number that the lamp is worth. Its size is that of the box around it.
-->
<script lang="ts">
  import { HALO } from './circuit-text';

  const { on, dim = false, worth }: { on: boolean; dim?: boolean; worth?: number | undefined } = $props();
  const halo = HALO.map(([share, color]) => `${color} ${share * 100}%`).join(', ');
</script>

<span class="lamp" class:on class:dim>
  <span class="halo" style:background="radial-gradient(closest-side, {halo})"></span>
  <svg viewBox="0 0 40 40">
    <circle class="glass" cx="20" cy="20" r="18" />
    {#if worth === undefined}
      <path
        class="line"
        d="M15.4 24.2c0-2-3.4-3.6-3.4-8a8 8 0 0 1 16 0c0 4.4-3.4 6-3.4 8zM16 27.4h8M17.4 30.4h5.2M17.4 17l2.6 2.4 2.6-2.4M20 19.4v4.6"
      />
    {:else}
      <text x="20" y="21" text-anchor="middle" dominant-baseline="central">{worth}</text>
    {/if}
  </svg>
</span>

<style>
  .lamp {
    position: absolute;
    inset: 0;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .halo {
    position: absolute;
    inset: -220%;
    border-radius: 50%;
    opacity: 0;
    transition: opacity 0.6s ease;
  }
  .glass {
    fill: rgba(28, 27, 32, 0.94);
    stroke: #8b8880;
    stroke-width: 1.6;
    transition:
      fill 0.6s ease,
      stroke 0.6s ease;
  }
  .line {
    fill: none;
    stroke: #a5a299;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: stroke 0.6s ease;
  }
  text {
    fill: #a5a299;
    font-size: 21px;
    font-weight: 700;
    transition: fill 0.6s ease;
  }
  .on .halo {
    opacity: 1;
  }
  .on .glass {
    fill: #fff3cf;
    stroke: #ffc24a;
  }
  .on .line {
    stroke: #6b4300;
  }
  .on text {
    fill: #5a3800;
  }
  .on.dim .halo {
    opacity: 0.4;
  }
  .on.dim .glass {
    fill: #c9b27a;
    stroke: #b98f3c;
  }
</style>
