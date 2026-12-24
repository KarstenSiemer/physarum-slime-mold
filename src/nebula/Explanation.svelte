<script lang="ts">
  import { EXPONENT, turnChance } from './rule';
  import { DEFAULTS } from './sizes';

  let { agents }: { agents: number } = $props();

  // The example of the text, from the rule that the agents run: the trail at the side is twice as strong.
  const twice = 2 ** EXPONENT;
  const percent = Math.round(100 * turnChance(1, 2));
</script>

<h3>What you see</h3>
<p>
  Points in space give off a scent that attracts agents. {agents.toLocaleString('en')} agents fly between them, and each leaves
  light. Where many fly the same way, a bright thread appears. The points come from a random number, the seed: some lie in
  knots, others on the lines between near knots. The agents find these lines by the scent.
</p>
<p>
  <strong>Cold colors</strong> (teal, blue, violet) are threads with much empty space around them, and violet ones are
  far away. <strong>Warm colors</strong> (rose, orange) are regions with many agents. The densest threads shine almost white.
  The glowing stars are the knots, and the fine dust is single agents. The soft clouds are the same agents once more, as a
  wide blur. We bend the clouds into folds for the look.
</p>

<h3>Why it looks like a nebula</h3>
<p>
  <em>Physarum</em> joins its food with thin tubes. Clouds of gas in space also have thin threads and dense knots. So the
  pictures look alike, but the causes differ: in a real nebula, flows, gravity and magnetic fields shape the gas. This view
  computes none of them. It is art, no simulation of a real nebula.
</p>
<p>
  Many agents may share a cell here, as in the scenes of agents that share cells. A thread is bright because many agents
  fly on it.
</p>

<h3>What Monte Carlo is</h3>
<p>
  Monte Carlo is a method, not one equation: let chance decide very often, and add up the results. One draw says little.
  Many draws give a clear picture. The name comes from the casino of Monte Carlo.
</p>

<h3>How both come together</h3>
<p>
  The slime mold of the scenes reads three sensors and turns to the strongest trail. Here an agent compares only two
  places: straight ahead (<var>d</var><sub>0</sub>) and one random direction, at most {DEFAULTS.cone} degrees to the side
  (<var>d</var><sub>1</sub>). Then chance decides:
</p>
<p class="formula">
  chance to turn = <var>d</var><sub>1</sub><sup><var>s</var></sup> / (<var>d</var><sub>0</sub><sup><var>s</var></sup> +
  <var>d</var><sub>1</sub><sup><var>s</var></sup>)
</p>
<p>
  <var>s</var> says how strictly an agent prefers the stronger trail. In this view <var>s</var> = {EXPONENT}. When the
  trail at the side is twice as strong, the agent turns in {twice} of {twice + 1} cases ({percent}&nbsp;%). When both
  are equal, it turns in half of the cases.
</p>
<p>
  Astronomers use this method, the Monte Carlo Physarum Machine, to look for the threads between galaxies (<a
    href="https://arxiv.org/abs/2204.01256"
    target="_blank"
    rel="noreferrer"
  >
    Elek and others 2022
  </a>,
  <a href="https://arxiv.org/abs/2003.04393" target="_blank" rel="noreferrer">Burchett and others 2020</a>). The code
  for the browser and the points are ours. No data from the sky is in this picture.
</p>

<style>
  h3 {
    margin: 16px 0 6px;
    font-size: 14px;
  }
  h3:first-child {
    margin-top: 0;
  }
  p {
    margin: 0 0 8px;
  }
  .formula {
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--control);
    text-align: center;
    line-height: 1.9;
  }
  sub,
  sup {
    font-size: 0.75em;
    line-height: 0;
  }
  a {
    color: var(--accent);
  }
</style>
