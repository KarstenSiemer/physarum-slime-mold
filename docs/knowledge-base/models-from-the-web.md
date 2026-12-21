# Models and algorithms from the web

A search of the web on 2026-12-20, made on the owner's request. The question was: which published models or algorithms
can serve as examples for the next steps of this model? Six searchers looked at it from six sides: agent models, network
models, the front, other fields, data, and GPU methods. A second agent then opened every source again. It checked the
authors, the year and the claim. This page keeps only what passed that check. Where the check corrected a claim, the
page gives the corrected form. Nothing here is built yet. On 2026-12-21 levers tried parts of 1.1, 1.3, 1.6 and 1.7, and
none gave a thin margin with fine veins ([the numbers](../../research/front/margin-rules-numbers.md)). **1.1 and 1.3
stay open**, because their main ideas did not run:

- 1.1: squares of sinks that switch every 1,000 or 2,000 steps or never, with one draw per strain. The sheet got
  thinner, 8.5 to 10.3 cells against 12.5 to 13.9. The patches per lane, drawn again every 30 to 60 steps, and D by the
  mean of Q² over the lanes did not run.
- 1.3: the flow rule without the saturation. The background term that fades with age did not run.
- 1.6: the window on the paid births, with 5 × 5 cells in place of 3 × 3 (see there).
- 1.7: a risk of death of 0.003 and 0.01 per step behind the rim.

Each item needs a study and pictures for the owner before it goes into the engine.

The open problems of the owner on 2026-12-20:

- **Point 6:** with the rules of the growth front, the margin is a thick even sheet. The organism has a thin front with
  many fine veins behind it, and they join into fewer thick tubes further back.
- **Point 4:** the pressure solve of the flow takes 88 to 94 % of the time of a step.
- **Point 5:** the look.

Two general results:

- No paper couples Jones' agents with a Tero pressure solve. The extended model is new in this respect.
- No source measures the width of the margin, or the veins per mm behind the front of _P. polycephalum_. This app must
  measure it itself (the last part of this page).

Names: a **sink** takes flux in, a **source** gives flux out. **D** is the conductance memory of a cell
(`docs/model.md` 8.4).

## 1. Point 6: a thin front and fine veins behind it

### 1.1 Sinks that switch on and off at the front (the strongest candidate)

Sources: Ronellenfitsch and Katifori, PRL 123:248101 (2019), [arXiv:1707.03074](https://arxiv.org/abs/1707.03074);
Corson, PRL 104:048703 (2010); Katifori, Szöllősi and Magnasco, PRL 104:048704 (2010); Hu and Cai, PRL 111:138701
(2013).

What it does: with fixed, even loads, the best network is a tree with few thick tubes. When the sinks switch on and off
at random, loops and fine veins stay, and the hierarchy stays too. In Ronellenfitsch and Katifori the conductance follows
the mean of Q² over many load patterns. The width σ of the patches of sinks decides the result: a small σ gives a dense
mesh, σ of about 1 to 4 edges gives a hierarchy with loops, and a large σ gives a tree. Hu and Cai find a critical chance
that a sink is open: above it the network becomes a tree, below it keeps loops.

Why it fits: the sinks of the front take the same flux in all 4 lanes and are a mean over 100 steps (`docs/model.md`
6.11). That is the fixed load that makes trees. Only the food sites have random roles today (8.2).

The form in this model: in 6.11 and 8.7 each lane opens a patch of width σ cells among the front cells, drawn again every
30 to 60 steps, with the same total S_s. In 8.4, D follows the mean of Q² over the 4 lanes. The rate of a sink also
orders the paid births (9.1), so the front moves with the patches. That can make fingers.

Cost: almost none. Risk: the warm-started Jacobi solve of 16 iterations converges worse when sinks jump; measure the
residual. Evidence: leaves and the retina; the abstract names _Physarum_, but the paper does not measure it. The
shuttle flow of the organism has a period of about 1 to 2 min, 30 to 60 steps; this is an analogy, not a proof. Code:
[hronellenfitsch/phenotypes](https://github.com/hronellenfitsch/phenotypes) (MIT, Julia).

### 1.2 Veins from the history of the front (Schenz 2019, made for _Physarum_)

Source: D. T. Schenz, doctoral thesis, Hokkaido University, 2019, chapter 4,
[PDF](https://eprints.lib.hokudai.ac.jp/repo/huscap/all/74323/Daniel_Thorsten_Schenz.pdf); Schenz et al., J. Phys. D
50:434001 (2017).

What it does: part 4.1 replaces random inlets and outlets by pressure waves from a model of calcium and contraction, and
couples them to the front and to Tero's reinforcement. Veins form right behind the front only when the front moves as
fast as the veins form. A front that is too fast gives one network over the whole body. Part 4.2 links each point of a
new front to the nearest point of the older front as a channel. Channels that go through stay; blind ends die. So many
parallel veins form, and they join further back.

Why it fits: it is the only model of _Physarum_ for this picture. The speed of the front does not explain the thick
margin here. The front is about 10 times too fast only in scenes without the rules of the growth front
(`docs/fidelity.md`, row 6). With them the Crown of veins grows at 1.4 to 1.6 cm/h, and its sheet is 12.5 to 13.9 cells
deep at step 16,000 (3 seeds). At 0.9 cm/h (half the push, 2 seeds) it is still 12.2 to 12.9 cells deep.

The form in this model: the stamps of the front exist (6.9, ADR 0060). Part 4.2 can become a measure or a rule for
channels. Part 4.1 gives a reason for the switching loads of 1.1. Cost: small. Code: none. The docs used only its
numbers before (50 min, 195 s).

### 1.3 A background term that fades with age, and the saturation of f(Q)

Sources: Ronellenfitsch and Katifori, PRL 117:138301 (2016), [arXiv:1606.00331](https://arxiv.org/abs/1606.00331);
Watanabe and Takamatsu, PLoS ONE 9:e89231 (2014); Tero et al., Theory Biosci. 127:89 (2008).

What it does: dK/dt = a(F/F̂)^(2γ) − bK + c. The background production c keeps every edge alive, and growth lets c fade
exponentially. First an even mesh forms, then the largest veins, then the smaller ones.

The form in this model: in 8.4, D ← D + 0.003·(f(Q) − D) + c0·exp(−age/τ), with the age from the stamp of the front.
τ times the speed of the front sets the width of the young zone.

Limits: D acts on the agents only through starvation (felt only below D ≈ 0.01), respawn, the birth threshold and the
drift (8.5, 8.7). A hierarchy in D shows only when D next to the veins falls below about 0.01. Also, this term builds
thick veins first, and the organism builds many thin veins first (Schenz). The order in time must be checked.

An open question: f(Q) = Q^1.8 / (1 + Q^1.8) saturates at 1. All the network papers use a power law without saturation
(2γ = 4/3). Untested hypothesis: near the sinks every cell then goes to D ≈ 1, which gives an even sheet. Tero 2008
explains the saturation by a largest diameter and by thixotropy. Watanabe and Takamatsu find unstable networks above an
exponent of 1.3; whether that limit means the exponent of a sigmoid is not confirmed. Cost: one exp per cell.

### 1.4 Gel that the flow breaks (Guy, Nakagaki and Wright 2011)

Source: PRE 84:016310,
[PDF](https://www.math.ucdavis.edu/~guy/papers/guy_nakagaki_wright_PRE.pdf).

What it does: the gel θ grows at an even rate and breaks faster under fast flow: θ_t = k+ − k0·exp(b|u|)·θ. The
conductance is 1/θ. Above a critical pressure gradient a channel opens, and the flux jumps about 70 times. It closes only
at a lower gradient (hysteresis).

The form in this model: cells of the sheet without a tube conduct only the ghost value 1e-5 today (8.1). New would be a
conductance θ of their own that adapts (8.1, 8.3, 8.4). The sigmoid f(Q) is already bistable, so only its use on the
sheet is new. The channels of Guy are µm wide and a cell is 0.54 mm, so the model transfers only as a rough analogy.
Cost: one pass, 4 B per cell and strain; a contrast of conductance up to 70 slows Jacobi. Evidence: PIV on
microplasmodia, where a channel opens within one period; computed in 1D only.

### 1.5 Flux from the change of volume (Heaton et al. 2010)

Source: Proc. R. Soc. B 277:3265, [arXiv:1005.5305](https://arxiv.org/abs/1005.5305).

What it does: the plasm cannot be compressed, so the flux into a region equals the change of its volume: q = −dV/dt. In
fungi, cords with a high predicted current grew thicker (ρ = 0.33).

The form in this model: 8.7, 6.11 and 9.1. Cells that lose plasm become sources: that is the thinning sheet. Births at
the front and veins that grow thicker become sinks. The sum of each strain is zero; the sum pyramid of 6.11 gives it.
Note: in the organism the sheet gives its mass to the veins (Schenz, 195 s), so the sheet is a source, not a sink.
Evidence: fungi, not _Physarum_.

### 1.6 Births only where the plasm is thin (Adamatzky and Jones 2010)

Source: Natural Computing 9:219 (2010), [arXiv:0901.4556](https://arxiv.org/abs/0901.4556), p. 5.

What it does: a new agent is born only when the 3 × 3 window holds 0 < n < 4 agents. A full sheet cannot fill itself.

The form in this model: the paid births of the front (9.1) skip G_min and G_max. Those values (today 9, 0 to 1, 10)
gate only the births of Jones' rule. Without that rule the sheet of the Crown of veins is thinner, 11.0 to 11.9 cells at
step 16,000 against 12.5 to 13.9. A window on the paid births too was tried on 2026-12-21, with 5 × 5 cells and not the
3 × 3 of the source: with fewer than 6 agents in it the sheet is 9.6 to 10.1 cells deep, and the front slows from
1.4 to 1.6 down to 0.9 cm/h. It does not stop. Fewer than 9 or 12 change little (12.1 to 13.0 cells). No fine veins came
(2 seeds each, WebGPU).

### 1.7 Pores behind the front from a risk of death (a hypothesis)

Sources: Jones, [arXiv:1503.06579](https://arxiv.org/abs/1503.06579), section 4.3; Evangelidis, Jones et al., Sci. Rep.
7:7010 (2017), Fig. 9.

What it does: growing pores turn a sheet into a mesh. Jones warns that agents removed too fast bring the holes back.

The form in this model: in 7.1 and 9.1 the risk of death grows with the age since the stamp of the front. In Jones the
holes are an artefact that he avoids. The rule behind the front is this app's own idea.

### Checked, but a weak fit

- The steering of MCPM (Elek et al. 2022): its numbers do not hold for the limit case; a smaller s gives more sheet.
- Explorer and networker states (Reginato 2025): births only on food.
- The vacant-particle automaton (Gunji 2008): it runs serially.
- The continuum of Hu and Cai: it depends strongly on the grid and is costly to solve.
- Leaf venation by space colonization (Runions et al. 2005): its flow runs the other way.
- Meinhardt 1976: it adds made-up morphogens.
- Secomb 2013, Edgar 2021, Kramar and Alim 2021: the direction of the flow or the organism does not match.
- Dielectric breakdown (Niemeyer 1984): it changes only the outline (fingers, ADR 0085), not the veins.
- The cellular automata of Tsompanas and of Dourvas, and the poroelastic models (Radszuweit, Kulawiak): no fit, or
  already in `research/front/PLAN-2026-11-22.md`.

## 2. Point 4: the pressure solve

The pressure pass is very likely bound by the memory bandwidth. At 1536² with 3 strains it moves about 7.2 GB per step;
at about 150 GB/s that is about 48 ms, against 56 to 61 ms measured. This is an estimate.

1. **Edge conductances once per step.** `pressure()` in `src/engine/shaders/flow.wgsl` computes `openXY` and `ghostEdge`
   again in each of the 16 iterations, for 4 neighbours. A texture of edges per step does the same arithmetic on both
   backends. The bytes should stay; `research/flow/engine/digest.gpu.test.ts` checks it.
2. **Temporal blocking** (Matsumura et al., AN5D, CGO 2020, [arXiv:2001.01473](https://arxiv.org/abs/2001.01473)): one
   dispatch computes k iterations in workgroup memory. The bytes stay (check the fma behaviour). WebGPU only; WebGL2
   computes the same rule without blocking. Expected 1.5 to 3 times, not measured. Little gain on SwiftShader in CI.
3. **Multigrid as a preconditioner of CG.** McAdams, Sifakis and Teran, SCA 2010: the residual falls by a factor of 10
   every 2 iterations, at any grid size. The conductance here jumps from 1e-5 to 4, which needs weighted transfers
   (Grady and Tasdizen 2005) or a 2 × 2 aggregation with summed conductances. References for the code: Goodnight et al.,
   Graphics Hardware 2003 (render-to-texture passes, for WebGL2); Shaderous, arXiv:2611.31162 (MIT, WGSL, red-black
   Gauss-Seidel, one V-cycle per step). **This is a change of a rule:** the local solve gives 2 to 4 times the exact
   flux (ADR 0029, decision 6), and the scenes are tuned to it. The owner decides.
4. **Small levers:** a warm start with P = 2P(t−1) − P(t−2). Red-black SOR gives at most about 2 times and is better as
   the smoother of a multigrid. A solve on active tiles only changes the pressure next to the network and so the rule of
   the front.

## 3. Point 5: the look

1. **Absorption by thickness per colour channel (Beer-Lambert), with Fresnel and the refraction of the agar** (van der
   Laan, Green and Sainz, I3D 2009). The glow at `src/engine/shaders/render.wgsl:325` runs as 1 − exp(−…) toward white.
   With σ_b > σ_g > σ_r, thick plasm turns a deeper orange but never white, and the agar shows through thin veins. The
   thickness comes from the tube body B or the radius (ADR 0034), so from the model. Cost: about 15 operations per
   pixel.
2. **A trail without diffusion for the picture** (MCPM; PolyPhy, MIT): T ← a·T + visits. It gives sharper edges than the
   3 × 3 mean. It shows no veins that the agents do not form. Display only; the digests stay.

The scale: real fine veins are 10 to 140 µm wide (Marbach et al. 2023). A cell of a 1024 grid on 90 mm is 88 µm, so the
fine veins must show as graded values inside one cell.

## 4. Data and measures

- **Harrington and Harrington 2026**, Zenodo [10.5281/zenodo.22868368](https://doi.org/10.5281/zenodo.22868368),
  CC BY 4.0: 24 dishes with oat flakes, 300 dpi (11.81 px/mm), 51,036 dish frames, 132.9 GB. The record gives no scan
  interval. No masks; the images are mirrored. The best open target for the width of the margin and the veins per mm.
- **Slime Mold Graph Repository**, doi 10.17617/3.XWST2Q: 36 series, 3,134 graphs, one image every 120 s. No licence
  is stated. NEFI (BSD-2) makes the same format from the pictures of this app.
- **Saiseau et al. 2022** ([arXiv:2209.11305](https://arxiv.org/abs/2209.11305)): a sheet turns into veins with
  T_E = (1.95 ± 0.86) × 10⁴ s, about 9,750 steps; E_C rises 2.53 times in 30,000 s. The structure tensor exists here
  (ADR 0080). Measured on rings without an advancing front.
- **Patino-Ramirez et al. 2021** (Sci. Rep. 11:1498): a mean node degree of 2.65; edges ≈ 1.35 × nodes; four times the
  area after 10, 21 and 26 h.
- **Rosina and Grube 2025** (J. R. Soc. Interface): a box-counting dimension of 1.533, the asymptote of a fitted curve,
  reached at about 15.5 h; 92 mm dish, one frame per minute for 24 h.
- **Baumgarten, Ueda and Hauser 2010** (PRE 82:046113): node degree 3, exponential lengths, log-normal widths. Their
  paper of 2015 gives log-normal lengths; the stage is the likely reason.
- **Marbach et al. 2023**: of 200 veins, 80 shrank (about 44 % of those classified).
- **Schick, Kramar and Alim 2024** (PRX Life 2:033005): the solidity A / A_hull falls to about 0.2 in the state of
  lightning-like fronts.
- **Chen et al. 2012** (zebrafish): the flux falls 142 min (4,260 steps) before a segment thins. A template for a test
  with the stamps of the front.
- **Chen, Han and Si 2026** (arXiv:2612.13733): loop count and total length follow a power law; a check against
  Baumgarten 2015. No code.
- **Missing:** Takamatsu et al. 2009 (J. Theor. Biol. 256:29), through a library. Baumgarten and Hauser 2014 (EPL
  108:50010) is an unconfirmed source of 2.5 veins per mm.

## 5. An order of experiments

1. **Measure first.** A script in `research/front/` measures the same things on pictures of the app and on 1 to 2
   dishes of Harrington: the speed of the front, the width of the margin, the veins per mm at 1, 2, 5 and 10 mm behind
   the front, E_C, the solidity, the box-counting dimension and the loop count.
2. **A CPU prototype on 10 seeds, the cheapest levers first:** (a) sinks that switch at the front (1.1); (b) a shorter
   mean than 100 steps in 6.11; (c) the exponent and the saturation of f(Q) (1.3); (d) the background by age (1.3).
   Check the order of the veins against Schenz.
3. Then the conductance of the sheet after Guy (1.4) and the sources after Heaton (1.5). Last, the birth window in 9.1
   (1.6) and the risk of death (1.7).
4. **Pictures and numbers go to the owner before anything goes into the engine.** Then: an ADR, `docs/model.md`, WGSL
   and GLSL, `mutate.ts`, the digests.

Beside this: the edge texture of the pressure solve, measured on a quiet machine, then temporal blocking. Multigrid as a
study in `research/flow` against ADR 0029. The look starts with Beer-Lambert, first as pictures.
