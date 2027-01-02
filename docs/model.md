# The model: the rules in force

Status: the rules of `main`; a pull request that changes a rule changes this file too (ADR 0030). This file states what
the simulation computes, as mathematics, for both models, both orders of a step and both backends. The ADRs hold the
reasons and the history; each section names its ADR. How close the model comes to the organism:
[fidelity.md](fidelity.md). The GPU implementation (buffers, tiles, the sort of the agents): [design.md](design.md).
Decision: [ADR 0030](adr/0030-model-specification-and-fidelity.md).

The code is the truth. If this file and the code differ, one of them has a bug: fix it, and change this file in the
same pull request.

## 1. Notation

- **Grid**: W × H cells. A cell is x = (i, j) with integer i, j. A position is a point p in cells (floats); its cell is
  ⌊p⌋, the floor of each coordinate (`cellOf`, `shaders/common.wgsl`). Jones rounds to the nearest cell (p. 132): the
  same rule with the cell centres at i + ½.
- **Arena Ω**, by the boundary:
  - _wrap_: every cell, with indices taken modulo W and H (a torus);
  - _box_: every cell of the grid; a cell outside the grid is not in Ω;
  - _dish_: the cells whose centre lies within R = 0.945 · min(W, H) / 2 of the centre of the grid (`DISH_FILL`).
- **Walls 𝒲**: cells of Ω whose wall byte is at least 128. **Open cells** O = Ω ∖ 𝒲.
- **Sites S** of the diffusion: S = Ω in the Jones model, S = O in the extended model (section 6.3).
- **N(x)**: the 3 × 3 block around x, wrapped on the torus. **N_w(x)**: the block of w × w cells around x, for an odd
  side w; N_3 = N.
- **Step k**: the k-th call of the step; the counter is 0 after a reset.
- **Strains** s = 0 … 3, with the trail lane of the same number. **u** is a uniform random number in [0, 1).
- Angles are degrees in the panel and radians in the shaders. d(a) = (cos a, sin a) is the unit vector of a heading.

## 2. The models

The panel offers three (ADR 0138): Slime mold, Extended and Jones. A setting stores only two, `jones` and `extended`
(ADR 0022, ADR 0044). Slime mold is `extended` with the joined rules on (8.9): `ruleSet()` in `src/model/params.ts` works
it out from the settings. The table `JOINED_MODEL` there holds what it fixes, and `toJoined()` sets it:

- fixed: agents share cells, the flow over 8 neighbours with the base conductance 0.005 (8.9) and the full level 1, move
  first, one diffusion pass, covered food that releases 0.001 of its scent (6.5); no growth by windows, no rules of stage 4, no
  trail saturation, and no random shrinkage.
- free, with these values at the start: 1.2 agents per cell, Capacity 1.68, food strength 0.03, scent decay 0.1, Flow
  strength 24, Supply reach 2,200 cells on a grid of 896 (8.8), Growth on the trail 0.01, Slime life time 144 h, Slime
  repels 0.08, and the agent of the scene Closed rim.

25 of the 53 scenes start on Slime mold (ADR 0147 and ADR 0149 list them). 20 start on Extended: several strains, Tokyo with light,
the Crown of veins, Japan, the circuits and the looks. 8 start on Jones: his patterns, the Coarsening network,
the Voronoi diagram and Electrotaxis. A scene that moved keeps its settings of before in `earlier`. All numbers of this
file about the Maze, Tokyo, Food ring and the Y-maze from before ADR 0143 are of these versions of before.

A link from before these three choices can hold other values of the fixed ones. They run as the link says, and the panel
names them.

Every scene runs on every model with a full set of values (ADR 0144). Where a scene has none for a model, `derive()` in
`src/model/derive.ts` makes them: the scene gives the arena, the start and the strains, and the model gives all else. Only between Jones and Extended the values of a scene with one agent per cell stay, but for the Mean window, which is always 3 on Extended.

The two stored models differ in this. `jonesFits()`, `asJones()` and `constrain()` in
`src/model/params.ts` and `packParams()` in `src/engine/pack.ts` hold the differences.

| Rule                     | Jones                                            | Extended                                               |
| ------------------------ | ------------------------------------------------ | ------------------------------------------------------ |
| Strains                  | 1                                                | 1 to 4, each with a share of the population            |
| Weight of the trails     | own trail +1 (attraction) or −1 (chemorepulsion) | a table A[s][l] from −2 to +2                          |
| Weight of the food scent | the weight of the own trail                      | w_F per strain                                         |
| Light                    | a repellent source, weighed as the own trail     | lit cells release a repellent; weight w_L per strain   |
| Scent decay              | the strain's decay                               | a setting of its own                                   |
| Source scale g           | 1                                                | keeps the plateau of a food at every scent decay (6.4) |
| Trail saturation K       | off                                              | optional, K ≥ 1                                        |
| Diffusion passes         | 1                                                | 0 to 4                                                 |
| Mean window              | 3 to 15 cells a side, odd (ADR 0046)             | 3 × 3                                                  |
| One agent per cell       | on                                               | optional                                               |
| Walls in the diffusion   | part of the lattice: they diffuse and decay      | sinks that hold 0                                      |
| A wall on a sensor's way | not checked                                      | the sensor reads blocked                               |
| The cut tool             | moves agents anywhere, keeps trail and scent     | moves agents back into their colony, clears the wound  |
| Flow in the tubes        | never                                            | optional, a flow for each strain                       |
| Growth and shrinkage     | optional                                         | optional                                               |
| The rules of stage 4     | never                                            | optional, with growth and the flow (6.10)              |
| Rules of shared cells    | never                                            | optional, without one agent per cell (6.12, 7.8)       |
| The joined rules         | never                                            | optional, with shared cells and the flow (8.9)         |
| Slime repels             | never                                            | optional, with a Slime life time (6.13)                |

One strain, one agent per cell, one diffusion pass and an own weight of ±1 are required: a Jones model without one of
them becomes extended (`jonesFits()`). The other values of the Jones column are bound: `constrain()` resets them
(`asJones()`), and `packParams()` packs Jones' values whatever the settings hold. The mean window is bound the other
way: the extended model resets it to 3 (`asExtended()`), and `meanWindowOf()` gives 3 there whatever the settings
hold. Walls, light and the cut change no
model. In the Jones model the trail plus the food scent minus the repellent is Jones' one trail map, and drawn light
is a repellent source of it (section 6.4). In both models the cut
moves the agents of its wound only while growth does not run; while growth runs it kills them (7.1, ADR 0039). The
Jones model moves them to random points of the grid, and the extended model back into their colony (7.2, ADR 0131).

## 3. Units and scales

- Lengths are in cells, times in steps. Jones gives his lengths in cells too, so his scenes run on the lattice of their
  figure (ADR 0026).
- The flow defines a physical time: 30 steps are one minute, so a step is 2 s (ADR 0029, decision 10). The life time
  of the slime has the same scale, with the flow and without it (section 6.9). The other rules have no time scale.
- On Extended a cell is 0.537 mm in the Tokyo scene (17 cm on 316 cells, `src/model/tokyo.ts`), and so in the Y-maze and
  in Slime everywhere (`src/model/y-maze.ts`).
- On Slime mold a cell is 0.077 mm: 13.04 cells are 1 mm (7 cells for each cell of Tokyo on Extended; ADR 0147). The
  grid of a scene is the size of its experiment times this scale. Where the experiment has no size, the grid has twice
  the cells of before along each side. The maps do not fit: the land of Tokyo is 0.29 times as wide as in the
  experiment.
- The trail and the scent are in units of deposit: an agent adds depT per successful move.

## 4. State

**An agent** has a position p (cells, float), a heading θ (radians, in [0, 2π)), a strain s, an alive bit and an id.
The id is its slot at the start and never changes. The model reads the id, never the slot in the buffer, so the sort
of the agents changes no result (ADR 0005). The buffer holds N agents, alive and dead: N = round(capacity · cells),
where cells is W · H, or min(W, H)² in a dish (`src/engine/sizing.ts`).

**The fields** (per cell):

| Symbol  | Field                                                                                  | Range     |
| ------- | -------------------------------------------------------------------------------------- | --------- |
| T_l     | trail of lane l, l = 0 … 3                                                             | ≥ 0       |
| C_F     | food scent                                                                             | ≥ 0       |
| C_L     | light repellent                                                                        | ≥ 0       |
| w, f, λ | wall, food and light bytes of `env`, read as byte / 255                                | [0, 1]    |
| ε⁺, ε⁻  | 1 where the electrode byte of `env` holds a cathode (ε⁺) or an anode (ε⁻), section 6.7 | 0 or 1    |
| n_l     | agents of strain l whose move ended in the cell in this step                           | integers  |
| occ     | alive agents in the cell after the moves; on a growth step after its deaths and births | integers  |
| D_s     | flow memory of strain s (flow only, section 8); up to 10 with the joined rules (8.9)   | [1e-4, 1] |
| B_s     | tube body of strain s (flow only, section 8); its lane holds the wall age too (8.9)    | [0, 1]    |
| G_s     | conductivity of the flow of strain s (flow only); up to 10 with the joined rules       | [0, 4]    |
| P_s,k   | pressure of the flow of strain s in lane k = 0 … 3 (flow only)                         | float     |
| E, N    | smell of new food of strain s and its news in the tubes (joined rules only, 8.9)       | [0, 1000] |
| S       | stamp of the slime, one for all strains (extended model only, section 6.9)             | integers  |
| A       | amount of slime, one for all strains (extended model only, section 6.9)                | 0 … 4095  |
| Θ       | territory: bit s while the cell lies in the territory of strain s (section 6.10)       | bits 0–3  |
| O       | owners: bit s for an alive agent of strain s after the moves and births (6.10)         | bits 0–3  |

Lanes without a strain have deposit and keep 0, so they hold 0 after one step. The flow has its fields for each strain
of the settings, at most 4 (`flowStrains()` in `src/engine/flow.ts`). Settings with another number of strains get a new
state of the flow at their next step: fresh ground for every strain, also for the strains that stay. The app resets the
run when the number of strains changes (`apply()` in `src/engine/engine.ts`).

## 5. One step

A scene on Jones runs the order of its paper (ADR 0027): the five patterns of Jones 2010 **move first** (Jones 2010,
p. 133), and so do his three other scenes in their version on Jones. Every scene on Slime mold moves first (ADR 0133),
and so do Closed rim and Siege (ADR 0110, ADR 0112). Every other scene and the default settings **sense first** (Jones
2011, p. 1350; Fogleman 2020).

A step runs these passes (`encodeStep` in `src/engine/sim.ts` and `src/engine/gl/sim.ts`):

1. **Agent pass**, one thread per agent (section 7). It reads the fields as the last step left them, and the occupancy
   and the flow memory of the last step, each agent the flow memory of its own strain.
2. **Growth and shrinkage**, only on the steps of their intervals, only with one agent per cell (section 9).
3. **Diffusion**, one or more passes over the grid (section 6). It adds the deposits n_l of this step.
4. **The repellent of slime**, only while Slime repels is above 0 (section 6.13). It reads the stamps of the step before.
5. **Stamps and amounts of the slime**, only in the extended model while the Slime life time is above 0 (section 6.9).
   It reads the trail of every strain after the diffusion.
6. **Flow**, only while it is on (section 8). It runs once per strain and reads the trail of that strain after the
   diffusion.
7. **The push of the territory**, only while the rules of stage 4 run (section 6.10). It reads the owners, which a
   pass fills from the agents after the moves and the births of the step.

The two orders differ in when the agents sense, and in where the diffusion adds the sources:

- **Move first**: X^k = keep · M^N(X^(k−1)) + Q^k. The fields then hold the map after the diffusion plus the deposits
  of the moves. In step k+1 the agents first sense and turn on this map, then move. So the code's step k is Jones'
  sensory stage of step k − 1 plus his motor stage of step k. In step 0 after a reset no agent senses: it moves with
  its start heading, as in Jones' first step.
- **Sense first**: X^k = keep · M^N(X^(k−1) + Q^k). Every step senses, the first one too.

Here X is a field, Q^k its sources in step k, M the mean (3 × 3, or the mean window of the Jones model, section 6.1)
and N the number of passes (section 6.2).

## 6. The fields

ADR 0007, 0022, 0027, 0046. Code: `shaders/diffuse.wgsl`, `gl/glsl/diffuse.frag`, `sourceScale()` in
`src/engine/pack.ts`, `diffusePlan()` in `src/engine/sizing.ts`.

### 6.1 The mean

M f(x) = 1_S(x) · (1/w²) · Σ_{y ∈ N_w(x)} 1_S(y) · f(y).

The side w of the window is 3 in the extended model. In the Jones model it is the setting Mean window: 3, 5, 7, 9, 11,
13 or 15. It is 15 in the scene Electrotaxis (ADR 0047), 5 in the scene Voronoi diagram (ADR 0048) and 3 in every
other scene (ADR 0046). Jones 2010 uses 3 × 3; his later papers use larger windows (5 × 5 as a rule: Jones and
Adamatzky 2015, arXiv:1503.06973, p. 7; 15 × 15: Tsuda, Jones et al. 2011, arXiv:1204.1752, p. 10).

The divisor is w², the number of cells of the window, at every site. A cell outside S counts 0 and holds 0. So trail
that reaches a closed edge, a dish's rim, or a wall of the extended model is lost (absorbing edges, Jones 2011). A
site within (w − 1) / 2 cells of a closed edge loses trail in every step.

The same mean feeds the trail and both scents, so in the Jones model the food scent spreads with the window of the
trail (section 6.4). The window does not stop at a wall of the Jones model: the wall is a site, and so are the cells
behind it. A window above 3 crosses a wall that is thinner than (w − 1) / 2 cells in one step.

**How the code sums.** For w = 3 one dispatch sums the 9 cells (entry point `diffuse`), the code before ADR 0046.
For w > 3 two dispatches run (entry point `box`): the first writes, at every cell of the grid's rectangle, a sink
too, the sum of 1_S · f along the row of the window; the second sums those sums along the column of the window and
multiplies by 1/w². A row outside a closed grid counts 0. In exact arithmetic that is the sum over N_w(x); in float32
it rounds apart from a sum over the window cell by cell, by a few units in the last place.

### 6.2 The update of one step

The diffusion runs N passes (the setting Diffusion passes; the Jones model always runs 1). The last pass multiplies by
keep_l = 1 − decay_l for the trail and keep_C = 1 − d_C for the scent. With N = 0 one pass runs without the mean.

The sources of step k, on open cells only:

- deposit: E_l^k(x) = 1_O(x) · depT_l · n_l^k(x); with a Crowd limit a root stands in place of n_l^k (section 6.12);
- food: F^k(x) = 1_O(x) · f(x) · 255 · wProj · g · κ^k(x), with κ for covered food (section 6.5);
- light: L(x) = 1_O(x) · λ(x) · 255 · wLight · g. In the Jones model it is the source of a repellent (section 6.4).
- electrodes (ADR 0047): X⁺(x) = 1_O(x) · ε⁺(x) · 255 · wElec · g for a cathode and X⁻(x) = 1_O(x) · ε⁻(x) · 255 ·
  wElec · g for an anode. The cathode releases into the food scent and the anode into the repellent: where the
  formulas below say (F^k, L), the code adds (F^k + X⁺, L + X⁻). Covered food does not reduce X⁺ (section 6.5).

With the cut mask Z^k (0 in a wound of the extended model, 1 elsewhere, section 6.6):

- **Move first**: T_l^k = keep_l · M^N(Z^k · T_l^(k−1)) + Z^k · E_l^k, and C^k = keep_C · M^N(Z^k · C^(k−1)) +
  Z^k · (F^k, L). The sources come after the decay, in the last pass.
- **Sense first**: T_l^k = keep_l · M^N(Z^k · (T_l^(k−1) + E_l^k)), and the scent the same with F^k and L. The sources
  come before the mean, in the first pass.

Moving first, the last pass multiplies the sum by keep/9 in one factor, as Metal folds it, written out on both backends
(ADR 0027, decision 23). Sensing first, it takes the mean and then the decay, as the code before ADR 0027 did
(decision 28). The two orders therefore round apart in float32. With a mean window above 3 both orders multiply the
sum by keep/w² in one factor (ADR 0046).

**Mass.** On the torus M keeps the sum, so Σ T^k = keep · Σ T^(k−1) + depT · Σ n^k moving first, and keep · (Σ T^(k−1) +
depT · Σ n^k) sensing first; with a Crowd limit Σ q(n^k) stands in place of Σ n^k (section 6.12). Closed edges
and walls of the extended model take mass away.

**Steady state.** Inside a large food, C* = F / d_C moving first and (1 − d_C) · F / d_C sensing first.

### 6.3 Boundaries and walls

- _wrap_: the mean, the sources and every window wrap.
- _box_ and _dish_: cells outside Ω are sinks (they count 0 and hold 0).
- **Walls, Jones model**: part of the lattice. They take the mean and the decay like any cell, but no deposit, food or
  light. A sensor on a wall cell reads blocked. A mean window above 3 reads the cells behind a thin wall (6.1).
- **Walls, extended model**: sinks.
- Food or light painted onto a wall has no effect: the wall byte wins.

### 6.4 Food and light scent

- The source scale g: g = 1 in the Jones model. In the extended model g = d_C / 0.1 moving first and g = (d_C / (1 −
  d_C)) / (0.1 / 0.9) sensing first (`emissionScale()` in `src/model/params.ts`). So a large food reaches the same
  plateau at every scent decay: 255 · wProj · 10 moving first and 255 · wProj · 9 sensing first. At d_C = 0.1, g = 1 in
  both orders.
- Scent decay: d_C is the setting Scent decay in the extended model, and the decay of the strain in the Jones model.
- **Jones' one map.** In the Jones model the trail and the food scent have the same mean, the same sites, the same
  decay and the same pass for their sources, and the agent weighs both with its own weight ±1. The update is linear, so
  T_0 + C_F follows Jones' update of one trail map with the sources depT · n + f · 255 · wProj.
- **A repellent in Jones' one map** (ADR 0044). Jones' papers project a repellent, such as salt or a current source,
  as a source below 0 onto the same lattice (Jones and Adamatzky 2015, Sec. 4.1; Tsuda et al. 2012, p. 10). In the
  Jones model a lit cell is such a source. The app keeps the repellent above 0 in its own field C_L, with the mean, the
  sites, the decay and the pass of the trail, and the sensors subtract it with the own weight (7.3). So
  J = T_0 + C_F − C_L follows Jones' update of one map with the sources depT · n + f · 255 · wProj − λ · 255 · wLight,
  and a sensor reads A[0][0] · J. J falls below 0 near a repellent: no field is clamped. The panel calls wLight
  Repellent strength in the Jones model. Jones' own rule for light is another one (Jones and Adamatzky 2012, p. 7: a
  lit agent's sensors read less), and the app does not have it.
- **Electrodes** (ADR 0047). Tsuda, Jones et al. 2011 (p. 10) model an electric current in the same map: a current
  sink projects +255 and a current source −255 at every step, and the map takes the mean of 15 × 15 cells. A cathode of
  the Electrode tool is such a sink and an anode such a source: in the Jones model J takes + ε⁺ · 255 · wElec −
  ε⁻ · 255 · wElec, and wElec = 1 (the setting Electrode strength) gives the paper's ±255. The app keeps the cathode's
  part in C_F and the anode's part in C_L, as it keeps food and the repellent. In the extended model that is this
  app's reading: the two parts have the source factor g and the scent decay, and a strain weighs them with w_F and
  w_L. An electrode is no food: it is no site of the flow (8.2), covered food does not reduce it (6.5), and the start
  layout Food does not count it (10). An electrode on a wall cell releases nothing, as food there.
- A GPU test steps a float64 map of Jones' rule beside the GPU and finds J within a relative error of 1e-5 of it
  (`sim.gpu.test.ts`, "keep trail + scent − repellent equal to Jones' one trail map"). With Jones' values (scent decay
  0.1, w_F = w_L = the own weight) the extended model gives the same bytes as the Jones model with a repellent ("run a
  repellent in the Jones model as the extended model with Jones' values does").

### 6.5 Covered food

Adamatzky and Jones 2010. A food cell releases φ times its scent while plasm covers it: κ(x) = φ if f(x) > 0 and a cell y ∈ N(x) ∩ Ω
of its 3 × 3 block holds plasm, else κ(x) = 1. Light and electrodes are never reduced. The factor applies in the pass that adds the
sources.

- With one agent per cell, y holds plasm if an agent is in it after the moves (on a growth step: after its deaths and births).
- Where agents share cells, y holds plasm if an agent of any strain left a deposit there in this step (ADR 0153). The step counts the
  deposits anyway. Without the joined rules each living agent leaves one when it moves. With them an agent on a starved tube leaves one only now and then (8.9).
- Slime mold always has the rule, with φ = 0.001 (`JOINED.covered`), and reads no setting. In the other models it is a switch, with φ the
  setting Covered food factor (default 0.001). Of their scenes only the Slime gate has it on.

### 6.6 The cut in the fields

The wound is the disc of the brush: cells whose centre lies closer to the tool than its radius (the nearest copy on the
torus). In the extended model every trail lane and both scent fields of the wound are set to 0 before the step's
diffusion, and the wound takes no source, in every step while the tool is held. Neighbours then diffuse back in. In the
Jones model the cut leaves the fields as they are (Jones 2010, p. 148).

### 6.7 Painted food, light, walls and electrodes

A brush stroke paints the cells of Ω whose centre lies within its radius r of the stroke (r ≥ 0.75 cells; a stroke of
the user on steps of 1/16 cell). Wall: the wall byte 255, food and light 0. Food: the food byte 255. Light: max(old, 255
· t² (3 − 2t)) rounded to a byte, with t = clamp((d − r) / (0.3 r − r), 0, 1) at the distance d from the stroke: 255
within 0.3 r, 0 at r. The shaders write this step out, because GLSL ES 3.00 leaves smoothstep undefined with its first
edge above its second (ADR 0007, amendment of 2026-11-13). Erase: all bytes 0 (`shaders/paint.wgsl`,
`gl/glsl/paint.frag`, CPU reference `lightByte()` in `brush.ts`). The Slime tool writes no byte of `env`: it paints the
slime field, and an erase and a wall also clear that field in their cells (6.9). A start spot of a scene paints nothing
(section 10).

A dab of light with a radius of 2.5 cells on the centre of a cell holds bytes that sum to 2,243: 0.977 of 3 × 3 cells
of the full byte. The scene Voronoi diagram paints its repellent dots so, in place of the hard dots of 3 × 3 cells of
its paper (ADR 0048).

An electrode (ADR 0047) has the fourth byte of the cell: an anode writes 128 and a cathode 255, with the hard edge of
food, and leaves the other bytes. So a cell holds one pole at most, and the pole painted last. A wall and an erase set
the byte to 0. The passes read a byte above 191 as a cathode and any other byte above 0 as an anode (`POLE_BYTE` in
`src/engine/types.ts`; CPU reference `paint-reference.ts`).

The view does not draw a pole from this byte. The brush also writes the distance to the outline of the cathodes and
of the anodes into a buffer of the renderer, and the view draws each pole from these distances as a lit stud
(ADR 0058; [design.md](design.md), sections 3 and 5). No rule reads that buffer.

### 6.8 Trail saturation K

In the extended model with K ≥ 1, a sensor reads each trail lane as σ_K(t) = t / (1 + t / K) before it weighs it. K
acts on the sensors only: not on the deposit, the diffusion or the scent (ADR 0022, decisions 15 to 17). K is 0 in
every scene.

### 6.9 The slime field

ADR 0055 and ADR 0057. Code: `shaders/slime.wgsl`, `shaders/amount.wgsl`, `gl/glsl/slime.frag`, `gl/glsl/amount.glsl`,
`src/engine/slime.ts`; the brush in `shaders/slime-paint.wgsl` and `gl/glsl/slime-paint.frag`; CPU reference
`src/engine/slime-reference.ts`.

Slime is the layer that a plasmodium leaves on its ground. Only the extended model has the slime field. It is one field
for all strains. It says where a colony was, when it was there last, and how much slime it built there. Two rules read
it: the avoidance of slime (8.7, ADR 0088), while the rules of the growth front run, and Slime repels (6.13, ADR 0134).
In every other run only the picture reads it (ADR 0055, decision 1).

- **A cell holds plasm** in a step when the trail of at least one strain of the settings, as the diffusion of that
  step leaves it, is at or above the low level of that strain: T_s ≥ 0.2 · u_s (section 8.1). The test is the same
  with the flow and without it.
- **The stamp.** The field holds one unsigned 32-bit integer S per cell: 0 for a cell without a stamp, else the number
  of a step plus 1. The first step of a run has the number 0. In step k every cell that holds plasm gets S ← k + 1.
  Every other cell keeps its S. A wall and a cell outside the arena never get a stamp: the diffusion leaves no trail
  there (6.3), and every low level is above 0.
- **The life time** L is the setting Slime life time in hours times 1,800 steps, as a whole number (section 3). With
  L = 0 the model has no slime: the pass of the stamps does not run, and the field keeps what it holds.
- **A cell has slime** for a reader in step k while S ≠ 0 and k + 1 − S < L. The age of the slime is k + 1 − S: 1 for
  a cell that held plasm in step k − 1, and 0 for a stamp that the Slime tool wrote since that step. A change of the
  setting acts on all slime at once.
- **The amount** (ADR 0057). The field holds a second whole number A per cell, from 0 to 4,095: how thick the slime
  is that the plasm built there. Only the picture reads it, and it shows A / 4,095 · (1 − age / L): slime gets thinner
  in a straight line until its life time is over. In step k a cell that holds plasm gets, in this order:
  - what is left of its amount, from its stamp before the step: 0 without slime (S = 0, or an age at or above L); A
    for slime of the age 0 or 1; else ⌊A · (L − age) / L⌋, with the age k + 1 − S. So plasm that comes back to old
    slime starts from what the picture showed, and plasm on ground without slime starts from nothing.
  - A ← max(A, min(P, A + 1)). P is the level of the plasm, the largest over the strains of
    clamp((T_s − 0.2 · u_s) / (0.8 · u_s), 0, 1) · 4,095, rounded to the nearest: the share π that the tube body follows
    (8.1).

  Every other cell keeps its A. So the amount grows by 1 per step under a full tube and is full after 4,095 steps,
  2.3 hours. It is never above the level that the plasm had, and it never falls while the cell has slime. A colony
  that only passes leaves little slime, and a tube that stays leaves much. No source gives the rate at which a
  plasmodium builds its slime: the 4,095 steps are a choice of this app, made on pictures (ADR 0057).

- **The front stamp** F of a cell (ADR 0060) is a third whole number, for the picture and for measurements: the
  step, plus 1, at which the growth front reached the cell. In step k a cell that holds plasm and has no slime before
  the step (S = 0, or k + 1 − S ≥ L) gets F ← k + 1. Every other cell keeps its F. So the growth front is the plasm
  that comes onto ground without slime. A cell keeps its front stamp while it has slime, with plasm or without it, and
  plasm that comes back onto slime is no front. F has a meaning only in a cell that has slime, and no rule of the
  model reads it. A stroke of the Slime tool sets F ← 0 in a cell that had no slime: no front reached painted slime.
  An erase and a wall leave F as it is. Clear and a reset set every F to 0.
- **The Slime tool** paints the field, not `env`. Its stroke has the cells of a food stroke (6.7), with the hard edge
  of food. Before step k it gives each open cell of the stroke S ← k + 1. A cell is open when it lies inside the arena
  and holds no wall. Painted slime ages as the slime of a colony does. An erase and a wall set S of their cells to 0,
  so no wall holds a stamp. Clear sets every S to 0. The toolbar has the tool while L > 0.
  The stroke also paints the amount: a cell at the distance d from the middle line of a stroke of the radius r gets
  A ← max(what is left of A, 4,095 · t³ (t (6t − 15) + 10)), rounded to the nearest, with
  t = clamp((r − d + 0.5) / 4, 0, 1). So painted slime rises from the edge of its stroke to the full amount over 4
  cells, without a step in its slope. An erase, a wall and Clear set A to 0 with S.
- **A reset** sets every S and every A to 0. The engine then paints again the strokes of the list that change the field
  (slime, erase, wall), from the first stroke of slime on and in their order, as before the step that comes next: S = 1
  after a reset. A switch from the Jones model to the extended model does the same. So the painted slime of a scene is
  new at the start of a run (`repaintSlime()` in `src/engine/engine.ts`).
- **The Jones model** has no slime field: a switch to it frees the field with its stamps and its amounts.
- **Memory**: 12 B per cell. The stamps are a storage buffer on WebGPU and a texture of unsigned integers on WebGL2,
  4 B. The amounts are a second buffer on WebGPU, 4 B, and two textures of 2 B on WebGL2, where the pass reads the
  amounts of before a step from one and writes all of them into the other. The front stamps are a third buffer on
  WebGPU and a second texture of unsigned integers on WebGL2, 4 B. The fit of the grid counts them, and 3 B more for
  the maps of the picture, in the extended model with any life time, so the setting changes no grid.
- **A link** made before the setting holds no Slime life time and opens with 0: it has no slime, and it runs as it
  was made (`sanitize()`).

The same setting gives the mark of starved ground its time (8.4). The picture draws the slime as a wet film on the
ground, as thick as the amount says, and a skirt around young ground, by the age of the front stamp;
the rules of both are in [design.md](design.md), section 5.

### 6.10 The territory of each strain

ADR 0068, the rule set of ADR 0065 (decision 1) in the forms of ADR 0067 (decisions 4 and 6 to 9). Code:
`shaders/territory.wgsl`, `gl/glsl/territory.frag`, `gl/glsl/owners.vert`, the lines between `//#if TERRITORY` and
`//#endif` in `shaders/agents.wgsl` and `shaders/growth.wgsl`, and `#if TERRITORY` in `gl/glsl/tools.glsl`,
`agents.frag` and `growth.frag`; `src/engine/territory.ts`; CPU reference `src/engine/territory-reference.ts`.

The territory is the first of the rules of stage 4. They run only while the setting `territory` is on, in the extended
model with growth, and so with one agent per cell, and with the flow (`territoryOn()`). The scene Crown of veins
(ADR 0087) turns them on, and so do the three scenes of the Y-maze and Slime everywhere in their version on Extended
(ADR 0088, ADR 0147); no other scene does.
Without them no pass of this section runs, and every other pass has the source of the code before, character for
character, so a scene keeps its bytes.

- **The territory** Θ is a set of cells for each strain, one byte per cell with bit s while the cell lies in the
  territory of strain s. It never shrinks.
- **What it does**: an agent moves, comes to life and is born only onto a cell of the territory of its strain (7.2,
  7.6, section 9). A move inside the own cell needs no territory: it goes onto no other cell. A tool puts an agent
  anywhere: inoculate, the cut and an agent under a wall (7.2).
- **The owners** O: after the moves and the births of a step, every cell gets bit s for each alive agent of strain s
  in it. With one agent per cell a cell has one owner at most.
- **The push**, last in a step: a cell joins the territory of every strain that owns it. An open cell outside the
  territory of strain s joins it with the chance 1 − (1 − v)^n, with v = 0.004 and n the number of agents of s among
  its 8 neighbours. For each cell and strain the push draws one number of a stream of its own (7.7), and the cell joins
  if the number lies below the chance of n. The CPU computes the 8 chances once and gives them to the passes as
  float32, in the uniform block of the flow after its sites (`PUSH_CHANCES`, `packTerritory()`). So the territory
  grows faster where more plasm lies at its edge (ADR 0065, finding 4). A cell is open when it lies in the arena and
  holds no wall. The push counts the neighbours across the seam of the periodic grid, and none outside a box or the
  dish. A diagonal neighbour counts only if the two cells beside the corner between it and the cell are not both
  walls, as for a move (7.5) and a birth (section 9); a cell outside a closed arena is no wall here. So the territory
  reaches no cell that an agent cannot enter (ADR 0069).
- **The start territory**: a reset clears the territory. With the start layout food (section 10), each strain gets
  every open cell whose centre lies within √(100 / π) + 3 ≈ 8.64 cells of its start (the disc of its colony and a rim
  of 3 cells), on the periodic grid of the nearest copy, just before the step that places its colony. A strain without
  a start gets none. Every other start layout starts without a territory: the first push gives every alive agent its
  cell.
- **A switch** of the rules restarts the run, also when growth or the flow turns them on or off (`apply()` in
  `src/engine/engine.ts`).
- **Memory**: 3 B per cell. The territory has two copies, because the push writes the next one: on WebGPU textures of
  4 cells per texel (`r32uint`), on WebGL2 targets of one byte per cell (`R8UI`). The owners are a buffer of 4 cells
  per word on WebGPU and a target of one byte per cell on WebGL2.
- **A link** holds the setting only while it is on; a link without it runs without the rules (`sanitize()`).

### 6.11 The sinks of each strain

ADR 0069, the rule set of ADR 0065 (decisions 1, 5 and 8) in the forms of ADR 0067 (decisions 3, 6 to 8 and 10). Code:
`shaders/sinks.wgsl`, `gl/glsl/sinks.frag`, `src/engine/sinks.ts`; CPU reference `src/engine/sinks-reference.ts`.

The sinks are the second of the rules of stage 4 (6.10). They run with the other rules (`territoryOn()`), in the scenes
that turn them on (6.10). They find the sinks of the flow of each strain; the pressure, the tubes and the sensors of the
agents read them (8.7). Their weight on slime is the avoidance of slime (ADR 0088).

- **A path** goes from a cell to one of its 8 neighbours that is open, across the seam of the periodic grid, and takes
  a diagonal step only where the two cells beside its corner are not both walls, as a move does (7.5). A cell outside a
  closed arena is no wall here. A cell lies within k steps of cell c when a path of at most k steps from c reaches it;
  c lies within 0 steps.
- **Ground without slime**: an open cell without slime for a reader of step k + 1 (6.9), so after the stamps of step k.
- **A sink** of strain s in step k is a cell that holds an agent of s (the owners, 6.10) and a tube of s (G_s > 0 after
  the update of the step, 8.1), that has room, a free cell of the territory of s within 1 step (a free cell holds no
  agent), and that lies at the edge of the territory of s: an open cell outside it lies within 2 steps. Its weight w
  is 1 if ground without slime lies within r_F steps, else w_S. Every other cell has the weight 0 for s.
- **The avoidance of slime** (ADR 0088): r_F and w_S are the settings Reach to fresh ground (`freshReach`, a whole
  number from 2 to 6, 6 by default) and Weight on slime (`slimeWeight`, from 0.001 to 1, 0.025 by default, the owner's
  decision of 2026-11-19 in ADR 0065, decision 5), one value for all strains. w_S = 1 turns the avoidance off: every
  sink then takes the weight 1. The weights set only the shares of the sinks (8.7): where every sink of a strain lies
  on slime, the strain takes as much flux as without slime. The passes go on from the paths of the edge to those of
  r_F, so r_F is at least 2; they hold the cells within 6 steps (13 rows of 13 bits), so r_F is at most 6
  (`freshReachOf()` in `sinks.ts` keeps every value there). They read both from the block of the flow
  (`FLOW_SINK_SLOT`: r_F in x, the weight in steps of the rate in w).
- **The tube of a sink** (ADR 0072): a sink must also lie on a tube that carries flux to it. The tube cells of s that
  a path between 4-neighbours over tube cells of s reaches from the cell, inside the square of 13 × 13 cells around
  it, must include a cell on the edge of the square or a port of s of the step (8.2). A step of such a path crosses
  the seam of the periodic grid. A patch of tube inside that square without a port takes no flux: the flow joins it
  to the network only by the ghost conductance (8.1), and the sinks there would pull its pressure down by tens of
  thousands in a step. Such patches come where the tube body of the first steps crosses 0.05 in pieces.
- **The sink rate** r_s of every cell is the mean of its weight over 100 steps. It counts in steps of 2^-24 as a whole
  number R: in each step R moves toward W = w · 2^24, rounded to the nearest (2^24 for the weight 1, 419,430 for
  0.025), by ⌈|W − R| / 100⌉. So the rate reaches its weight and stays there, the rate of a cell that is no sink comes
  to 0, and every GPU computes the same rate as the CPU. The cell holds the float r = R / 2^24, with a minus sign while
  it is a sink in this step; a reader takes its size.
- **The sums** of strain s after the step: R_s, the rates of the tube cells of s (G_s > 0) in steps of 2^-16, rounded to
  the nearest, ⌊(R + 128) / 256⌋ each; C_s, the tube cells of s; N_s, the sinks of s. R_s is a whole number below 2^40,
  held in two words of 32 bits. Every sum is the same integer in every order of the additions.
- **The state** of strain s after the step: R_s as a float in the unit of the rate, computed as high · 2^16 + low / 2^16
  from the two words, so that each addition rounds once; C_s; N_s; the covered ports P_s, the sites with a port of s in
  this step (8.2); and whether the front of s takes flux: N_s > 0, R_s > 0, and P_s > 0 or C_s > 0. The last three
  lanes hold the budget of the paid births of s, its agents of the front of the last growth step and its paid claims
  of the step (9.1).
- **The order** (ADR 0067, decision 6): for each strain the pass of the sinks and the pass of its state run after the
  update of its flow and before its pressure. The owners come before them, the push after them, so a sink reads the
  territory of the step.
- **A reset** sets every rate, sum and state to 0, and a new number of strains gives the sinks new buffers.
- **Memory**: 4 B per cell and strain on WebGPU, a buffer that the pass updates in place; on WebGL2 two targets of the
  rates, 8 B, and the pyramid of the sums, 16 / 15 B (section 12).

### 6.12 The limit of a crowd

ADR 0109. Only in the extended model without one agent per cell (`sharesCells()` in `src/model/params.ts`). It is off
in every scene but those on Slime mold, Closed rim and Siege, which have 64 (ADR 0110, ADR 0112, ADR 0133).

With the Crowd limit c_l ≥ 1 of strain l, the n = n_l^k(x) agents of the strain that moved into the cell x lay the
deposit of q_l(n) agents: E_l^k(x) = 1_O(x) · depT_l · q_l(n), with

- q_l(n) = √min(n, c_l) for n > 1, and q_l(n) = n for n ≤ 1;
- q_l(n) = n for every n while c_l = 0.

Each strain counts its own agents only. With c_l ≥ 4 a crowd of 4 leaves the deposit of 2 agents. Agents above c_l add
nothing. At c_l = 1 a crowd leaves the deposit of one agent. Food, light and electrodes do not change. Only the pass
that adds the sources has the rule (`laid` in `diffuse.wgsl` and `diffuse.frag`, `//#if CROWD`). With one agent per cell
n is 0 or 1, so there the rule would change nothing.

### 6.13 The repellent of slime

ADR 0134. The setting `slimeRepels` ρ_S, in the extended model while the Slime life time is above 0, 0 = off by default,
with one or several agents per cell. Code: `shaders/repel.wgsl`, `gl/glsl/repel.frag`, the numbers in
`src/engine/repel.ts`, a CPU copy in `src/engine/repel-reference.ts`. That the organism avoids slime is known; that a
substance which spreads does it is an invention of this app.

R_S is one field for all strains, in whole grains of 1/4096. In each step, after the diffusion and before the new stamps of
the slime, with m the mean of R_S over the open cells of N(x), in grains:

R_S(x) ← min(⌊0.99 · m + ½⌋, ⌈m⌉ − 1), at least 0, plus ρ_g if x has slime.

- ρ_g is ρ_S in grains, rounded, at least one. The passes count in whole numbers, so an even field stays even to the last
  bit, and both backends hold the same field.
- **It loses a hundredth in each step, and at least one grain.** With the hundredth alone the rounding would hold a field of
  up to 50 grains for ever, and the sensors would follow it. So the repellent of 0.08 is gone about 700 steps after its
  slime.
- **Every cell with slime** gives it off, bare or under plasm (6.9). The stamps are those of the step before. Slime that
  is older than its life time gives off nothing.
- **Nothing is lost at a wall or at the rim**: the mean counts the open cells only. A wall and a cell outside the arena
  hold 0. The wound of a held cut holds 0 too, and gives off nothing.
- **One mean per step**, whatever Diffusion passes and the order of a step say.
- **How far it goes**: from the edge of a wide piece of slime it falls to about a third every 6 cells, and with 0.08 it ends 36
  cells beyond the edge. The sensors compare without a threshold, so they notice it up to there. Far inside slime it is
  100 · ρ_S: 8 at 0.08.
- **An even field turns no agent**: the agents compare its differences apart from the trail (7.4).
- **Every strain flees it with the weight 1** (7.3), also one that seeks light, and also from the slime of another strain.

It has a field and a pass of its own. So the scent, the light and covered food (6.4, 6.5) stay as they are. A reset sets
it to 0. It takes 8 B per cell while the rule is on. The picture does not show it.

## 7. The agents

ADR 0007, 0008, 0020, 0022, 0023, 0027, 0038, 0039, 0041, 0109. Code: `shaders/agents.wgsl`, `gl/glsl/agents.frag`,
`gl/glsl/tools.glsl`.

The agent pass runs these parts in order for each agent.

### 7.1 Death

1. **Random shrinkage**: an agent alive at the start of the step dies if u < p_remove (the setting Random shrinkage;
   Jones 2010, Fig. 21 uses 0.00025).
2. **Starvation** (flow on): a survivor of strain s dies if u < 0.02 · h² / (D_s² + h²), with h = 0.01 and D_s the flow
   memory of its own strain on its cell from the last step (section 8.5).
   With a supply from the foods (8.8) the chance is the full 0.02 where the supply is out. With the joined rules 0.01
   takes the place of 0.02, and the agent is on its way back (8.9).
3. **The cut and a wall** (while growth runs; ADR 0039): a survivor dies if its position lies within the radius of a
   held cut (the wound of 7.2), or if its cell is a wall at the start of its step (a wall was painted onto it). Growth
   runs while it is on with one agent per cell and Gf > 0 (`P.growth.x` > 0, `packParams()` in `src/engine/pack.ts`).
   Without growth these agents are placed instead (7.2). This test draws no random number. While light shuts the way
   (7.9), a lit cell counts as a wall here.

A dead agent neither moves nor deposits in this step. Whatever killed it, it is a dead agent like any other:
inoculate, respawn (7.2) and a birth (section 9) can bring it back to life, also in the step in which it died, and no
count of alive agents holds it. While the rules of stage 4 run, a death by random shrinkage or by starvation gives one
back to the budget of the paid births of its strain; a death in the wound of the cut or under a wall gives nothing back
(9.1, ADR 0100).

### 7.2 Placement by a tool, by the flow or off a wall

A dead agent may be placed instead of moving, and so may an agent that the cut reaches and an agent under a wall
while growth does not run (ADR 0023, ADR 0038, ADR 0131; while growth runs these two die, 7.1, ADR 0039). A placed agent
makes no move and no deposit in its step.

- **Inoculate**: a dead agent of the tool's strain is taken with a chance per step of 1 − exp(−rate · Δt), so the
  tool places the same number per second at every frame rate (`inoculateRate()` and `stepChance()` in
  `src/engine/pack.ts`). It goes to
  a uniform point of the brush disc, with a random heading. Its cell must be open, and, with one agent per cell, empty
  at the start of the step.
- **Cut, extended model** (without growth; ADR 0131): an alive agent of strain s whose position lies within the radius R
  of the tool goes back into its colony. It draws 8 uniform points of the square that reaches 2 · max(R, 8) cells from
  the agent to each side, then 8 of the square that reaches twice as far. It takes the first point that lies outside the
  radius and whose cell is open and holds plasm of s: T_s at the start of the step is at least the low level of s
  (6.9). It keeps its heading. If none fits, it moves as usual. So under a cut over a whole colony the agents stay in
  the wound and walk on. The squares end at 4 · max(R, 8) cells, so at least at 32: an agent can also reach another
  colony of its strain that is so near.
- **Under a wall, extended model** (without growth): an alive agent whose cell is a wall at the start of its step (a wall
  was painted onto it) draws 8 points in the same way, with or without a tool, but from one square. The square reaches
  16 cells to each side for the first 8 steps after the wall was painted. It doubles every 8 steps, up to
  4 · max(R_w, 8) cells, where R_w is the radius of the stroke. After 8 steps with this widest square it reaches 16 cells
  again. Each stroke of a wall starts the search again; if the search of a wider stroke still runs, that radius stays
  (`paintedWall()` in `pack.ts`). While the cut is held, the square reaches at least 2 · max(R, 8) cells. If no point
  fits, the agent moves as usual (7.5) and draws again in the next step. So under a wall over a whole colony the
  agents stay, alive, and a hole in the wall takes in only the agents near it.
- **Cut and under a wall, Jones model** (without growth): the agent takes the first of 8 uniform random points of the grid
  whose cell is open, and while the cut is held one that also lies outside its radius (Jones 2010, Sec. 4.3). It keeps
  its heading. If none fits, it moves as usual.
- An agent that the cut reaches under a wall draws its points once, in either model (the stream tool, 7.7).
- **Respawn** (flow on, for every agent that no tool places): a dead agent of strain s draws one uniform point of the
  grid. It comes to life there with the chance 0.2 · (D_s − 0.5) / 0.5 if the cell is open, holds a tube of its own
  strain (B_s ≥ 0.05) and has D_s > 0.5 (section 8.5; ADR 0031). A tube of another strain gives it no life. With one
  agent per cell the cell must also be empty at the start of the step, whatever the strain of the agent in it, and the
  agent claims it like a move (7.6). While the cut is held, a point within its radius (the wound) is no respawn point,
  with and without growth: the agent stays dead and draws again in the next step (ADR 0041). This test draws no random
  number, so every other draw of the stream respawn (7.7) stays as it is. While the rules of stage 4 run, the cell
  must also lie in the territory of the agent's strain (6.10), a test that draws no number either, and the respawn
  waits for the budget of the paid births (9.1, ADR 0100): of the n respawns of strain s that pass their tests in the
  step, each claims its cell with the chance min(1, max(0, B_s) / n), B_s the budget before the step, and a draw u of
  a stream of its own (13, 7.7), u < the chance. The others stay dead and draw again in the next step. A pass after the
  claims counts n (`claim`, then `pay` in `agents.wgsl`; mode 1, paid.vert, then mode 3 in `agents.frag`), and a pass
  counts the respawns that win their cells (`reborn`; mode 2 and paid.vert). Each costs one from the budget.
- **With the joined rules** a dead agent also comes to life on the trail of its strain, and one on its way back does so
  where it is, on a tube with flow or on food (8.9).

### 7.3 Sensing

The agent senses only if the step senses: always sensing first; moving first in every step but step 0.

- The three sensors lie at p_F = p + SO · d(θ), p_L = p + SO · d(θ − SA) and p_R = p + SO · d(θ + SA). The code and the
  tests call the sensor at θ + SA the right one. With an Extra sensor distance SO grows with the trail (7.8).
- A sensor reads the one cell ⌊p⌋ of its point. Sensor width is one cell; the model has no threshold sMin.
- It reads **blocked** (−1e30) if its cell is outside Ω or a wall, and in the extended model with walls also if a wall
  lies on the line from the agent to the sensor (ADR 0020).
- Otherwise it reads V = Σ_l A[s][l] · σ_K(T_l) + w_F[s] · C_F − w_L[s] · C_L, with σ_K(t) = t without saturation
  (section 6.8). In the Jones model w_F = w_L = A[0][0], the own weight +1 or −1 (section 6.4). So a strain that
  follows its trail turns away from a repellent, and a strain that flees its trail turns toward it.
- While the rules of stage 4 run, it reads V minus the drift of one food times a pressure of the flow of its strain
  (8.7): that of
  its cell if the cell holds a tube of the strain, else that of the agent's cell less the drop that the flux of the
  sink there would have over the sensor offset. An agent on a cell without a tube of its strain reads V alone.
- While slime repels (6.13), it also reads R_S of its cell, as a number of its own: 0 if it is blocked.

### 7.4 Turning

With the readings F, L and R (Jones 2010, Fig. 3):

1. If F > L and F > R: keep the heading.
2. Else if F < L and F < R: turn by +RA or −RA, each with the chance 1/2.
3. Else if L < R: turn by +RA (toward R).
4. Else if R < L: turn by −RA (toward L).
5. Else keep the heading.

So F = L > R turns by −RA, F = R > L by +RA, F > L = R keeps, F < L = R turns at random, and F = L = R keeps. Then, with
the chance pCD (Random turn), the heading becomes a uniform random angle. The heading is kept in [0, 2π).

While slime repels (6.13), "F > L" is F − L > R_F − R_L, with R_F and R_L the repellent at the two sensors, and so for the
other pairs. Where R_F = R_L it is F > L itself. A value V − R_S in one float32 would lose the trail beside a colony, which is more than a
million times weaker than old slime. Agents there would run straight on (ADR 0134).

### 7.5 Moving

The target is p' = p + SS · d(θ), with SS the step size, which the rules of 7.8 change. The move succeeds if the
target's cell is open and, while walls exist, no wall lies on the way: a walk over every cell that the segment crosses,
both cells beside a corner that it passes within 0.001 cells (ADR 0019, ADR 0020). On the torus p' wraps.

- **Success**: the agent moves to p' and counts once in n_s of the target's cell, its deposit (section 6.2).
- **Blocked**: the agent stays, takes a uniform random heading in place of the one it turned to, and deposits nothing
  (Jones 2010, p. 133).
- **With the joined rules** the wall of a tube can stop a step as a wall of the grid does, and a step into a starved tube may leave no deposit
  (8.9, rules 5 and 8).

A move inside the agent's own cell succeeds unless that cell is a wall. An agent whose cell is a wall at the start of
its step dies while growth runs (7.1), and else is placed off the wall instead of moving (7.2). It moves only if none
of its points fits, or, with one agent per cell, after it lost the claim of its point (7.6); then the start cell is
not checked on the way, so it can step out of the wall.

### 7.6 One agent per cell

Jones' rule (Jones 2010, p. 132; ADR 0008). The agents update at the same time, not in Jones' random order, with
claims:

1. **Claim**: each agent senses, turns and claims its target cell with `atomicMax(claims[cell], key)`. A key is unique
   in a step: a bijective hash of the id, the step and the seed. It may claim only an open cell other than its own that
   was empty at the start of the step, with no wall on the way, and while the rules of stage 4 run one of the territory
   of its strain (6.10). A placement (7.2) claims its cell the same way.
2. **Settle**: the agent whose key won moves and deposits. A loser is blocked (7.5). A placement that loses stays dead
   (inoculate, respawn) or stays where it was (cut, under a wall), with its heading, and draws again in the next step.

A cell that an agent leaves in this step stays closed to others until the next step. Without the rule, agents share
cells without a limit. Only there the rules of 6.12 and 7.8 can run. With the rule a cell gets at most one deposit in a
step, so the trail of a strain never passes depT / decay (6.2): in Closed rim 5 / 0.3 ≈ 17, under its Thick trail of 30.

### 7.7 Random numbers

Every random number comes from a PCG hash of (id, step, seed, stream): rng = pcg(id ^ pcg(step ^ pcg(seed ^ stream))),
then u = (pcg(state) >> 8) / 2^24 (`shaders/common.wgsl`). The streams: steer 0, tool 1 (also an agent under a wall,
7.2), shrink 2, blocked heading 3, growth 4 to 6, start round k 7 + 65536 · k, respawn 8, starve 9, light stops growth
10 (section 9), the push of the territory 11 + 65536 · s for strain s (6.10), which draws with the index of the
cell in place of the id, the key of a paid birth 12 (9.1), the respawn that waits for the budget 13 (7.2) and the
parent of Jones' rule that waits for it 14 (9.1), the first direction of the way back 22 and of its hops 26, and three draws at the walls of the tubes, 23 to 25 (8.9); the death in the
wound of a cut and under a wall (7.1) draws no number. So a run is the same for the same seed on one backend. For one
agent and step the streams differ by construction, because pcg is a bijection. A start round's stream can equal another
stream of an agent at a later step: for seeds 0 to 999, start rounds 0 to 64 and steps below 10^6, this happens at one
step in each of 134 (seed, round, stream) cases.

### 7.8 Thick trail and uneven steps

ADR 0109. Only in the extended model without one agent per cell, and off in every scene but those on
Slime mold, Closed rim and Siege (ADR 0110, ADR 0112, ADR 0133). The rules run while some strain has an Extra sensor distance SO⁺, an Extra
step SS⁺ or Uneven steps η above 0 (`thickOn()` in `src/model/params.ts`). Each strain has its own values.

For an agent of strain s at p and a heading θ, T_s(q) is the trail of its own strain in the cell of the point q, and 0
outside a closed arena. With the Thick trail T⁺ and the Look ahead LA,

k(θ) = min(T_s(p + LA · d(θ)) / T⁺, 1).

1. **Sensors**: the three sensors lie at SO + SO⁺ · k(θ)³ in place of SO, with θ the heading before the turn (7.3).
2. **Step**: SS' = min((SS + SS⁺ · k(θ')) · (1 + η · (2u − 1)), 8) in place of SS (7.5), with θ' the heading after the
   turn and the random turn, and u the next draw of the stream steer after those of the turn (7.7).

- The cube and the plain share are constants of the rule, not settings.
- With the joined rules SO⁺ gets smaller while the wall of the tube around the agent gets old (8.9, rule 7).
- SO + SO⁺ is at most 64 cells and SS + SS⁺ at most 8. `thickAdds()` cuts the extras to that for the passes. The
  settings keep the values of the user.
- k reads the trail as it is, without the saturation K (6.8), and of the own strain only. It reads the map that the
  sensors read, as the last step left it.
- **Walls do not block the look ahead.** It reads the cell of p + LA · d(θ) also when a wall lies on the way. So trail
  behind a thin wall can change the speed and the reach of an agent, and nothing else. A wall on the way still blocks
  each sensor (7.3) and the move (7.5).
- In step 0 moving first no agent senses. The step is then SS' at the start heading, and u is the first draw.
- A step can be shorter than a cell. The agent can then stay in its cell, and it still counts as moved and leaves its
  deposit, as with a small SS.
- The rules also run with the flow in the tubes (8). They never run with growth or with the rules of stage 4, which need
  one agent per cell.

The rules serve a look, a closed rim of fans with thick tubes behind it. They are no claim about the organism
([fidelity.md](fidelity.md), What the model does not do).

### 7.9 Light shuts the way

ADR 0132, an invention of this app. The setting `lightShuts`, in the extended model, off by default. A cell with a light
byte of 128 or more is **shut**, the threshold of a wall.

- **No agent enters a shut cell.** A move (7.5) walks every cell on its way, both cells beside a corner too, and is
  blocked by a shut cell as by a wall. So a long step cannot jump over the light. The clearance map (7.5) holds
  walls only, so a move skips no cell while the rule is on.
- **An agent in a shut cell** at the start of its step counts as one under a painted wall: it dies while growth runs
  (7.1), and else it goes back into its colony (7.2). It does so also when the scene starts with light over agents, and
  when the setting comes on.
- **Without growth an agent can come to the other side of the light** in this way, and with the tool Cut too. The search
  for its colony looks for plasm of its strain and asks for no way there (ADR 0131). With growth the agent dies.
- **No tool, no respawn and no birth** puts an agent onto a shut cell. A birth (9) takes a shut neighbour for a wall, also
  beside a corner.
- **The rest stays.** The sensors read over the light, so it still drives the agents off. The trail spreads onto shut
  cells and decays there.

## 8. Flow in the tubes

Extended model only, off by default (ADR 0029). Tero, Kobayashi and Nakagaki 2007 and Tero et al. 2010 on the grid
cells in place of a graph. Code: `shaders/flow.wgsl`, `gl/glsl/flow.frag`, constants in `src/engine/flow.ts`, the
food sites in `src/engine/sites.ts`, a CPU copy of the three passes in `src/engine/flow-reference.ts`.

**Every strain has a flow of its own** ([ADR 0031](adr/0031-a-flow-for-every-strain.md)). The rules below run once per
strain s, on the trail T_s of that strain alone, with the fields B_s, D_s, G_s and P_s,k of that strain; below, B, D, G
and P are those of the strain of the pass. The strains share the food sites, the flow strength I0 and every constant of
`FLOW`; only the trail levels of the tube body are in the unit of the trail of each strain (8.1). No flux passes from
the tubes of one strain into the tubes of another: the app has no fusion of strains. With one strain a run keeps the
bytes that it had with the flow of ADR 0029 (18 runs checked, ADR 0031).

### 8.1 The network on the grid

- Every open cell is a node; its 4 neighbours are its edges, or its 8 neighbours with the setting `flowEdges` 8 (below).
- **Tube body**: B ← B + 0.02 · (π − B), with π = clamp((T_s − 0.2 · u_s) / (0.8 · u_s), 0, 1) from the trail of the
  strain after this step's diffusion. A cell holds a tube of the strain while B ≥ 0.05.
- **The unit of the trail** u_s = depT_s · κ(decT_s) / κ(0.1), with depT_s the deposit of the strain (at least 1e-6)
  and decT_s its decay (ADR 0032). κ(d) is the trail that a cell holds in the end when an agent enters it at every
  step, in deposits: (1 − d) / d when a step senses first, and 1 / d when it moves first (section 5), with d kept
  inside [1e-4, 0.9]. At Jones' decay of 0.1 the unit is one deposit. A strain whose trail decays faster holds less
  trail, and its levels are lower in the same ratio: at a decay of 0.6, sensing first, a thirteenth (`trailLevels()`
  in `src/engine/flow.ts`).
- **Conductivity**: G = B · (g0 + D) on a tube, 4 B on a tube on food, 0 elsewhere. g0 is the setting Base conductance
  (`flowBase`, ADR 0086): 0.02 by default and in every scene but the Crown of veins, which has 0.002 (ADR 0087), from
  0.001 to 0.1. The joined rules do not read it: they have 0.005 (8.9). At 0.001 the weakest tube, of B = 0.05
  and D = 1e-4, still conducts 5.5 times the ghost conductance below. With the joined rules G also has the thickness of the
  tube as a factor (8.9, rule 7).
- **Edge conductance**: the harmonic mean H(a, b) = 2ab / (a + b), 0 if a or b is 0, times the weight w of the edge.
  The pressure solve uses Ĝ = w · H(G_a + 1e-5, G_b + 1e-5), so a cell holds a pressure before it joins the network.
  With 4 neighbours every edge has w = 1.
- **The flow over 8 neighbours** (ADR 0086, the form of ADR 0081; `flowEdges` 8, 4 by default and in every scene but
  the Crown of veins, ADR 0087; always with the joined rules): a
  cell also has an edge to each of its 4 diagonal neighbours, but only where both cells beside that edge are open, so
  no edge passes the corner of a wall. An axis edge has the weight w_a = √2 − 1 ≈ 0.414 and a diagonal edge
  w_d = 1 − 1/√2 ≈ 0.293, as float32 literals in the passes. Their ratio 1/√2 lets a broad flow read the same flux
  at 0° and 45° (1.08 times more at 22.5°) and a vein of one cell conduct the same along an axis and along a diagonal;
  w_a + 2 w_d = 1 keeps the conductance of a uniform sheet. The pressure (8.3), the flux of a cell (8.4) and the stream
  of the picture of the tubes ([design.md](design.md), section 5) take all 8 edges. The tube of a sink (6.11) keeps
  its path over 4 neighbours, as the prototype has it, and the drift (8.7) reads no edge. On a periodic grid a
  diagonal edge wraps as an axis edge does, and in the dish a cell outside it is closed.
- **Flow memory** D ∈ [1e-4, 1], 0.2 at the start and on closed cells. With the joined rules it goes up to 10 (8.9, rule 7).

### 8.2 Food sites and their roles

- A site is one painted **food stroke**: a dab, or every segment of one drag together (ADR 0029, decision 17). In the
  edit list a food edit goes on with the stroke of the edit just before it when that edit is food too, with the same
  radius, grid and arena, and the new edit starts exactly where that edit ends; on a periodic grid also where a copy
  of the grid shows that end (`foodStrokes()`). A drag of the brush makes such chains. The rule reads only the list, so
  a link made before it gives the same sites. A new dab exactly at the end of a drag, with the same radius, joins the
  drag; a drag splits where the view, the grid or the radius changed during it, or where it left a closed arena.
- The **cells** of a site are the cells that its segments paint with food, by the rule of the paint passes; its
  **centre** is the start of its first segment, for a dab its centre. A cell that two strokes paint belongs to the one
  whose centre is nearer, on a tie to the one earlier in the list, among all strokes of the list; so two strokes that
  touch stay two sites, and no cell is in two sites. A stroke left without a cell is no site. With more than 256
  strokes that keep a cell, 256 of them, spread evenly over those, take part, the first one always (`SiteCells`).
- A site is **covered** by the strain while one of its cells is open and holds food and a tube of the strain (B ≥ 0.05
  in the last step). Its **port** is the covered cell nearest its centre, on a tie the one with the lower index
  y · W + x; on a periodic grid the distance is to the nearest copy of the centre. The flux of the strain enters and
  leaves the site at its port, and the roles, the pressure limit and the zero point below read the port. Each step
  finds the ports of every site and strain before the update (`blocks` and `sites` in `flow.wgsl`). Two strains can
  cover the same site, each at a port of its own.
- The roles of the strain in each of the 4 lanes: with fewer than 2 sites that the strain covers, none. With exactly 2,
  the first gives and the other takes. With m ≥ 3, the covered sites are shuffled by a hash, ⌊m/2⌋ give, ⌊m/2⌋ take and
  an odd one rests; lane k draws again at steps where ⌊(t + 75 k) / 300⌋ changes, so every 300 steps, the lanes 75 steps
  apart. The hash is the same for every strain, so strains that cover the same sites draw the same roles.
- A site that gives adds I0 (the setting Flow strength), one that takes removes I0, scaled by a pressure limit h_c: full
  while σ (P_c − P̄) ≤ 0.75 L, then falling linearly to 0 at σ (P_c − P̄) = L, with L = 4096 · I0. c is the port of the
  site, P̄ is the mean pressure, in the lane, at the port of every site that has a role in any lane of the flow of the
  strain, and σ is +1 to give and −1 to take. Two strains that cover the same two sites carry I0 each: a site gives
  every strain that covers it the whole flux, with no share.

### 8.3 The pressure

Kirchhoff's law Σ_n Ĝ_cn (P_c − P_n) = σ_c · I0 · h_c over the edges of c (8.1), solved with 16 iterations per step of
damped Jacobi with momentum, in each lane, from the pressure of the last step. The joined rules have another solver (8.9,
rule 6):

- P* = (Σ_n Ĝ_cn P_n + σ_c I0 h_c) / Σ_n Ĝ_cn; while the rules of stage 4 run, the sources and the sinks of 8.7 add
  q_c to the sum above the line. Over 8 neighbours the passes sum the axis edges and the diagonal edges apart, and
  weigh each sum once: Σ = w_a Σ_axis + w_d Σ_diagonal;
- J = P + 0.9 (P* − P);
- P_new = ω J + (1 − ω) P_old, with ω = 2 / (1 + √(1 − 0.99999²)) ≈ 1.991 on cells that conduct, and ω = 1 elsewhere.

P_old is the input of the iteration before. The zero point is the port of the first site with a role in the flow of the
strain, or the first cell of the first site of the list while none has one: the first two iterations of a step
subtract its pressure at the start of the step, the first from its result and the second from its momentum term. That
shifts the whole history and changes no difference.

### 8.4 Flux and adaptation

- Flux of a cell: Q = ½ · Σ_n w_n · H(G_c, G_n) · |P_c − P_n| over the edges of c (8.1), per lane, with G and P of the
  last step: N4 with w = 1, or the 8 edges with w_a and w_d. A vein of one cell along a diagonal then reads its flux as
  one along an axis does. With the joined rules Q is ½ of the sum of the sizes of the fluxes that their solver keeps (8.9).
- f(Q) = Q^1.8 / (1 + Q^1.8) (Tero et al. 2010, γ = 1.8), averaged over the 4 lanes. The joined rules have the shear in place
  of f (8.9, rule 7).
- On a tube, while at least 2 sites had a role in the flow of the strain in the last step (at their ports of that step):
  D ← max(1e-4, D + 0.003 · (f − D)), Tero's dD/dt = f(|Q|) − D at a rate of 0.003 per step, or 0.0004 with the joined
  rules (8.9). While the rules of
  stage 4 run, a tube adapts so also while the front of its strain took flux in the step before (8.7). On a tube
  without roles, and without that flux, D stays; with the joined rules it comes back to that of fresh ground instead (8.9).
  On ground without a tube: D ← min(0.2, max(D, 1e-4) · (1 + r)). The
  share r follows the setting Slime life time (6.9; ADR 0055, decision 5): r = 0.00002875 · 144 / (the life time in
  hours), and r = 0.00002875 at a life time of 0 (`recoverShare()` in `src/engine/flow.ts`). At the default of 144 hours
  the factor is 1.00002875, so starved ground comes back to 0.2 in about 264,000 steps (ADR 0054). At 18 hours it is
  1.00023, the factor of before (ADR 0029, decision 19).
- **A starved tube that vanishes leaves starved ground** (ADR 0054). A cell loses its tube in the step in which its
  tube body falls below 0.05. If D < 0.01 after the update of that step, D ← 1e-4. So every cell of ground that a
  starved tube left holds the same mark, the floor of the flow memory, and it is open for births again (D ≥ 0.01,
  section 9) after ln(100) / ln(1 + r) steps: 160,182 at the default. A tube that vanishes with D ≥ 0.01 keeps its D, and a D
  above 0.2 falls to 0.2 in the next step. With the joined rules every tube that vanishes leaves D = 1e-4 (8.9, rule 7). Before ADR 0054 a starved tube kept its D when it vanished: each cell then
  held a mark of its own depth, and most of the ground opened again after some thousand steps (ADR 0053).

### 8.5 The flow and the agents

An agent follows the flow of its own strain: D and B below are those of the agent's strain (ADR 0031).

- **Starvation** (7.1): the chance 0.02 · h² / (D² + h²) per step, h = 0.01: 2 % at D = 0, 1 % at D = 0.01, 0.005 % at
  D = 0.2. With the joined rules half of it (8.9).
- **Respawn** (7.2): never for D ≤ 0.5, 20 % per step and dead agent at D = 1 on the cell it draws; never in the wound
  of a held cut. The chance goes on with D, so with the joined rules it is 1 from D = 3 on (8.9, rule 7).
- **Growth**: an agent does not divide on a cell with D < 0.01, and no child is born onto a cell with D < 0.01
  (section 9).
- The agent and growth passes of step k read D of step k − 1.
- A strain that covers fewer than 2 sites has no flux, and none of its cells adapts (8.4): its agents follow the memory
  that its cells hold. With the joined rules its tubes come back to the memory of fresh ground (8.9). While the rules of stage 4 run, its front can take flux all the same (8.7).

### 8.6 Time scale

30 steps are one minute. The constants give: body 50 steps (1.7 min), adaptation 333 steps (11 min), a tube without flux
falls from D = 0.2 to 0.01 in 998 steps (33 min) while the flow of its strain has two sites with a role, roles 300 steps
(10 min), recovery of starved ground about 264,000 steps (6 days) from the floor to fresh ground, and about 160,000
steps (3.7 days) from the floor to the level 0.01 of the births (8.4; ADR 0054: slime of a large culture is avoided
for up to 6 days, Reid et al. 2013 as Tröger et al. 2024 cite it). These two times are those of the default Slime
life time of 144 hours. They change in proportion to the setting: fresh ground after 1.02 times the life time, and
births after 0.62 times (ADR 0055, decision 5). The time scale, 30 steps per minute, was set so that
these constants give the organism's times (ADR 0029, decision 10; Marbach et al. 2023); see [fidelity.md](fidelity.md),
row 4. With the joined rules the adaptation takes 2,500 steps (83 min), and a tube without flux 7,489 steps (4.2 h; 8.9).

### 8.7 The flow with the rules of stage 4

ADR 0070, the rule set of ADR 0065 (decision 1) in the forms of ADR 0067 (decisions 3, 6, 8 and 9), with the drift
`take` of ADR 0074 (ADR 0075). Code: the lines between `//#if TERRITORY` and `//#endif` in `shaders/flow.wgsl` and
`shaders/agents.wgsl`, and `#if TERRITORY` in `gl/glsl/flow.frag` and `agents.frag`; CPU reference
`sinksAndSources()`, `flowUpdate()`, `takesOf()`, `groundOf()` and `drifted()` in `src/engine/flow-reference.ts`.

While the rules of stage 4 run (6.10), the flow of each strain takes the sinks of that strain (6.11): the growth front
draws flux, and the plasm streams to it. The scenes of 6.10 turn the rules on (ADR 0087, ADR 0088). Without them the
passes have the source of the code before, character for character.

- **What the sinks take**: while the front of strain s takes flux in the step (its state, 6.11), its sinks take
  S = 2 k · I0 · max(1, P_s) together, with k the setting Flux to the front (`frontFlux`, ADR 0086): 1 by default, 2
  in the Crown of veins (ADR 0087), from 0.25 to 16; and P_s the covered ports of s in the step (6.11): each covered
  food gives the front the flux of one food (ADR 0100; ADR 0093, `feed=flux`). k does not change the budget of the
  paid births (9.1): it is the `norm` = 2 k of the prototype with its `paid` = 20 k (`research/front/e2m.sh`). The
  passes compute S as (2 k · I0) · max(1, P_s) in float32 (`frontTotal()` in `flow.wgsl`, `flow.frag` and
  `flow-reference.ts`). Every tube cell c of s (G_s > 0 after the update) takes S · r_c / R_s,
  with r_c its rate as R_s counted it, ⌊(|r| · 2^24 + 128) / 256⌋ / 2^16, and R_s from the state. So the sinks take
  exactly S, up to the rounding of float32 (below 10⁻⁶ of S). A cell that is no sink in the step takes the share of its
  rate, which falls over about 100 steps (6.11).
- **What the sources give**: S in equal shares at the ports of the sites that s covers in the step (8.2), and while it
  covers none, S / C_s at each of its C_s tube cells (the colony pays).
- **Kirchhoff's law** of 8.3 takes both in every lane: q_c is what the sources give at c minus what its sinks take. The
  roles of the sites, their flux I0 and their pressure limit stay as they are.
- **The adaptation** of 8.4: a tube adapts also while the front of its strain took flux in the step before (its state
  of that step), as while two sites had a role. A strain without a sink and with fewer than two sites with a role keeps
  its flow memory.
- **The drift** (ADR 0075; the form `take` of ADR 0074): take P̄ = (P_0 + P_1 + P_2 + P_3) / 4, the mean pressure of
  the four lanes of the flow of s, and G_s, the conductivity of the memory of s, both as the flow of the step before
  left them. A cell holds a tube of s where G_s > 0, which is where its tube body is 0.05 or more. An agent of strain s
  on a cell a with a tube of s reads at a sensor that is not blocked V − δ · P̄(c), with V of 7.3, if the cell c of the
  sensor holds a tube of s, and else V − δ · (P̄(a) − SO · t_a / G_s(a)): t_a is what the sink of a took in that step,
  S · r_a / R_s as the pressure took it (0 while the front of s took no flux), and SO the sensor offset. So the flux
  that the sink of the agent's cell takes goes on into the fresh ground, and the pressure falls by t_a / G_s(a) per
  cell beyond it. No sensor reads the pressure of the ground beside a network, whose level only the history of the
  solver sets (ADR 0072, finding 3): a shift of the pressure of every tube cell of s by a constant changes no move. An
  agent on a cell without a tube of s reads V alone. δ is the setting `drift`, a lane per strain of the parameters, as
  the food weight; one value for all strains now, divided by the foods n_s that the flow of s covered in the step
  before, at least one (the drift of one food, ADR 0100, part B): δ / max(1, n_s), in float32. With `feed=flux` each
  covered food gives the front the flux of one food (9.1), so the pressure grows with the covered foods; the division
  lets the sensors read the pressure of one food, and the zone behind the front stays narrow (ADR 0097, finding 7).
  The passes read n_s from lane w of the first vec4 of the state of s (`driftOfFoods()` in flow-reference.ts). So the
  plasm streams down the pressure, to the sinks. The drift sets
  the form of the front (ADR 0065, decision 6): 0 a tree of tubes with small heads, 1.25 to 1.5 a tube with a crown, 5
  a fan (measured with the form `all` of ADR 0070; ADR 0074 measured `take` at 1.5 and 5). Its default 1.5 is
  provisional (ADR 0070).
- **What the sensors read of the sinks**: at the start of a step, before the agent passes, a pass writes t / G_s of
  every cell and strain from the memory, the rates and the state as the flow of the step before left them (`takes` of
  `flow.wgsl`, PASS 5 of `flow.frag`, which also writes P̄ on WebGL2): 0 at a cell without a tube and while the front
  takes no flux. An agent reads its own cell once for its three sensors.
- **The order** (ADR 0067, decision 6): per strain the update, which reads the state of the step before; the sinks and
  the state of the step; then the pressure, which reads the rates and the state of the step.
- **Memory**: no buffer more. The uniform block of the flow holds S / I0 = 2 k in a slot after that of the sinks
  (`FLOW_TAKE_SLOT`), and the parameters the drift in a slot after every slot of the code before. The second lane of
  that slot holds the growth of the budget of the paid births (9.1). What the sensors read takes a texture: on WebGPU
  t / G of a layer per strain, 4 B per cell and strain; on WebGL2 P̄ and t / G in two targets of a lane per strain,
  32 B per cell (`sizing.ts` SINK_BYTES_PER_CELL, DRIFT_BYTES_PER_CELL_GL).

### 8.8 The supply from the foods

ADR 0132, an invention of this app. The setting `supplyReach` L_R in cells, with the flow, 0 = off by default. It says
which plasm is cut off from every food. Every cell holds a supply R of its strain, 0 to 1: the part of the reach that is
left. The flow, the pressure and D stay as they are. Code: `supply` in `flow.wgsl` and `flow.frag`, a CPU copy in
`flow-reference.ts`, the numbers in `supply.ts`.

1. **At a food.** R = 1 on a cell of a food that holds a tube, also when the cell is lit. This goes before all rules below.
2. **No covered food.** While the strain covers no food (no site has a port, 8.2), R = 1 on all its plasm. So a young
   colony does not starve before its first food, and nor does a colony that lost its last one.
3. **One hop per step.** Else R is the most that one of the 8 cells at a distance of 3 cells had in the last step, less
   the loss of the hop, and at least 0. The loss is 3 / L_R. Where the trail is thin it is 0.37.
4. **Closed ways.** A hop counts only if its target and the two cells between are open. While light shuts the way
   (7.9) they must also be dark.
5. **No plasm, no supply.** Else R = 0 where T_s < 0.45 of the low level of a tube, on a wall, and on a
   lit cell while light shuts the way.
6. **Thin** means T_s < 0.4 of the full level of a tube (8.1). An abandoned trail fades through this band, so it passes
   nothing on.

What R = 0 does, for an agent of the strain:

- It starves with the full chance of 0.02 per step, or 0.01 with the joined rules (8.9), whatever D says (7.1).
- No dead agent comes to life there (7.2).
- An agent divides only if its own cell or one of its 8 neighbours has supply (9), and the births that the flux pays ask
  the same (9.1). The own cell alone would stop the front: a front agent often stands on bare ground.
- Starving in this way leaves no mark: the ground of a dead branch is free again at once, if D left none (8.4).

Where a way to the food is open, R falls by 3 / L_R per hop. So L_R must be longer than the longest way through the plasm
from a food. After a cut, R falls everywhere behind it by one hop per step, so the plasm there starts to starve after
about L_R / 3 steps. R lies in the lane w of the flow memory as −1 − R. A value above 0 there is the role of a site
(8.2), which has R = 1. The value 0 means that the rule has not written the cell yet, and also counts as R = 1. With the joined rules
the lane holds the smell of new food too (8.9, rule 9).

**The trail of a full tube** (`flowFull`, ADR 0132) is the full level of 8.1 in deposits of the strain at a decay of 0.1.
The default 1 is the level of ADR 0029. With a lower level a wire of few agents counts as a full tube.

The app fits L_R to another grid of a scene: it grows with the long side, if the user has not set it
(`fitReach()` in `src/ui/state.svelte.ts`). With the joined rules (8.9) a lattice that does not fit the memory becomes a smaller one of the
same shape (`fitLattice()` in `src/engine/sizing.ts`, ADR 0143), and L_R follows that too.

**The reach of a scene on Slime mold** (ADR 0147) is max(2,200 · s / 896, 1.35 · w), each rounded up to 50, and at most
6,000. s is the long side of its grid, and w is the way in cells from its start to the farthest open cell, so also into
the dead ends. Plasm starves beyond its reach. In two scenes the way decides: w = 3,266 on 960 cells in the Corn maze,
and w = 3,263 on 936 in the Snail maze, so both have 4,450. A drawing without a scene and a version that the app makes
get the first term alone, since nothing there knows the way.

### 8.9 The joined rules of the body

ADR 0133, ADR 0143. The setting `trailGrowth` b_T, with the flow, with a Supply reach (8.8) and without one agent per cell, 0 = off by
default. It turns on ten rules together, since they were measured as one set. Code: `//#if TRAIL` and `//#if BACK` in `agents.wgsl`, `TRAIL`
and `BACK` in `agents.frag` and `tools.glsl`, `update` in `flow.wgsl` and `flow.frag`, the numbers in `src/engine/joined.ts`,
CPU copies in `src/engine/joined-reference.ts`, `flow-reference.ts` and `thick-reference.ts`. s is the strain of the agent, and D, B and R are
those of s.

1. **Growth on the trail.** In each step a dead agent draws a point of the grid (the point of the respawn, 7.2). It comes to
   life there, with a random heading, with the chance b_T · (1 − w_G · λ), where w_G is Light stops growth and λ the light
   of the cell (9). The cell must be open, have supply (8.8), lie outside a held cut, have D ≥ 0.01, and hold trail of s
   from 0.45 to 18 low levels of a tube (6.9). If this draw fails, the agent still has the respawn of 7.2.
2. **Starvation at half the chance**: 0.01 in place of 0.02 (7.1), also where the supply is out.
3. **The way back.** An agent that starves is dead and **on its way back**: its heading is −1. It
   lays no trail, and the picture does not draw it. In each step, in this order:
   - It comes to life where it is, with a random heading, if its cell is open, lies outside a held cut, has supply, holds
     a tube (B ≥ 0.05) and has D ≥ 0.01. **On food** it does so with any D (ADR 0143).
   - Else, where its cell has no supply, it joins the other dead agents: heading 0.
   - Else it looks at the 8 cells that lie 6 cells away in 8 directions, from a random first one on. It goes to the one
     with the most supply, if that is more than here and the way is free as for a move (7.5, 7.9).
   - Else it takes **a hop of the supply** (8.8): it looks at the 8 cells that lie 3 cells away along the axes and the diagonals, from another random
     first one on, and goes to the one with the most supply, if that is more than here. The hop is open where the supply passes: its 3 cells are no
     wall, and dark while light shuts the way. The walk of 7.5 asks more, since it starts at the place in the cell (ADR 0143).
   - Else **it waits** (ADR 0143). So plasm that has supply is never lost.

4. **Rest**: while no flux runs between foods (8.4), so while s covers fewer than two foods, a tube takes back the flow memory
   of fresh ground: D ← max(D, D + 0.0004 · (0.2 − D)). A starved tube has D ≥ 0.01 again after 127 steps. So the plasm of such a
   colony does not starve in its tubes, and when foods come back, the net thins as slowly as after a start. Without the
   rule the memory would stand still, and the weak tubes would go on starving.
5. **Empty tubes close** (ADR 0143). A cell with D < 0.01 that still holds a tube (B ≥ 0.05) starves, and its tube contracts:
   - **It lets less plasm in.** An agent steps onto it from a cell with D ≥ 0.01 only with the chance D / 0.01. Else it does what it does at a wall: it
     stays, turns to a random heading and lays no trail. From a cell with D < 0.01 it steps as before, so plasm moves on in a starved tube and leaves it.
   - **It holds less plasm.** An agent that steps onto it, from anywhere, lays its trail with the chance D / 0.01, with a draw of its own.

   D of a tube is 1e-4 or more, so at least 1 % of the steps pass. Ground with D < 0.01 and without a tube is free. The
   sensors do not know the rule. The straight line in D is a guess. And the flow memory follows the flux at **0.0004 per step** in
   place of 0.003 (8.4), so a tube without flux falls from D = 0.2 to 0.01 in 7,489 steps (4.2 h).
   The trail of a living tube spreads into the cells beside it and holds their B at 0.05 or more. Where D < 0.01 there, they stay closed, a skin of about 5
   cells. Few agents step into it, and none is born in it. So a net that has thinned grows out only where it smells new food (rule 9).

6. **Every edge keeps its flux** (ADR 0143). This solver runs in place of the one of 8.3, always over 8 neighbours and with the base
   conductance g0 = **0.005** (`JOINED.base`). The flux q of an edge from a to b is a state in each lane. It follows the drop of
   the pressure with some inertia, and it holds the weight w of its edge:
   - s = √Ĝ⁰, the root of the edge conductance without its weight, H(G_a + 1e-5, G_b + 1e-5) (8.1), as a half float;
   - k = s + s², and α = s / (s + 0.001 · (1 + s));
   - q ← α · q + α · k · 0.001 · w · (P_a − P_b);
   - P_c ← P_c − (Σ out q − Σ in q − σ_c I0 h_c) / (0.56 · 0.001 · Σ_n w_n k_n), with the P_c and the h_c of a site solved
     together.

   At rest q = w · Ĝ⁰ · (P_a − P_b), so the solution is that of 8.3. Only the way to it differs. The 1 + s in α
   damps the swing of the flux in a thick tube, and the s² in k keeps the flux at rest as it is (ADR 0151). The solver of 8.3
   keeps the drop of the pressure from step to step. A tube whose conductance grows then multiplies its flux, and beside new food the flux
   ran up to a thousand times what a food gives. Here a change of a tube changes only its friction. Each cell stores the flux of its 4
   own edges (east, south, south-east, south-west). The 4 lanes of an edge lie in 96 bits: 22 bits per lane and one exponent. The
   update (8.4) and the stream of the picture read this flux.

   The solver works on blocks of 8 × 8 cells. A block works while a tube lies in it, or in the quarter beside it of one of the 8
   blocks around it (on a periodic grid: anywhere in one of them). A block at rest costs nothing. **A block at rest and a cell without an
   edge hold no pressure and no flux.** So a food has a role (8.2) only while its port still conducts after the step: a food whose
   tube vanishes in the step has none. A step has **12 iterations**, and they run two at a time. P̄ of the sites is taken once for both,
   and the first pass of a step takes the pressure of the zero point off every cell.

7. **The wall of a tube** (ADR 0143). It has four parts. The first three are in the update (8.4), the last one is in 7.8.
   - **Shear.** On a tube with roles D ← max(1e-4, D + 0.0004 · (F − D)) with F = min(10, mean of Q² over two lanes / (2² · √max(D, 1e-4))) in
     place of f(Q). With D as the fourth power of the radius a, the shear at the wall goes with Q / a³, so F = D · (shear / 2)²: the wall grows where the
     shear is above its level and shrinks where it is below (Marbach et al. 2023). At rest D = (Q / 2)^(4/3), and that is Murray's law. The
     level 2 was fitted. The limit of 10 is numerics.
   - **Which lanes the wall reads** (ADR 0152). A lane keeps its roles for 300 steps (8.2). A change of the roles sends a wave through the net, and for about 150 steps the flux of the lane is
     wrong. So the wall reads lane k only where (t + 299 + 75 k) mod 300 ≥ 150, t the step: the flux that it reads is that of the step before. Two lanes count at every step, and each
     lane for half of the time. With two covered foods all lanes are the same. This is numerics: the organism has no roles that change at a stroke. When a food gets covered or lost, all
     lanes may change at once, and the wall reads that wave.
   - **Thickness.** G = B · (0.005 + D) · h on a tube and still 4 B on a tube on food. The thickness h follows the plasm in the tube: h ← h + 0.002 · (H − h), with
     H = max(0.02, min(1, T_s / 30)²) and T_s the trail after this step's diffusion. A new tube starts with h = H. No field holds h: the update reads it
     back from G, B and D of the step before. A tube on food has no h, so where a food is erased h starts from the 4 B of the food, 1 at most. A tube with more plasm conducts more, as Poiseuille's law says; the numbers 30, 0.02, 0.002 and the
     power 2 were fitted.
   - **The mark.** Every cell whose tube vanishes gets D = 1e-4, not only one with D < 0.01 (8.4).
   - **Age.** The wall of a cell counts ticks: one in every third step while the cell holds a tube, 500 at most, 0 without a tube. So it is old after 1,500 steps, 50
     minutes. a = ticks / 500 of the cell and the strain of the agent makes SO⁺ (7.8) smaller: SO⁺ − a · max(0, SO⁺ − 15). In an old tube a sensor
     reaches at most 15 cells farther than SO, and a strain with a smaller SO⁺ keeps it. This part is an invention.

   The age lies in the lane of the tube body: the memory holds y = B + 2 · ticks. B is y − 2 · ⌊y / 2⌋, and y ≥ 0.05 tells whether a tube is there. At 500 ticks a
   float32 near y has steps of 6e-5, so B can come back a little below 0.05 in a cell with a tube. So every rule asks y for the tube, never B. And G takes the B
   that the memory holds, or h would drift.

8. **The wall of a thick tube holds its plasm** (ADR 0143). h of a cell is G / (B · (0.005 + D)), at most 1 (rule 7). From a tube with h > 0.1 an agent steps into a tube
   with less than ¼ of that h only with the chance 0.05. Else it does what it does at a wall. Ground without a tube is free. A tube on food conducts 4 B, so it counts as
   thick. The code compares products and no quotients, since a graphics card does not round a quotient as the other does. The rule and its three numbers are an invention;
   that a tube has a wall is not.

9. **New food smells, and the nearest tube grows an arm to it** (ADR 0143). Code: `smelling` and `smells` in `flow.wgsl` and `flow.frag` (the first lists the foods that smell, once in a step), `smellAt`, `leads` and `armHolds` in the agent pass.
   Each strain has a smell E of 0 to 1,000 on all open ground, also on ground without a tube.
   - **Which food smells.** One that no tube of s covers. And, while s covers two or more, a covered one whose pressure lies at its limit against the mean of
     them: its tube does not join it to the others. A food of which no open cell is left has no smell. The held foods of a net are silent.
   - **How it spreads.** The source of a food is its open cell nearest the centre of the stroke, with a tube or without. At the 3 × 3 cells around it E ← min(1000, E + 0.25), so a food has its full smell after 4,000
     steps. If a wall or the border closes one of them, the cells at a distance of 2 whose way there is open take part too: the hops are 3 cells long, and else a third of the rows would not smell. Everywhere else, once per
     step, with a and b the largest E of the two cells 3 cells away along each axis: E ← (a + b − √(2 · 10² − (a − b)²)) / 2 where |a − b| < 10, and else max(a, b) − 10. That is the upwind
     step of |∇E| = 10 / 3 per cell (Rouy and Tourin 1992), so E falls by 10 per 3 cells in every direction and reaches 300 cells far. A hop counts only
     if its target and the two cells between are open. Light does not matter. No food smells: E = 0 at once.
   - **The news.** All tubes pass the news on, closed ones too: N ← the most N of a tube cell 1 or 3 cells away − 1000 · 3 / L_R, at least 0, a hop of 3 cells
     only through a tube. Only a living tube (D ≥ 0.01) adds what it smells itself: there N ← max(N, E). It falls with the loss of the supply (8.8), so with a reach above 300 cells it falls more slowly than the smell. Ground beside a tube hears it too, and passes nothing on.
   - **The front.** A living tube cell is a front where its E of the step before is above every N around it. E is the same in blocks of 3 × 3 cells, counted from the source of the food,
     so a straight edge of a tube has no front, and a tip that reaches into the next block alone is one. A front needs two covered foods, and food itself is no front. A front takes 0.3 I0 from
     its cell in every lane, as a food with only outflow does (rule 6). So flux runs into the arm and keeps it open.
   - **What the plasm smells.** S = ⌊E⌋ where E ≥ N, and else 0: only the part of the net that lies nearest smells the food. A sensor in a cell with S > 0 reads A_F · S / 1000 · the strength of
     the food scent at a food (6.4) more. But the first cell without a tube on the way from the agent to the sensor must smell too, so no agent smells through old slime.
     The lane w of the memory holds −1 − R − 2 · S. R has steps of 1.2e-4 beside S = 1000, and a hop costs at least 5e-4 (8.8).
   - **The way is open.** A step into a cell with S > 0 and with at least the S of the cell where it starts enters a closed tube always and lays its whole trail there (rule 5).
   - **Old slime does not stop the arm.** Where a cell with S > 0 gets a tube, D ← max(D, 0.2).
   - **The arm has a wall of its own.** Its ticks (rule 7) start at 501 and end at 1,001, so its wall counts as old at once. Until then an agent that stands on more trail than 9.5 steps into an
     arm cell with less than half of that trail only with the chance 0.05, by the same draw as in rule 8. So the arm stays narrow.

   The organism sends one front to a new food, from its nearest part, and the news goes through its tubes (Schenz 2018; Adamatzky and Jones 2009). Over old slime it
   goes when food lies ahead (Reid et al. 2012). The other parts are inventions: that ground carries a smell 300 cells far, that a food knows whether it is joined, and all numbers.

10. **Covered food smells less** (ADR 0153): it gives off 0.001 of its scent while plasm covers it (6.5).

- Supply rises toward the nearest covered food. So plasm of a dead end streams through its tube to the body, and the dead
  end empties from its tip.
- An agent that dies by Random shrinkage is not on its way back.
- A step of the way back checks walls and light on its 6 cells, but not plasm. So it can cross up to 5 cells of bare ground, for
  example a narrow cut. A hop of the supply crosses 2 (8.8).
- With a Supply reach of 0 none of these rules runs. The app gives settings with b_T above 0 a Supply reach of 2,200 cells on a grid of
  896, and in proportion on another one.
- On trail thinner than 0.45 low levels of a tube there is no supply, also without foods (8.8). An agent there starves with
  the full chance of 0.01.
- Growth of section 9 does not run: it needs one agent per cell. The colony grows up to its Capacity.

## 9. Growth and shrinkage

Jones 2011, Sec. 5.1; ADR 0025. Only with one agent per cell. Code: `shaders/growth.wgsl`, `gl/glsl/growth.frag`, a CPU
copy in `src/engine/growth-reference.ts`.

- **When**: the shrinkage test runs on steps with t mod Sf = 0, the growth test on steps with t mod Gf = 0, both from
  step 0, after the moves of the step. A step without a test runs no pass.
- **Windows**: n_G(c) is the number of agents in the Gw × Gw block around c, n_S(c) in the Sw × Sw block, both after
  the moves and with the agent's own cell. Wrap wraps; in a box and a dish, cells outside count 0.
- **Shrinkage**: an agent dies if n_S < Smin or n_S > Smax.
- **Growth**: a survivor divides if it moved in this step, Gmin ≤ n_G ≤ Gmax, at least one of its 8 neighbours is
  free, and (flow on) D_s ≥ 0.01 for its strain s on its cell after the moves, from the last step. With a supply from the
  foods it also needs supply on its cell or beside it (8.8). A neighbour is free
  if it is open and was empty after the moves. A diagonal neighbour is free only if the two cells beside the corner
  between it and the agent's cell are not both walls: with one wall a move from the agent's cell can reach it through
  the other cell, with two walls no move can (7.5). A cell outside a box or the dish is no wall here, as for a move.
  The agent claims one of the free neighbours at random, with the key of a move (ADR 0025, decision 35).
- **No child onto starved ground** (flow on, ADR 0053): a neighbour with D_s < 0.01, from the last step, is not free.
  The agent picks among the other free neighbours, with the same one draw, and it does not divide when every free
  neighbour is starved. So the rule of starved ground reads two cells: the cell of the parent (ADR 0029, decision 9)
  and the cell of the child. D_s is that of the strain of the parent, which is the strain of the child.
- **Only onto the territory** (rules of stage 4, 6.10): a neighbour outside the territory of the parent's strain is not
  free. The agent picks among the other free neighbours, with the same one draw.
- **The births that the flux pays** (rules of stage 4): every birth costs one from the budget of its strain (9.1, ADR
  0100). The agents at the rim of the colony claim the children that the budget pays first; then a parent of Jones'
  rule claims its child with a chance from what is left. A parent of Jones' rule makes no claim of its own then.
- **Light stops growth** (extended model, ADR 0050): the birth onto the picked neighbour m fails with the chance
  G_L · λ(m), G_L the setting Light stops growth and λ the light byte / 255 of m. The agent then makes no claim in this
  step and picks no other neighbour. The draw u is the first of a stream of its own (10), and the birth fails if
  u · 255 < G_L · byte, in f32. No draw is made when G_L · byte is 0, so a run with G_L = 0 or without light keeps its
  bits. The rule reads the cell of the child, not the cell of the parent: a parent in the dark does not divide into
  the light, and a parent on lit ground still divides into the dark. The default is 1. The Jones model does not have
  the rule: it packs G_L = 0 (`packParams()`). A link without the setting runs with 0, as it was made (`sanitize()`).
- **Births**: the winners' births are matched to dead agents of the same strain by rank, in a new random order of the
  cells each step. A birth without a dead agent is dropped. The capacity limits the population.
- **The child**: a uniform random position in its cell, a uniform random heading, no deposit in its step.
- **The cut and a wall**: while growth runs, an alive agent in the wound of a held cut or under a painted wall dies in
  the agent pass (7.1; ADR 0039), and the colony grows back into the wound from its margin by this rule. Growth runs
  while it is on and Gf > 0: with Gf = 0 no child is born, so the cut and a wall place their agents (7.2).

Defaults (Jones 2011): Gf 3, Gw 9, Gmin 1, Gmax 10; Sf 3, Sw 5, Smin 0, Smax 20.

### 9.1 The births that the flux pays

ADR 0071, the rule set of ADR 0065 (decisions 1 and 7) in the form of ADR 0067 (decision 1, `paidBy=rank`); every
birth from the budget, the plasm of the dead back to it, the flux per covered food and the cap on the credit since ADR
0100 (option 1 of ADR 0097). Code: the lines between `//#if TERRITORY` and `//#endif` in `shaders/agents.wgsl`
(`claim`, `pay`, `reborn`) and `shaders/growth.wgsl` (`test`, `rank`, `jones`, `win`, `birth`), the pass `state` of
`shaders/sinks.wgsl`; mode 1 to 3 with `#if TERRITORY` of `gl/glsl/agents.frag`, PASS 2, 4, 5 and 6 with `#if
TERRITORY` of `gl/glsl/growth.frag`, `gl/glsl/paid.vert`, PASS 3 of `gl/glsl/sinks.frag`; `src/engine/paid.ts`; CPU
references `paidClaims()` in `src/engine/growth-reference.ts`, `respawnStep()` in `territory-reference.ts` and
`nextBudget()` in `paid.ts`.

The paid births are the third of the rules of stage 4 (6.10). They run with the other rules (`territoryOn()`), in the
scenes of 6.10. An agent is not mass: it stands for an area of plasm (ADR 0098). The budget of a strain counts that
area: the flux that the front of a strain takes pays it, every birth costs one, and every death that the model makes
gives one back. So the agents and the budget of a strain change together only by what the food credits.

- **The budget** B of strain s is a float in its state (6.11). A reset sets it to 0.
- **What a step settles**: each pass counts its deaths and births, and the next pass settles them, as atomic counts
  do: the agent pass counts its deaths by random shrinkage and starvation (not those of the cut or a wall, 7.1), its
  respawns that wait and those that come to life (7.2); growth counts its deaths by shrinkage, the parents of Jones'
  rule that wait, and its births. Growth spends B' = B + D_a − R_a, the budget before the step plus the deaths and less
  the respawns of the agent pass, in float32 with one rounding (`budgetAfterMoves()`). The pass of the state takes
  B'' = B' + D_g − N_g, the deaths and the births of growth.
- **What the food credits**: while the front of s takes flux in the step (6.11), the budget grows by
  i · max(1, P_s), i = 2 · I0 / 20 (S / 20 with the flux to the front k = 1, and S / (20 k) with another k, so one
  birth costs 20 k of flux, ADR 0086), P_s the covered ports of the step: each covered food pays as one does (ADR 0093).
  But the credit is at most max(0, F − B''), F the agents of the front of the last growth step: the budget never grows
  above the agents of the front, and the cap takes no plasm off the budget (the cap of the prototype, `feedCap`). The
  CPU computes i once and gives it to the passes as float32 (`paidIncrement()`). Each operation rounds to float32 once,
  so both backends and the CPU give the same float (`nextBudget()`).
- **An agent of the front** of strain s in a growth step is an alive agent of s, a parent of Jones' rule too, whose
  cell has a sink rate r of s that is not 0 and a flow memory D_s ≥ 0.01, and that lies at the rim of the colony: one
  of its 8 neighbours is open, empty after the moves, and holds no tube body of s (B_s < 0.05). The rate, the memory
  and the body are those of the step before; a sink of that step holds its rate with a minus sign (6.11). The test
  counts the agents of the front of each strain.
- **The key**: an agent of the front with a free neighbour, free as for Jones' rule (open, empty after the moves, not
  starved, in the territory of s, and no diagonal one between two walls), draws u, the first draw of a stream of its
  own (12, 7.7), and gets the key −ln(1 − u) / |r|. Every other agent has no key, which the passes write as the
  largest float32. The passes compute −ln(1 − u) up to u = 1/2 as the series of 2 · atanh(u / (2 − u)) and above it
  as −log(1 − u): so the key is right to a few units in the last place also for a small u, where `log` near 1 may err
  by 2^-21 (WGSL and GLSL).
- **The sum P** (ADR 0100, part A): the test adds the rate of each agent with a key to P of its strain, in steps of
  2^-12 rounded to the nearest, (|r| · 2^24 + 2048) >> 12 (`shareSteps()`), in two counts: the steps / 64 and the rest.
  P is (high · 64 + low) / 4096 in float32 (`shareSum()`). So each count stays a whole number below 2^24 for fewer than
  2^18 agents with a key, which the float blending of WebGL2 adds without error.
- **The rank**: the ⌊max(0, B')⌋ agents of s with the least keys claim a child; of two agents with the same key the
  one with the smaller id comes first. This is the weighted order of Efraimidis and Spirakis: an agent comes early with
  odds in its sink rate. A GPU lets each agent with a key count the agents of its strain with a smaller key, and stop
  when the count reaches ⌊max(0, B')⌋. Those agents read every key of their strain. Of them, only an agent whose key k
  satisfies k · P < max(0, B') in float32 claims (`sharePays()`): so each agent of the front is paid with the chance
  1 − e^(−B' · r / P) at most, B' times the share of its sink in the rates of the front. Without it the rank pays every
  agent of the front once B' covers them, which the plasm of the dead does: then a sink on slime (weight 0.025, 8.7) is
  paid as one near fresh ground, and the Y-maze with slime on one arm lost its choice (5 : 5; ADR 0100, part A).
- **The claim**: an agent below the rank picks a free neighbour with the draw of Jones' rule (stream 4): among the
  free neighbours without a tube body of s if there is one, so that the child goes out, and else among all of them.
  Light stops the birth as it stops one of Jones' rule (section 9): the agent then makes no claim. It claims the cell
  with its claim key as a parent of Jones' rule does, and the winners are born as in section 9. The claims count into
  the paid claims K of the strain, also those that lose their cell.
- **The parents of Jones' rule** (ADR 0100): a parent of Jones' rule (section 9) claims nothing in the test. Of the n
  parents of strain s that made no paid claim, each claims the cell of its child with the chance
  min(1, max(0, B' − K) / n) (`payChance()`) and a draw u of a stream of its own (14, 7.7), u < the chance; the
  others do not divide in this step. So the front is paid first, and Jones' rule takes what it leaves.
- **A claim key of 0**: on WebGPU the claim key of one id in 2^32 is 0 in a step. A claim with it cannot be told from
  no claim, so that agent gets no key, and as a parent of Jones' rule it does not count and claims nothing. On WebGL2
  no claim key is 0.
- **Tools**: a dab of Inoculate places its agents without the budget, and the cut and a wall take their plasm away
  (7.1): the tools act from outside the model.
- **The state** of s after the step holds the budget, F of the last growth step and the paid claims of the step in its
  last three lanes (6.11); in a step without the growth test K is 0, and F stays.
- **Memory**: 4 B per agent for the keys (`PAID_BYTES_PER_AGENT`): on WebGPU after the state of 4 strains and the
  counts in the buffer of the state of the sinks, by id; on WebGL2 a target of the agents (`R32F`). The counts are 10
  whole numbers per strain (`PAID_COUNTS`, the last two the parts of P): on WebGPU 40 words in the same buffer, on
  WebGL2 a target of 10 × 1 texels. On WebGL2 the points of `paid.vert` with SHARE add the parts of P after the test
  and before the rank.
  The marks of the paid parents of the rank for the parents of Jones' rule reuse the buffer of the dead agents of
  growth on WebGPU, which `win` writes anew; on WebGL2 they are bits of the agents.

## 10. Start layouts

`shaders/init.wgsl`, `gl/glsl/init.frag`. Every agent draws a heading. The layouts: mixed (uniform; with one agent per
cell a random permutation of the cells), bands (the strains side by side), sectors, colonies (one disc per strain),
ring, center, line (below), empty (every agent dead) and food (every agent dead; for each strain one inoculate step
places about 50 agents of the strain on a food of its own, a disc of about 100 cells at half the density of a full
sheet: strain A at the start of the first food stroke of the list (a dab or a whole drag, 8.2), strain B on the second,
and so on, and a strain without such a food starts without agents; ADR 0025, ADR 0032; a start spot takes the place of a
food, below). With one agent per cell, claim rounds give each alive agent its own cell: 1 round for the mixed layout on
a periodic grid or a box, without walls; else 64 (`startRounds()` in `src/engine/pack.ts`); a loser of the last round
starts dead. Without the rule an agent draws again up to 32 times while its cell is not open. With a capacity above
Agents per cell, only the first agents of each strain start alive.

Line (ADR 0047; Tsuda, Jones et al. 2011, p. 11): a vertical strip around the middle column of the grid, 0.75 · H
cells high, and ⌈N / (0.75 · 0.75 · H)⌉ cells wide for the N agents that the buffer holds, at least 1 cell and at most
W. Every draw of an agent is uniform in the strip, so with one agent per cell about 0.75 of its cells hold an agent.

Start spot (ADR 0066; Reid et al. 2012 set a plasmodium on agar without food): a shape of the kind `start` of a scene.
With the layout food, strain k starts at the k-th start spot of the list, in the same disc and with the same step as on
a food, and a strain without a start spot starts on its food as above. A start spot is an edit of the list
(`EnvKind.start`, 7) that paints nothing: no byte of `env`, no outline, no stamp and no amount of slime. The engine
gives a simulation no stroke of one, and both backends would leave one out (`paintsEnv()` and `changesSlime()` in
`src/engine/types.ts`). The sweep keeps it under an erase and a wall: nothing on the grid shows it, so no stroke
clears it. Clear removes it with the rest of the list, and a reset then starts no colony there. A link holds it as it
holds every shape of its scene, by the bit of the shape; no link holds one as a stroke. Its radius is not read. The
three scenes of the Y-maze and Slime everywhere start their colony so: on the middle of the base of the Y-maze, and
1 cm inside the rim of the dish, opposite the glucose.

While the rules of stage 4 run, the start layout food gives each strain its start territory just before the step
that places its colony (6.10).

## 11. Parameters

Every parameter of the model, with its key in `src/model/params.ts`. The unit test `src/model/model-doc.test.ts`
checks that this table names every key.

| Key                 | Symbol   | Unit, range                                                          | Default           | Model    | Section |
| ------------------- | -------- | -------------------------------------------------------------------- | ----------------- | -------- | ------- |
| `sensorAngle`       | SA       | degrees, 0 to 180                                                    | 22.5              | both     | 7.3     |
| `sensorOffset`      | SO       | cells, 1 to 64                                                       | 9                 | both     | 7.3     |
| `rotationAngle`     | RA       | degrees, 0 to 180                                                    | 45                | both     | 7.4     |
| `stepSize`          | SS       | cells, 0.1 to 8                                                      | 1                 | both     | 7.5     |
| `deposit`           | depT     | per move, 0 to 50                                                    | 5                 | both     | 6.2     |
| `decay`             | decayT   | fraction lost per step, 0.0001 to 0.9                                | 0.1               | both     | 6.2     |
| `randomTurn`        | pCD      | chance per step, 0 to 0.5                                            | 0                 | both     | 7.4     |
| `sensorAdd`         | SO⁺      | cells, 0 to 63; SO + SO⁺ ≤ 64; 0 is off                              | 0                 | extended | 7.8     |
| `stepAdd`           | SS⁺      | cells, 0 to 7.9; SS + SS⁺ ≤ 8; 0 is off                              | 0                 | extended | 7.8     |
| `thickTrail`        | T⁺       | trail units, 1 to 1000, whole numbers                                | 40                | extended | 7.8     |
| `lookAhead`         | LA       | cells, 0 to 16                                                       | 0                 | extended | 7.8     |
| `stepNoise`         | η        | share of a step, 0 to 1; 0 is off                                    | 0                 | extended | 7.8     |
| `crowdLimit`        | c_l      | agents, 0 to 1000, whole numbers; 0 is off                           | 0                 | extended | 6.12    |
| `share`             |          | share of the population, 0.05 to 1                                   | 1                 | extended | 4       |
| `food`              | w_F      | weight, −2 to 2                                                      | 1                 | extended | 7.3     |
| `light`             | w_L      | weight, −2 to 2                                                      | 1                 | extended | 7.3     |
| `attraction`        | A[s][l]  | weight, −2 to 2; Jones: own weight ±1 only                           | +1 own, −1 others | both     | 7.3     |
| `density`           | %p / 100 | agents per cell, 0.01 to 8 (≤ 1 with one agent per cell)             | 1                 | both     | 4, 10   |
| `capacity`          |          | agents per cell, 0.01 to 8; 0: as density                            | 0                 | both     | 4, 9    |
| `diffusion`         | N        | passes, 0 to 4                                                       | 1                 | extended | 6.2     |
| `meanWindow`        | w        | cells a side, 3 to 15, odd                                           | 3                 | jones    | 6.1     |
| `foodStrength`      | wProj    | 0 to 0.5                                                             | 0.05              | both     | 6.4     |
| `lightStrength`     | wLight   | 0 to 0.5; Jones: the strength of the repellent                       | 0.05              | both     | 6.4     |
| `electrodeStrength` | wElec    | 0 to 1; 1 is the ±255 of Tsuda, Jones et al. 2011                    | 1                 | both     | 6.4     |
| `lightGrowth`       | G_L      | 0 to 1; 0 is off                                                     | 1                 | extended | 9       |
| `lightShuts`        |          | on or off: a lit cell is a closed door                               | off               | extended | 7.9     |
| `scentDecay`        | d_C      | fraction lost per step, 0.0001 to 0.9                                | 0.1               | extended | 6.4     |
| `coveredFoodFactor` | φ        | 0.0001 to 1                                                          | 0.001             | both     | 6.5     |
| `trailSaturation`   | K        | trail units, 0 to 1000; 0 is off                                     | 0                 | extended | 6.8     |
| `shrink`            | p_remove | chance per step, 0 to 0.002                                          | 0                 | both     | 7.1     |
| `growthEvery`       | Gf       | steps, 0 to 100                                                      | 3                 | both     | 9       |
| `growthWindow`      | Gw       | cells, 3 to 15, odd                                                  | 9                 | both     | 9       |
| `growthMin`         | Gmin     | agents, 0 to 225                                                     | 1                 | both     | 9       |
| `growthMax`         | Gmax     | agents, 1 to 225                                                     | 10                | both     | 9       |
| `shrinkEvery`       | Sf       | steps, 0 to 100                                                      | 3                 | both     | 9       |
| `shrinkWindow`      | Sw       | cells, 3 to 15, odd                                                  | 5                 | both     | 9       |
| `shrinkMin`         | Smin     | agents, 0 to 225                                                     | 0                 | both     | 9       |
| `shrinkMax`         | Smax     | agents, 1 to 225                                                     | 20                | both     | 9       |
| `flowStrength`      | I0       | the flux of each strain at a site, 0.1 to 32                         | 8                 | extended | 8.2     |
| `flowBase`          | g0       | conductivity of a tube without flow memory, 0.001 to 0.1             | 0.02              | extended | 8.1     |
| `flowFull`          |          | the trail of a full tube, 0.25 to 12 deposits                        | 1                 | extended | 8.1     |
| `supplyReach`       | L_R      | cells, 0 to 6000; 0 is off                                           | 0                 | extended | 8.8     |
| `trailGrowth`       | b_T      | chance per step, 0 to 0.02; 0 is no joined rule                      | 0                 | extended | 8.9     |
| `drift`             | δ        | weight of the pressure in a sensor, 0 to 5 (the rules of stage 4)    | 1.5               | extended | 8.7     |
| `frontFlux`         | k        | the sinks take S = 2 k · I0, 0.25 to 16 (the rules of stage 4)       | 1                 | extended | 8.7     |
| `slimeLife`         | L        | hours of model time, 0 to 240; 0 is no slime                         | 144               | extended | 6.9     |
| `slimeRepels`       | ρ_S      | repellent per step of a cell with slime, 0 to 0.3; 0 is off          | 0                 | extended | 6.13    |
| `slimeWeight`       | w_S      | weight of a sink on slime, 0.001 to 1; 1 is no avoidance (stage 4)   | 0.025             | extended | 6.11    |
| `freshReach`        | r_F      | steps of a path to ground without slime, 2 to 6 (stage 4)            | 6                 | extended | 6.11    |
| `model`             |          | jones, extended                                                      | extended          |          | 2       |
| `stepOrder`         |          | move-first, sense-first                                              | sense-first       | both     | 5       |
| `boundary`          |          | wrap, box, dish                                                      | wrap              | both     | 1, 6.3  |
| `collisions`        |          | one agent per cell, on or off                                        | off               | both     | 7.6     |
| `coveredFood`       |          | on or off                                                            | off               | both     | 6.5     |
| `growth`            |          | on or off (needs one agent per cell)                                 | off               | both     | 9       |
| `flow`              |          | on or off                                                            | off               | extended | 8       |
| `flowEdges`         |          | neighbours of a cell in the flow, 4 or 8                             | 4                 | extended | 8.1     |
| `territory`         |          | the rules of stage 4, on or off (they need growth and the flow)      | off               | extended | 6.10    |
| `layout`            |          | section 10                                                           | mixed             | both     | 10      |
| `seed`              |          | integer                                                              | 1                 | both     | 7.7     |
| `resolution`        | W or H   | cells on the long side of a grid shaped like the screen, 256 to 4096 | 1536              | both     | 1       |
| `lattice`           | W × H    | a grid of fixed size in place of `resolution` (ADR 0026)             | none              | both     | 1, 3    |

"Model: both" means the parameter acts in both models with every value of its range. The Jones model requires one
strain, one agent per cell, one diffusion pass and the own weight ±1 (`jonesFits()`), and binds the food weight and the
light weight to the own weight, the scent decay to the strain's decay, the share to 1, K and the flow to off, and the
settings of shared cells (`SHARED_CELL_KEYS`) to their defaults (`asJones()`). The settings of shared cells act only
without one agent per cell. With it they keep their values and do nothing. "Model: jones" means only the Jones model has the
parameter: the extended model binds it to its default (`asExtended()`). A Jones link made before ADR 0044 that holds
drawn light opens with `lightStrength` 0: until then drawn light had no effect in the Jones model (`sanitize()`, the mark
`rules` of a link). The Jones model has no slime: it binds the Slime life time to its default, and its passes get a life
time of 0 (`slimeSteps()` in `src/engine/slime.ts`).

`speed`, `exposure`, `bloom`, `style`, `gelColor`, `showScent`, `showTubes`, `showSlime` and `showFront` change only
the view and the playback, not the model. So do the looks of ADR 0113 and ADR 0116: `balance`, `gelDepth`, `clearGel`,
`fineTraces` and `relief`. While agents share cells, every style but `agents` draws every line of agents (ADR 0145). `showTubes` draws the picture of the tubes from the trail and the flow memory of each strain;
its rule is in [design.md](design.md), section 5, and in ADR 0034. While the flow is on, the view also draws grains that
move with the flux of each strain, with `showTubes` on or off (ADR 0095). With `showTubes` the view also draws the
veins, the tubes of strong flow, in a deeper shade of the colour of their strain (ADR 0099). `showSlime` draws the slime
field as a wet film on the ground; its rule is in the same section, and in ADR 0057. `showFront` draws a skirt around
young ground while growth is on, from the front stamps of section 6.9; its rule is in the same section of design.md, and
in ADR 0060.

## 12. The two backends

WebGPU (`*.wgsl`) and WebGL2 (`*.frag`, `*.glsl`) compute the same rules. The GPU tests run every rule on both. They
differ in these points:

- The keys of a claim and of a start round are different hash functions (32 bits on WebGPU, 24 bits on WebGL2). So
  runs with one agent per cell differ between the backends wherever claims conflict.
- The id is a bit field on WebGPU and the texel index on WebGL2. The rules read the same id.
- WebGL2 without float blending has no rule of one agent per cell, so neither the Jones model nor growth: there the
  backends differ in a rule.
- The light byte of a stroke may differ by ±1, a difference in a source.
- The territory (6.10) lies in textures of 4 cells per texel on WebGPU and in targets of one byte per cell on WebGL2,
  and the owners in a buffer that atomics fill and in a target that one point per agent fills. The push draws by the
  index of the cell, which both backends share: from the same territory and the same owners both push alike.
- The sinks (6.11) follow the paths in rows of bits over the 13 × 13 cells around a cell on both backends. WebGPU sums
  the cells of a workgroup of 8 × 8 and adds its sums with atomics; an addition that wraps the low word of R adds 1
  to the high one. WebGL2 sums them in a pyramid of `RGBA32UI` targets per strain over squares of 4 × 4, with the lanes
  R low, R high, C and N; its levels add the carries in the second lane, and the sign of a rate counts N. Both give
  the same integers, and from the same inputs the same rates and the same state as the CPU.
- The flow with the rules of stage 4 (8.7): WebGPU binds the rates and the state of the sinks as storage buffers to the
  update and the pressure, and reads the state in place, so the update of a strain still finds the state of the step
  before. WebGL2 samples the current copy of the state in the update, and the copies of the rates and of the state
  that the step writes in the pressure. The agent pass of WebGPU reads every layer of the pressure in one texture, and
  t / G in a texture of a layer per strain that `takes` writes per strain at the start of the step. That of WebGL2
  samples 14 textures: P̄ and t / G in two targets of
  a lane per strain, which PASS 5 of `flow.frag` draws per strain into its lane, in place of the 4 pressures (16 is
  the least that a device has). What the sinks take is a float32 on both backends, compared with the CPU to a
  tolerance, as the flow is.
- The paid births (9.1): WebGPU writes the keys by id after the state of 4 strains and the counts, and counts the
  agents of the front and the paid claims with atomics; its pass `rank` reads the keys in blocks of 16, and `win`
  finds a paid parent by its claim key in a neighbour. WebGL2 writes the keys into a second target of its test of
  growth, marks the agents of the front and the paid parents in their bits (`FRONT`, `PAID` with `GROWS`), so that the
  points of growth claim and give birth for a paid parent as for a parent of Jones' rule, and counts them with points
  into a target of 2 × 1 texels. A key is a float of `log` and a division, so a key of a GPU differs from that of the
  CPU by a few units in the last place: the tests compare the keys to 10⁻⁵ and the rank of the keys of the GPU exactly.

- The flow over 8 neighbours (8.1): both backends compile the update, the pressure and the stream as a variant
  (`//#if EIGHT` in `flow.wgsl` and `tubes.wgsl`, `#if EIGHT` in `flow.frag` and `tubes.frag`), and hold the weights
  as the same float32 literals. Without the variant each source is the one of the code before.
- The rules of shared cells (6.12, 7.8): both backends compile the agent pass and the diffusion pass that adds the
  sources as variants (`//#if THICK` in `agents.wgsl`, `//#if CROWD` in `diffuse.wgsl`, `#if THICK` in `agents.frag`,
  `#if CROWD` in `diffuse.frag`). They draw in the same order. Without a rule each pass compiles from the lines of the
  code before, except for the six lanes at the end of `Params`.
- The solver of the joined rules (8.9, rule 6) is a variant on both backends (`//#if JOINED` in `flow.wgsl` and `tubes.wgsl`,
  `#if JOINED` in `flow.frag` and `tubes.frag`, ADR 0143). WebGPU runs two iterations in a pass, WebGL2 one per draw. **Memory,
  pressure and flux have the same bits on both** (`joined.solver.gpu.test.ts`). The compilers of a graphics card put sums and products in
  another order, so both shaders mark each step of the sums, of the wall of a tube (rule 7) and of the smell (rule 9), with `exact()` or `exactly()`. The CPU copy differs in the last bits, because a
  graphics card does not round a quotient and a root to the nearest number.
- The joined rules (8.9) and the repellent of slime (6.13) are variants too: `TRAIL`, `BACK` and `REPEL`
  (`src/engine/agent-rules.ts`). They draw in the same order on both backends. Where agents share cells no claim conflicts,
  so both give the same number of living agents and of cells with a tube over the scene Living dish to step 1,500 (6 seeds).

- The placement of the cut (7.2) reads the trail in every pass that looks for the spot: on WebGPU `claim`, `settle`,
  `pay` and `reborn`, on WebGL2 the agent pass and the claim points. All read the trail of the step before.

Only the test of this solver compares the bytes of the two backends; the ADRs quote digests of runs made off-line.

## 13. Tests of the rules

All in `src/engine/sim.gpu.test.ts` on both backends unless another file is named.

| Rule                                    | Test                                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Order of a step, both orders, step 0    | "the order of a step" (four tests)                                                                                               |
| Turning (7.4)                           | the agent rule: keeps, turns right, turns left, random turn, all sensors equal                                                   |
| Moving and walls (7.5)                  | blocked by a wall; a step of 3 and of 8 cells; no slip through a corner                                                          |
| Walls block sensors (7.3)               | "walls block sensors"; sensor wall check in the extended model only                                                              |
| The 3 × 3 mean and the decay (6.1, 6.2) | "apply a periodic 3 × 3 mean, then × (1 − decay)"; rounding per order                                                            |
| The mean window above 3 × 3 (6.1)       | "the mean window (ADR 0046)": windows 3, 5, 15 in wrap, box and dish with walls; `diffuse-reference.test.ts`                     |
| Mass balance (6.2)                      | "balance mass with deposits"                                                                                                     |
| Edges and walls in each model (6.3)     | "diffuse trail, food and light at the edges and walls as the CPU reference does"                                                 |
| Jones' one map (6.4)                    | "keep trail + scent − repellent equal to Jones' one trail map"                                                                   |
| A repellent in the Jones model (6.4)    | "run a repellent in the Jones model as the extended model …"; "move the agents of the Jones model off a repellent source"        |
| Electrodes (6.2, 6.4, 6.7, 10)          | "the electrode tool (ADR 0047)": the bytes, both lanes against the CPU reference, Tsuda's field, covered food, the line          |
| Scent plateau and g (6.4)               | the plateau tests in each order; the scent against a CPU reference                                                               |
| Covered food (6.5)                      | the covered food tests, also WebGL2 without float blending                                                                       |
| Cut in the fields (6.6)                 | the cut clears the chemicals in the extended model only                                                                          |
| K (6.8)                                 | turns with saturation against a CPU reference                                                                                    |
| The slime field (6.9)                   | `slime.gpu.test.ts`: the stamps against the CPU copy; the life time; a reset; the Jones model; `slime-reference.test.ts`         |
| The Slime tool (6.9)                    | `slime.gpu.test.ts`, "the brush": against the CPU copy; erase, wall and Clear; `engine-env.test.ts`: the repaint, the link       |
| The amount of slime (6.9)               | `slime.gpu.test.ts`, "the amount of slime": against the CPU copy, step by step; the brush; a reset                               |
| The film of the slime (design.md, 5)    | `slime.gpu.test.ts`, "the picture": against the CPU copy; no pixel changes with the film off; no byte of the simulation          |
| The look of the electrodes (design.md)  | `electrode.gpu.test.ts`: the picture against the CPU copy; "of the electrode tool": the bytes of the outlines against it         |
| One agent per cell (7.6)                | at most one agent per cell, none lost; determinism                                                                               |
| Tools (7.2)                             | inoculate onto free cells; dead agents only; cut to free cells                                                                   |
| The cut and a wall, extended (7.2)      | "bring the agents back into their colony": against `cut-reference.ts`; a moving cut; a cut and a wall over the whole colony      |
| Under a wall, Jones model (7.2, 7.5)    | "agents under a painted wall": each one off the wall at its first open point, with its heading; outside a held cut; beside it    |
| The cut and a wall with growth (7.1)    | "the cut and a painted wall while growth runs": the agents die, none lands in a closed room; placed with Gf 0 or growth off      |
| Respawn and the cut (7.2)               | `flow.gpu.test.ts`, "respawn while the cut is held": no birth in the wound, with and without growth; outside it as before        |
| Growth (9)                              | growth against the CPU copy in each arena; no child between two walls at a corner; intervals; one agent per cell                 |
| The territory (6.10, 7.2, 7.6, 9)       | `territory.gpu.test.ts`: moves, respawn and births only onto it, two strains; the owners and the push in each arena; the start   |
| The corner of the push (6.10)           | `territory.gpu.test.ts`: no cell across a thin diagonal wall in 40 steps, both strains; `territory.test.ts`: the CPU copy        |
| The sinks (6.11)                        | `sinks.gpu.test.ts`: rates, sums and state against the CPU copy in each arena with thin walls, the X of walls, births, a carry   |
| The avoidance of slime (6.11)           | `sinks.gpu.test.ts`: the weights at a weight on slime of 0.3 and 1 and the reaches 2 and 4, against the CPU copy                 |
| The flow with the sinks (8.7)           | `flow-sinks.gpu.test.ts`: memory and pressure against the CPU copy, 2 strains in a dish with walls; a large R; the drift         |
| The drift `take` (8.7)                  | `flow-sinks.gpu.test.ts`: the turns of 256 agents on and off the tubes against the CPU copy; a shift of the tubes moves no one   |
| The paid births (9.1)                   | `paid.gpu.test.ts`: keys, rank, P, births, budget against the CPU copy, 2 strains, light; ties; a full budget on slime; below 1  |
| The start territory (6.10, 10)          | `territory.gpu.test.ts`: the disc in each arena, with walls; `engine-env.test.ts`: the disc of each strain, the restart          |
| No child onto starved ground (9)        | `flow.gpu.test.ts`: a growth step against the CPU copy with the memory of two strains, box and wrap; `growth-reference.test.ts`  |
| The mark of starved ground (8.4)        | `flow.gpu.test.ts`: a starved tube that vanishes leaves the floor, a fed one keeps its memory; ground recovers by the factor     |
| The time of the mark (8.4)              | `flow.gpu.test.ts`: eight times the share at a Slime life time of 18 hours; `flow.test.ts`: the share of each life time          |
| Flow (8)                                | `flow.gpu.test.ts`: both passes against the CPU copy, Kirchhoff, the dead end, the pressure limit, starvation and respawn rates  |
| The flow over 8 neighbours (8.1)        | `flow.gpu.test.ts`: both passes against the CPU copy, base 0.002; a diagonal vein over 8 and 4; no edge past a corner            |
| Base and flux to the front (8.1, 8.7)   | `flow-sinks.gpu.test.ts`: the flow with the sinks, base 0.002 and k = 2, the drift at k = 2; `sinks.gpu.test.ts`: budget         |
| The CPU copy over 8 neighbours (8.1)    | `research/front/research.test.ts`: the pressure and Q of the prototype with `stencil=8 solver=app`, to float32                   |
| Light shuts the way (7.9)               | `door.gpu.test.ts`: agent for agent as beside a wall, 7 cases; bytes 127 and 128; under light; tools; births; the sensors        |
| The supply from the foods (8.8)         | `door.gpu.test.ts`: against the CPU copy; starving; the flow bit for bit; `supply.test.ts`; paid births: `paid.gpu.test.ts`      |
| The joined rules (8.9)                  | `joined.body.gpu.test.ts`: agent by agent against the CPU copy; the walls of tubes; the way home; Rest; light; `joined.test.ts`  |
| The solver of the joined rules (8.9)    | `joined.solver.gpu.test.ts`: 20 steps against the CPU copy; Kirchhoff; blocks at rest; Reset; `flux.test.ts`                     |
| The smell of new food (8.9, rule 9)     | `joined.solver.gpu.test.ts`: 30 steps and any state, as the CPU copy; the reach; one front; `joined.body.gpu.test.ts`: the plasm |
| The wall of a tube (8.9, rule 7)        | `joined.solver.gpu.test.ts`: every kind of tube against the CPU copy; `joined.test.ts`; its picture: `tubes.gpu.test.ts`         |
| The repellent of slime (6.13)           | `repel.gpu.test.ts`: the field to the last bit against the CPU copy; the sensors; both backends; `repel.test.ts`                 |
| Food sites (8.2)                        | `sites.test.ts`: strokes and cells; `flow.gpu.test.ts`: a drag is one site, ports, two strains, touching dabs, an old link       |
| The unit of the trail (8.1)             | `flow.test.ts`: κ, and the levels at Jones' decay; `flow.gpu.test.ts`: a tube on a weak trail that decays fast                   |
| A colony for each strain (10)           | `engine.gpu.test.ts`: three strains in the Foraging maze start two colonies on the two foods                                     |
| A flow per strain (7.1, 7.2, 8, 9)      | `flow.gpu.test.ts`: no flux between two strains; starvation, respawn and growth by the memory of the own strain                  |
| Thick trail, uneven steps (7.8)         | `thick.gpu.test.ts`: agents against the CPU copy; the look ahead over a seam and a wall; the limits of 64 and 8 cells            |
| The limit of a crowd (6.12)             | `thick.gpu.test.ts`: the trail against the CPU copy in both orders, 0 to 2 passes, with and without covered food                 |
| The gate of shared cells (6.12, 7.8)    | `thick.gpu.test.ts`: no byte changes with one agent per cell or in the Jones model; `params.test.ts`, `pack.test.ts`             |
| Scale grows with SO                     | the network scale test (Jones 2010, Fig. 10)                                                                                     |

`flow-sinks.gpu.test.ts` tests the flow with the rules of stage 4 (ADR 0070) on both backends: 5 steps of the memory
and the pressure of two strains in a dish with walls against the CPU copy, one with a covered port and one whose tube
cells pay, with a tube that adapts only from the step after the first step with flux; a strain without a sink and with
one site keeps its flow memory; the sinks take S with the rates as R counted them, where their own rates would take
more than twice S; a large R, whose low word wraps; the turns of 256 agents of both strains by the drift `take`
(ADR 0075), with the drift 1.5 and 0, and with 3 covered foods and a trail (the drift of one food, ADR 0100), against
the CPU copy: on and off the tubes of their strain, with sensors on and off them, a sink rate on every cell, a strain
whose front takes flux and one whose front takes none, and every value exact; a shift of the pressure of every tube cell
of each strain by 200, which changes no move, where the form of before turns more than 20 agents otherwise; and the
memory of the drift on each backend. `flow-reference.test.ts` tests that the CPU copy lets the sinks take what the
sources give, to 10⁻⁶ of S, also when R is large, and the CPU copy of t / G and of the reads on cases made by hand. The
flow with the sinks and the drift run again with the levers of the crown (ADR 0086): 8 neighbours, the base conductance
0.002 and the flux to the front 2.

`flow.gpu.test.ts` tests the flow over 8 neighbours (ADR 0086) on both backends: both passes against the CPU copy for 6
steps with the base conductance 0.002, a wall with two ends and a dab under it; a vein of one cell along a diagonal
between two foods, which carries the whole I0 over 8 neighbours (Kirchhoff with the weights, Q = I0, the memory of
f(I0)) and nothing over 4 (Q = 0, it starves); and a wall of one cell beside one step of that vein, which stops both
foods at their pressure limit. `tubes.gpu.test.ts` tests the stream over 8 neighbours against the CPU copy in each
arena with a thin diagonal wall. `sinks.gpu.test.ts` runs the sinks with births at k = 2: the budget grows as at
k = 1. `research/front/research.test.ts` holds the CPU copy to the prototype (`stencil=8 solver=app`, and 4 edges): the
pressure after 16 iterations to 1e-5 of its largest value, and Q to 1e-6.

`paid.gpu.test.ts` tests the births that the flux pays (ADR 0071) on both backends, each case one growth step from the
moves of a twin without growth: two colonies of two strains with a tube body under their cores, starved cells, a thin
wall and light, where the keys agree with the CPU copy to 10⁻⁵ and the agents, the budget, the agents of the front and
the paid claims exactly, then a step without the growth test and one without a sink rate; two agents with the same
key, of which the one with the smaller id is paid, with a budget above the agents of the front for the other strain;
a budget below 1, which pays nothing and stays without an agent of the front; a budget that covers the front, where
the threshold k · P < B pays sinks near fresh ground often and sinks on slime seldom, with the two parts of P against
the CPU copy (ADR 0100, part A); and on WebGPU an agent whose claim key is 0. `paid.test.ts` tests the constants, the
key and its odds (Efraimidis and Spirakis), the series of the key in float32, the budget, the steps of P and the
threshold, and the CPU copy on cases made by hand.

`flow.gpu.test.ts` also tests the flow of each strain (ADR 0031) on both backends: each strain its whole I0 on its own
route between the same foods; the CPU copy for the strains s = 1 to 3 (the second of two, the third and the fourth of
four); a change of the number of strains during a run. For the food sites (ADR 0029, decision 17) it tests on both
backends: a dragged line, held in a link of before, is one site with its port at the covered cell nearest its start; a
strain covers a site from any of its cells, and its port moves to the covered cell nearest the centre; two strains on
the same strokes each carry I0 through cells of their own; two dabs that touch stay two sites; the CPU copy while a port
moves, with food under a wall and at the edge of a tube; a large site in lanes before and after its port, also with two
strains; a change of the sites during a run, also when the list gets shorter; 256 sites of 257 strokes; an erased cell
holds no port. `engine-env.test.ts` holds the engine to the rule: a drag of the brush is one site, a link gives the
sites of its list, and the start layout Food puts each strain on a stroke of its own.

`thick.gpu.test.ts` compares the random turn pCD with the CPU reference, for agents that share cells. Not tested: the
rate of random shrinkage. The value of the blocked heading is checked only beside a wall ("leaves an agent beside the
wall to its move").

## 14. Open points in the code

This one is open, not a rule. It was found while this file was written:

- A start round's stream of random numbers can equal another stream at a later step (7.7).

Closed on 2026-11-14: a site was the one cell at the start of a food stroke (8.2). So a strain covered a food dot only
at its centre, and where strains shared a food dot only the strains whose tube held that cell had it as a site (ADR
0031). And a dragged line of food gave a site for every segment of the drag, each with the whole flux. A site is a
stroke with all its cells now, and its port is the covered cell nearest its centre (ADR 0029, decision 17).

Closed on 2026-11-13: respawn (7.2) brought a dead agent of any strain to life, so with the flow a strain appeared that
nobody had inoculated (found by the owner). Every strain has a flow of its own now (ADR 0031). And the flow did
nothing for a strain whose trail stayed below 0.2 deposits, as in the scene Three strains with one agent per
cell. The levels follow the decay of the strain now (8.1, ADR 0032). A child of the growth rule could land between two
wall cells that touch at a corner, where no move can go (9); it no longer can (ADR 0025, decision 35).

Closed on 2026-11-15: an agent under a wall that was painted onto it was not moved off the wall. It could step out of
it, and deep in a thick wall it stayed there for good, alive, with every move blocked and no deposit. Such an agent is
placed off the wall now, as the cut places its agents (7.2, ADR 0038). And the cut and that rule placed their agents
at random open points of the whole grid also while growth ran. On the Tokyo map these points lay also in the sea
beyond the coast and on starved land, and growth made colonies of them there (ADR 0029, amendment 2026-11-15 (2)).
While growth runs, both kill these agents now, and the colony grows back from the margin of the wound (7.1, 9;
ADR 0039). And respawn drew its point anywhere on the grid, so a dead agent could come to life in the wound of a held
cut. A point in the wound is no respawn point now (7.2, ADR 0041).

Closed on 2026-12-25: without growth, the cut and a painted wall placed their agents at random open points of the whole
grid also in the extended model. In Closed rim, where most of the grid is empty, they made new colonies there, and the
scene was lost. In the extended model they go back into their own colony now (7.2, ADR 0131).
