<script lang="ts">
  import type { PaletteId } from '../kinds';
  import { RULES } from './plans';

  let { agents, cells, palette }: { agents: number; cells: number; palette: PaletteId } = $props();

  /** The colours as they look in the picture: thin tubes, thicker ones, the densest places, the tint of young ones. */
  const COLORS: Readonly<Record<PaletteId, readonly [string, string, string, string]>> = {
    nebula: ['blue and teal', 'violet and pink', 'orange', 'teal'],
    ember: ['wine red and rose', 'red and orange', 'gold', 'rose'],
    moss: ['dark sea green', 'mint and light green', 'yellow', 'blue'],
    ice: ['blue and violet', 'light blue', 'almost white', 'violet'],
  };
  const color = $derived(COLORS[palette]);
  const many = $derived(agents.toLocaleString('en'));
  const percent = (share: number) => Math.round(100 * share);
  const { sensor, sensorAdd, step, stepAdd, thick, stepNoise, randomTurn, crowd, look, flight, drift } = RULES;
  /** Cells of a step at most (agents.wgsl). */
  const LONGEST = 8;
</script>

<h3>What you see</h3>
<p>
  An agent is a tiny dot that moves by a few simple rules. It leaves a trail, like a scent, and other agents follow it.
  {many} agents start as a small ball in the dark. Where many go the same way, a tube grows. The ball gets arms, the arms
  branch and join, and soon a net fills the whole space. Then the camera flies into the net.
</p>
<p>
  <strong>Nobody draws the lines first.</strong> The program places the ball and gives every agent the same few rules. The
  agents build the net themselves, and they go on changing it: tubes move, join and vanish.
</p>
<p>
  <strong>Colors</strong> show how much trail there is. Thin tubes are {color[0]}, thicker ones {color[1]}, and the few
  densest places {color[2]}. Young parts have a tint of {color[3]}. Light and shadow, the glow, the stars and the soft
  clouds far behind are there for the look.
</p>
<p>
  The space repeats on all sides, so the flight has no end. The camera turns slowly by itself and keeps to the emptier
  side. Drag to turn it. Inside the net you then fly where you look. The mouse wheel stops the flight: go out until you
  see the whole colony, or close to one tube. The button Pin camera does the same, and a second click goes on with the
  flight.
</p>

<h3>What it is not</h3>
<p>
  This is art. It is no simulation of a real nebula: there is no gas, no gravity and no magnetic field in it. It is no
  simulation of the living slime mold <em>Physarum</em> either. That one creeps over surfaces, looks for food and pumps liquid
  through its tubes. Here is nothing of that, only agents and their trail.
</p>

<h3>The rules</h3>
<p>They come from our flat scene Closed rim, where a net of thick tubes grows behind its rim:</p>
<ul>
  <li>An agent looks around for trail in front of it and turns to the strongest place.</li>
  <li>On a thin trail it goes slowly and looks close by. On a thick trail it goes fast and looks far ahead.</li>
  <li>Many agents may share one place. Each further one there adds less trail.</li>
</ul>
<p>In space we had to change some things:</p>
<ul>
  <li>An agent looks to all sides around its way, not only left and right.</li>
  <li>
    On a thin trail it looks farther and takes longer steps than in the flat scene. Else the threads break into drops.
  </li>
  <li>
    <strong>It can fly out.</strong> Where the trail is thick, some agents leave their tube. They take any direction, fly
    straight for a while and lay a fine thread. Without this, the tubes merge into flat sheets.
  </li>
  <li>
    <strong>A slow stream</strong> carries all agents a little. Without it, the tubes pull themselves straight after a while.
  </li>
</ul>
<details>
  <summary>More exactly</summary>
  <ul>
    <li>The space is a box of {cells} small cells per side. Lengths below are in cells.</li>
    <li>
      An agent reads the trail straight ahead and at six places around that line. They are {sensor} cells away on thin trail,
      and up to {sensor + sensorAdd} on thick trail. A step has {step} cells, and up to {(step + stepAdd).toFixed(1)}.
    </li>
    <li>For thin or thick, one place counts: the one {look} cells ahead. From a trail of {thick} on it is thick.</li>
    <li>The trail that a cell gets grows with the root of the number of its agents. More than {crowd} do not count.</li>
    <li>A flight takes about {flight} steps. The stream carries an agent by about {drift} cells per step.</li>
  </ul>
</details>

<h3>What Monte Carlo is</h3>
<p>
  Monte Carlo is a method, not one equation: let chance decide very often, and add up the results. One draw says little.
  Many draws give a clear picture. The name comes from the casino of Monte Carlo.
</p>
<p>
  Here chance places the agents at the start. Later it makes each step up to {percent(stepNoise)}&nbsp;% shorter or
  longer, but never longer than {LONGEST} cells. It turns an agent anywhere in {percent(randomTurn)} of 100 steps, and it
  says who flies out and where to. One agent shows nothing. The trail of {many} agents shows the net.
</p>
<p>
  But the turn itself is no game of chance here: an agent takes the strongest trail, as in the flat scenes. In the other
  kind, <em>Star web</em>, chance also decides each turn. That is the rule of the Monte Carlo Physarum Machine, and its
  text explains it. There the program lays the lines first.
</p>
