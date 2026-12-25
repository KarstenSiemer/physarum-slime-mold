<script lang="ts">
  import type { PaletteId } from '../kinds';
  import { RULES } from './plans';

  let { agents, palette }: { agents: number; palette: PaletteId } = $props();

  /** The colours of a palette in words: thin tubes, thicker ones, the thickest, young ones (plans.ts). */
  const COLORS: Readonly<Record<PaletteId, readonly [string, string, string, string]>> = {
    nebula: ['blue', 'violet and rose', 'orange', 'teal'],
    ember: ['wine red', 'rust', 'orange and gold', 'rose'],
    moss: ['dark green', 'bright green', 'gold', 'blue'],
    ice: ['steel blue', 'ice blue', 'white', 'violet'],
  };
  const color = $derived(COLORS[palette]);
  const many = $derived(agents.toLocaleString('en'));
  const percent = (share: number) => Math.round(100 * share);
  const { sensor, sensorAdd, step, stepAdd, randomTurn, stepNoise, look, flight } = RULES;
</script>

<h3>What you see</h3>
<p>
  {many} agents start as a small ball in the dark. They lay a trail and follow the trail of the others. Where many go the
  same way, a tube grows. The ball gets arms, the arms branch and join, and soon a net fills the whole space. Then the camera
  flies into the net.
</p>
<p>
  <strong>Nobody draws the lines first.</strong> The program places the ball and gives every agent the same few rules. The
  agents build the net themselves, and they go on changing it: tubes move, join and vanish.
</p>
<p>
  <strong>Colors</strong> show how much trail there is. Thin tubes are {color[0]}, thicker ones {color[1]}, and the
  thickest
  {color[2]}. Young parts are a little {color[3]}. Light and shadow, the glow, the stars and the soft clouds far behind
  are there for the look.
</p>
<p>
  The space repeats on all sides, so the flight has no end. The camera follows a planned way and leans to the emptier
  side. Drag to look around.
</p>

<h3>The rules</h3>
<p>They come from our flat scene Closed rim, where a net of thick tubes grows behind its rim:</p>
<ul>
  <li>
    On thin trail an agent creeps and looks near. On thick trail it runs and looks far: up to {sensor + sensorAdd} cells ahead
    in place of {sensor}, with steps up to {Math.round((step + stepAdd) / step)} times as long.
  </li>
  <li>It looks for thick trail {look} cells ahead of it.</li>
  <li>Many agents may share a cell. Each further one in a cell adds less trail.</li>
</ul>
<p>In space three things differ:</p>
<ul>
  <li>
    An agent looks straight ahead and to six places around that line, not only left and right. It turns to the strongest
    one. On thin trail it also looks farther ahead than in the flat scene.
  </li>
  <li>
    <strong>It can fly out.</strong> Where the trail is thick, some agents leave their tube: they take any direction,
    fly straight for about {flight} steps and lay a fine thread. In our first tests, too few of these flights gave flat sheets
    in place of tubes.
  </li>
  <li>
    <strong>A slow stream</strong> carries all agents a little. Without it, the tubes pulled themselves straight after a while.
  </li>
</ul>

<h3>What Monte Carlo is</h3>
<p>
  Monte Carlo is a method, not one equation: let chance decide very often, and add up the results. One draw says little.
  Many draws give a clear picture. The name comes from the casino of Monte Carlo.
</p>
<p>
  Here chance places the agents at the start. Later it makes each step up to {percent(stepNoise)}&nbsp;% longer or
  shorter, it turns an agent anywhere in {percent(randomTurn)} of 100 steps, and it says who flies out and where to. One agent
  shows nothing. The trail of {many} agents shows the net.
</p>
<p>
  But the turn itself is no game of chance here: an agent takes the strongest trail, as in the flat scenes. In the other
  kind, <em>Star web</em>, chance also decides each turn. That is the rule of the Monte Carlo Physarum Machine, and its
  text explains it. There the program lays the lines first.
</p>

<h3>What it is not</h3>
<p>
  This is art. It is no simulation of a real nebula: there is no gas, no gravity and no magnetic field in it. It is no
  simulation of the living slime mold <em>Physarum</em> either. That one creeps over surfaces, looks for food and pumps liquid
  through its tubes. Here is nothing of that, only agents and their trail.
</p>
