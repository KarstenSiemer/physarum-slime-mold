# TODO

Plan: [docs/design.md](docs/design.md). Decisions: [docs/adr/](docs/adr/). Sources:
[docs/knowledge-base/](docs/knowledge-base/). Mark items `[x]` only after they are verified.

## M0 Research and plan

- [x] Read Jones 2010 (all 28 pages, all figures) → `knowledge-base/jones-2010-model.md`
- [x] Read Fogleman Go repo incl. git history of preset formats → `knowledge-base/variants.md`
- [x] Read Sage Jenson's page and diagram → `knowledge-base/variants.md`
- [x] Verify WebGPU in headless Chromium (macOS Metal, Linux SwiftShader) → `knowledge-base/webgpu-platform.md`
- [x] Browser support matrix and fallback decision → ADR 0003
- [x] Extended models (36 Points, growth, MCPM) and GPU techniques → `knowledge-base/gpu-techniques-and-extensions.md`
- [x] Hosting, Renovate, CI hardening, pre-commit → ADRs 0011–0016
- [x] Audit/security skills research (report in session; install pending, see M5)
- [x] Design plan `docs/design.md`; ADRs 0001–0016

## M1 Scaffold and tooling

- [x] Vite 8 + Svelte 5 + TypeScript 6.0 (not 7: peer ranges of `typescript-eslint` and `svelte-check`)
- [x] ESLint (strict type-checked) + Prettier + `svelte-check`, strict `tsconfig`
- [x] Vitest unit (Node) and browser mode (Chromium + WebGPU)
- [x] Playwright e2e with platform WebGPU flags (verified on Metal and in a GPU-less Linux container)
- [x] `.pre-commit-config.yaml` (all hooks pass; installed for pre-commit and pre-push)
- [x] CI workflow, security workflow (zizmor, Scorecard), dependency review
- [x] Renovate config + self-hosted workflow (GitHub App setup is an owner step)
- [x] GitHub Pages deploy job (repository settings are an owner step: `scripts/github-setup.sh`)
- [x] `.claude/launch.json` for the in-app preview

## M2 Simulation core (WebGPU)

- [x] `model/params.ts` schema + `sanitize()` + fuzz tests
- [x] Device setup with raised limits; device-loss message
- [x] Init pass with 7 layouts; distinct cells in collision mode for the mixed layout
- [x] Collision mode: every agent on a free cell from the first step, in every layout, also when it moves out of a wall or the dish, and without rounding into the next cell: claim rounds after init, every scene with the rule starts with no shared cell on both backends (ADR 0008, ADR 0019, 2026-11-10)
- [x] Food, light and walls survive a new grid, density, arena and the out-of-memory step-down: an edit list painted on every new simulation, on another grid through the canonical frame of the arena it was painted in: a dish's short side, or the stretched grid of a box or a periodic grid; strokes that later strokes cleared completely on the grid on screen leave the list (ADR 0019, owner decision 2026-11-10)
- [x] Moves check every cell they cross for walls; one wall threshold (byte 128) in WGSL and GLSL (ADR 0019, 2026-11-10)
- [x] Walls block sensors: a sensor whose way from the agent passes through a wall reads BLOCKED, with the walk of the moves up to 92 cells; agents far from every wall skip the walk (clearance per 8 × 8 tile); without walls the agents and trail stay as before, bit for bit (ADR 0020, 2026-11-10)
- [x] Since walls block sensors, repelling strains keep a band of about half the sensor distance free along a wall, and their spots and stripes line up along it; before, they gathered against walls (ADR 0020). The owner keeps this (decision 2026-11-10)
- [x] Long sensors among many walls cost the most since walls block sensors: Three strains (3,981,312 agents on 1536 × 864) among the Maze's walls with a sensor distance of 64 takes 2.4 to 2.7 times as long per step on WebGPU and 1.9 to 2.4 times on WebGL2, where it then runs at most 14 to 20 frames per second (M3 Pro, ADR 0020). The owner keeps this cost (decision 2026-11-10). A cheaper walk could end once the clearance of a tile it enters is above the rest of its way, or use a finer clearance; neither is measured
- [x] Model switch "Jones" and "Extended" (owner decisions 2026-11-11, ADR 0022): "Jones" holds only Jones' published rules (one strain that follows or flees its own trail, one agent per cell, one 3 × 3 mean, food in the trail map); "Extended" is Jones plus this app's additions (several strains, light, a scent decay of its own, agents that share cells, more diffusion passes, sensors that walls block, trail saturation K, scent scaled by g(d) = (d / (1 − d)) / (0.1 / 0.9)). The 8 scenes from Jones 2010 run on Jones, the other 7 presets and the default settings on Extended, all bit for bit as on the base (15 presets and the default settings, 500 steps, WebGPU and WebGL2, M3 Pro)
- [x] The Jones model's panel offers only Jones' settings; a switch to it keeps strain A and says what went; links that set a value Jones does not have open in Extended, and a Jones link holds no K, light or scent decay of its own (ADR 0022)
- [x] Review of the strict model's settings and panel (ADR 0022, decisions 24 to 31): an old link opens as Jones only if Jones runs it as it was made (the Maze and Fleeing light opened as Jones); the tool follows the model after a preset or a link; Scent decay has the range of the strain's Decay; Jones sets the share to 1; the switch notice names every changed value; the panel says that drawn light has no effect in Jones; a held agent tool acts only while it is selected
- [x] A repellent source in the Jones model (ADR 0044, 2026-11-15): Jones' papers project a repellent as a source below 0 onto the lattice of the trail (Jones and Adamatzky 2015, Sec. 4.1; Tsuda et al. 2012, p. 10), so the Jones model reads drawn light as such a source and names it Repellent; a Jones link from before with drawn light opens with a repellent strength of 0 and runs as it was made; the papers' facts are in `docs/knowledge-base/jones-later-papers.md`
- [ ] The repellent and the food of the Jones model spread with a 3 × 3 mean and a strength of at most 0.5 (a source of 127.5). Jones' papers with repellents use a 5 × 5 mean and node weights up to 0.7 (Jones and Adamatzky 2015, p. 7 and Fig. 14) and a 15 × 15 mean with sources of ±255 (Tsuda et al. 2012, p. 10). The mean window is a setting since ADR 0046. The scene Electrotaxis has Tsuda's window and sources (ADR 0047), and the scene Voronoi diagram has the 5 × 5 mean of the paper of 2015 with a strength of 0.5 (ADR 0048). Jones' light rule of 2012 (weaker sensors on a lit agent) and his consumption rule of 2012 are not built (`docs/fidelity.md`, rows 13 and 18)
- [x] Covered food: a food cell releases the covered-food factor while the 3 × 3 window around it holds an agent, in both models; the factor is a setting per scene, 0.001 by default; always on in Slime mold since ADR 0153 (Adamatzky and Jones 2010; Jones and Adamatzky 2014 use 0.01 for food at a point; ADR 0022, ADR 0024)
- [ ] Default settings and start scene: stay at scent decay 0.1 with K off on the extended model, as now, or set K or a lower scent decay (owner decision, ADR 0022). Measured (ADR 0022, 10 seeds, a UI dab 20 cells from the network): the default settings reach it in 3 of 10 seeds today, in 10 of 10 with the extended model, K 30 and decay 0.003, but then each dab takes 5 to 8 % of all agents; K 100 at decay 0.1 holds 2 % per dab and reaches it in 8 of 10. Pictures in the pull request
- [x] Covered food cost 0.6 to 2.2 ms per step on WebGPU and 5 to 23 ms on WebGL2 without the rule of one agent per cell (1.5 to 4.4 million agents, M3 Pro), for a count of all agents (ADR 0022). Where agents share cells it now reads the deposits of the step, which the step counts anyway (ADR 0153). An agent that a wall stops leaves no deposit, so it covers nothing
- [ ] The extended model normalises to a large food, so a dab gets weaker at a low decay: on the 1536 grid at decay 0.001 the scent on a UI dab is 46 against 115 at 0.1, at its edge 28 against 62, while 9 cells out it is 14 against 0.36 (ADR 0022). Keep this, or normalise to another size (owner decision)
- [ ] With K and food, most straight paths out of a food run along the grid axes (axis rank 0.86 at K 30 against 0.57 at K 0, 10 seeds), because Jones' sensors read the cell their point falls in (ADR 0022, decision 17). Keep, or give K a random sensor offset per step (an extended rule, not measured for food reach; owner decision)
- [ ] Old links with a scent decay other than 0.1 open in Extended, whose g(d) makes their scent weaker than when they were made (ADR 0022, decision 24). Keep, or add a way to open them as made (owner decision)
- [x] Agent pass (Jones rule), shrinkage, inoculate and cut tools
- [x] The agent tools keep one agent per cell: a placed or moved agent claims a free cell like a move, and a loser stays dead or where it was, on both backends (ADR 0008, ADR 0023, 2026-11-11). Before, a 1 s inoculation on the Maze put 811 to 852 agents in 234 to 244 cells, up to 18 in one cell, and 60 to 73 % were still stacked at step 2,000; one frame of cut doubled 9 cells. Now no cell holds two agents during or after a 1 s or 10 s hold (seeds 1 to 3)
- [x] Inoculate takes only dead agents: a second 1 s hold took 29 to 37 living agents (4.1 to 5.3 %) from the first colony, now none. With no dead agents of the strain left it places nothing, and a notice says so (ADR 0023, 2026-11-11)
- [x] Inoculate places the same amount per second at any frame rate: it acts on every step, with the chance of the step's share of the frame's time, and while paused it runs 60 steps per second. 60 and 120 frames per second give the same agents bit for bit at the same steps per second (ADR 0023, 2026-11-11)
- [x] A move across the wrap seam lands in the cell it claimed. On a grid 512 cells wide, x = −1.000001 counted in cell 510 and landed in cell 511. `wrapPos()` now takes the whole periods from integers on both backends. Its float division put x = 479.99997 on a side of 480 at −0.00003 (ADR 0008, ADR 0023, 2026-11-11)
- [x] WebGL2 wraps cells with integers. Its float division was not exact on an Apple M3 Pro for 291 of the sides 16 to 4096, such as 33, 47 and 246. Cell W was in the next row and row H outside the grid, for moves, sensors, diffusion, wall clearance and the view. On 512 × 246 cells no agent crossed the top seam under the rule. SwiftShader (CI) divides exactly and cannot show it (ADR 0023, 2026-11-11)
- [x] The alive count of the stats belongs to one run. After a restart the app waits for a new count, and WebGPU counts the agents after each reset. Before, the start layout Empty showed the notice that every agent lives (ADR 0023, 2026-11-11)
- [x] Inoculate gets agents in a full scene: a Capacity above Agents per cell keeps dead agents, and growth brings dead agents to life (ADR 0025, 2026-11-11). Without a higher Capacity the tool does nothing where every agent of the strain lives, as before, and its notice now names Capacity first (ADR 0023)
- [ ] Should a scene without growth, or the default settings, hold a Capacity above Agents per cell (the scenes with growth hold 0.25), so that Inoculate works there without a change? It gives the strains other ids and so another run, and costs 32 B per agent more, 54 B on WebGL2 (ADR 0025, ADR 0028; owner decision)
- [x] Growth and shrinkage (Jones 2011, Nat. Comput. 10: 1345, Sec. 5.1): a switch in a section Growth with Gf, Gw, Gmin, Gmax, Sf, Sw, Smin, Smax (defaults of 2011) and Capacity; in both models with one agent per cell, off in every scene, which keep their bytes on WebGPU, WebGL2 and WebGL2 without float blending. Exact on both backends: a parent claims an empty neighbour with the key of a move, and the dead agent of rank r of a strain takes the birth of rank r (pyramids of sums). Tested against a CPU copy of the passes (ADR 0025, 2026-11-11)
- [x] Foraging maze (coordinator decision 2026-11-11, ADR 0025): the Maze's walls and foods with Jones' foraging angles (SA 22.5°, RA 45°), growth with the values of 2011 and a start of about 50 agents on the bottom-right food (the new start layout "At the first food"). It reaches the far food within 15,000 steps in 10 of 10 seeds on 16:9, 16:10 and 1:1, on WebGPU and WebGL2, from its own start (median steps 2,751 to 3,901) and when the user inoculates the food at step 100 or 1,000 in the layout Empty (ADR 0025, D1b)
- [x] The Maze (SA 45°) with growth from 50 agents reached the far food on 16:9 and 16:10 only along its walls, and not on a square screen (0 of 10): the diffusion reflected the trail at walls and closed edges, where Jones absorbs it, and SA 45° is Jones' angle for minimising networks (ADR 0025, D1). With the fidelity pull request's walls and edges that take in the trail (owner decision 2026-11-11, "Ja, beide Modelle") the colony no longer coats the walls (6 to 18 % of its agents near one, before 71 to 80 %), and it passes on 16:9 in 4 to 9 of 10 seeds and on 1:1 in 0 to 3 of 10, in either order of a step. The Foraging maze, with Jones' foraging angle, still reaches the far food in 10 of 10 seeds in every flow, on every screen and both backends (ADR 0027, Measurements, 2026-11-12)
- [ ] A growth count includes the agent itself, as the shrinkage count does (ADR 0024, decision 6), so Growth minimum 0 and 1 act the same; and a child gets a random heading, which Jones does not state (ADR 0025; owner decision)
- [x] Flow in the tubes (owner decision 2026-11-12, ADR 0029): an option of the extended model, off by default, never in the Jones model. Tero's flux model on the grid cells (Tero, Kobayashi and Nakagaki 2007; Tero et al. 2010): every covered food gives or takes a flux, as many give as take, and a local solver follows the pressure with 16 passes per step. An agent on a cell that the flux passed by starves, a dead agent comes to life on a cell with much flux, and Jones' growth does not divide on a starved cell. Thirty steps are one minute of model time. With the switch off, every scene keeps its bytes (the default settings and the 16 scenes of `main`, 500 steps, WebGPU and WebGL2: the SHA-256 digests of agents, trail, scent and environment equal those of `main` in 34 of 34 runs). Tested against a CPU copy of the passes on both backends, and against an exact solution of Kirchhoff's law on dumps of the real engine (3 to 7 % off in a settled network, far off while the colony still grows: ADR 0029, decision 6)
- [x] The Maze has the flow (ADR 0029): the dead ends fall below 10 % of the route's trail by step 2,000 and below 1 % by step 5,000, and one tube remains, 1.10 times as long as the shortest route at step 15,000 (10 of 10 seeds on WebGPU, 3 of 3 on WebGL2). Without the flow the dead ends hold 60 to 90 % of the route's trail at every step
- [x] Tokyo rail network (Tero et al. 2010, Fig. 1; ADR 0024, ADR 0029): 36 food sources and the coast of the map, a colony that grows out from Tokyo, a square lattice of 512 × 512 cells so that north is up on every screen. The flow strength is 1.4, chosen by a measurement with 1, 1.4 and 2 over 10 seeds each. All 36 food sources are joined at step 2,000 in 10 of 10 seeds. In 7 of the 80 samples from step 4,000 on, one food source at the edge of the map is without a tube above the level of the measure, never in two samples in a row. At step 48,000, the 26 hours of the experiment, the network has TL 1.77 ± 0.15, MD 0.84 ± 0.03 and FT 0.90 ± 0.05 over the minimum spanning tree; the organism has 1.75 ± 0.30, 0.85 ± 0.04 and 0.80 to 0.86
- [ ] The flow costs about 1.5 ms per step on 512 × 320 cells and 2.3 ms on 512 × 512 (WebGPU, M3 Pro; 1.7 ms and 2.5 ms on WebGL2; ADR 0029), 9 to 10 ns per cell. A texture with the conductances of the four edges of each cell would let a pressure pass read 9 texels in place of 17; a first try showed no gain under load and is not measured on a quiet machine. Fewer passes cost accuracy (ADR 0029)
- [ ] Every strain has a flow of its own, so the flow costs its time and its 80 B per cell once per strain (ADR 0031): 2.0, 3.8, 5.5 and 7.3 ms per step in the Maze with one to four strains on WebGPU, and 57 ms per step in the start scene with three strains on 1,536 × 960 cells, where a step without the flow takes 4.2 ms (M3 Pro, 2026-11-13). A strain that covers fewer than two foods has no flux, and its 16 pressure passes compute zeros. To skip them, the step must know on the GPU which strains have a site that gives or takes (an indirect dispatch on WebGPU; WebGL2 has none). Not built
- [x] The picture of the tubes cost 14.5 to 15 ms of a frame on WebGPU and 20 to 21 ms on WebGL2 in the start scene with the flow (three strains on 1,536 × 960 cells, 2560 × 1600 pixels; check of 2026-11-14, ADR 0028), against 0.6 to 0.9 ms on Tokyo. Now it works in tiles of 8 × 8 cells (ADR 0034, amendment of 2026-11-15): a tile whose window holds no disc keeps the trail alone, and one whose window holds no cell of a wall skips the wall test, which was 9 ms of it. In one page with the code before, the passes take 0.45 to 0.54 of their time on WebGPU and 0.47 on WebGL2 in the start scene; in a frame the picture cost 5.3 in place of 9.5 ms on WebGPU and 8.2 in place of 18.0 ms on WebGL2. The picture is the same to the bit. Not built: a tighter window (95 % of the tiles of the start scene need the whole window) and a picture only every few frames
- [x] The e2e test "the switch below the flow strength draws the tubes by their flow, and changes the view only" (`tests/e2e/flow.spec.ts`) failed at times in CI: it waited 120 s of wall time for more than 100 cells that the picture draws above their trail, and a slow runner stepped too little in that time. It failed on `main` at `7047a95` (43 and 74 cells) and at `21e5768` of PR #78 (2 cells; that PR changes no code of the app), and the first e2e shard of `485701b` was cancelled at the limit of 30 min; the other 27 of the last 30 runs passed (2026-11-15). Now it waits for step 30 of the Maze and then counts once (2026-11-15): the count passes 100 at step 16 to 19 on WebGPU and WebGL2, on the GPU of an M3 Pro and on SwiftShader in the image of CI (6 runs), and is 1,500 to 2,900 at step 27 to 32. The limit of 300 s of the wait is only a guard against a simulation that stands still. Three more tests waited seconds for a growth and now wait for steps: the Tokyo rail network (both widths) and Rival networks (`flow.spec.ts`: the scene rests from its first frame, so the first count is of step 2 to 7, and the second count comes 30 steps later; of 60 runs the least growth was 50 agents, and the test asks for 20), and "growth without a dead agent" (`growth.spec.ts`: 20 steps; the agents alive double at step 6 to 13)
- [x] The flow did nothing in a scene whose trail stays below the level of a tube (the owner's case of 2026-11-13, ADR 0031): the start scene Three strains with one agent per cell, growth, the flow and two foods held no cell with a tube. The level was 0.2 deposits of the strain, chosen for Jones' decay of 0.1, and that scene has a decay of 0.6. Now the levels follow the trail that a cell holds at the decay of the strain, (1 − decay) / decay deposits when a step senses first, relative to its value at a decay of 0.1 (ADR 0032, 2026-11-13). In that scene every strain then holds tubes and covers both foods, and a band of three stripes remains between the foods. The Maze and the Tokyo scene keep their bytes
- [x] Scenes for the flow (the owner, 2026-11-13; ADR 0032): Food ring, one colony that joins nine foods; Rival networks, two strains that each build a network of their own on the same ten foods; Tokyo, two networks, the same on the map of the Tokyo scene. In every run each strain keeps its network to the end (12,000 and 14,000 steps, seed 1, WebGPU and WebGL2)
- [x] A snail maze (the owner, 2026-11-15; ADR 0051, 2026-11-16): the scene Snail maze, a spiral with one route. Five ring walls on a lattice of 384 × 384 cells, each but the outermost with one gap, on the right and on the left in turns; a bar closes each ring corridor a quarter turn past its inner gap, so every corridor has two blind branches and the maze has no loop. Food at the outer entrance and in the middle; growth and the flow with the strength 8. Over 10 seeds (WebGPU, 30,000 steps): the colony joins both foods at step 7,500 to 9,500; the last tube follows the one route (1.00 to 1.01 times the shortest way, 84 to 88 % of its cells on the route); the dead ends do not empty by the Maze's measure: 3 of 60 blind branches are below 10 % of the route's trail, the others hold 11 to 36 %, because the colony keeps growing short branches into them. Their flow memory is at most 1.8 % of the route's
- [x] A corn maze (the owner, 2026-11-15; ADR 0051, 2026-11-16): the scene Corn maze, 12 × 8 rooms on a lattice of 480 × 320 cells, with six routes of 26 to 40 rooms from the entrance to the exit (the longest 1.47 times the shortest in cells) and seven dead ends. `research/flow/engine/corn-maze.ts` makes the layout from seed 8 (a maze without loops, then 7 walls taken away); the scene holds the walls as a fixed list, and a unit test compares the two. Over 10 seeds (WebGPU, 30,000 steps): the shortest route alone carries the flow in every run, from 500 to 2,500 steps after the colony joins the foods; its tube is 1.00 to 1.02 times the shortest way. By the trail, the shortest route alone holds a tube in 137 of the last 200 dumps; in the others a short branch also closes the route of 28 or 30 rooms (6 to 7 % longer)
- [ ] The dead ends of the two mazes with growth do not empty (ADR 0051): the colony keeps growing short branches into corridors that the flow has left. The likely cause and the repair are stage 1 of "Slime, dead ends and the growth front" below
- [ ] The two mazes were measured with one layout each and one corridor width, 34 open cells (ADR 0051). Not measured: the narrowest corridor that holds a tube, other seeds of the generator, and a maze whose routes differ by less than 6 %
- [x] The start layout on food starts a colony of each strain on a food of its own, strain A on the first food, strain B on the second (ADR 0032, 2026-11-13). Before, a second strain of a foraging scene had no agent. The panel names the layout "On food, one colony each"
- [x] With the flow, a food site is one cell, the centre of a food dot (ADR 0029, decision 5). Since every strain has its own flow (ADR 0031), a strain covers a food only when its own tube holds that cell. Where rivals share a food dot, only the strains at its centre have it as a site. Decided and built on 2026-11-14 (ADR 0029, decision 17 and its amendment 2026-11-14 (2)): a site is one painted stroke with every cell that it paints, a strain covers it from any of them, and its flux enters at the covered cell nearest the start of the stroke; every strain keeps the whole I0. On the Tokyo map with two networks each strain holds 40 to 42 of the 42 food sites from step 2,002 on, where it held 38 to 42
- [x] Fault: a dragged line of food gives a flow site for every segment of the drag, one each half brush radius (`BrushDrag`, `src/ui/drag.ts`; `Engine.syncSites()`), and each site gives or takes the full I0, so a long line pulls more flux than a dab. Above 64 sites `flowSites()` takes an even spread, which can drop the food of a scene (ADR 0029, amendment of 2026-11-14; not measured in a run). Fixed on 2026-11-14 (ADR 0029, amendment 2026-11-14 (2)): the engine finds the segments of a drag in the edit list by their geometry, so a drag is one site, also in a link made before; a GPU test on both backends shows a line of eleven segments give one site with the flux I0 (`flow.gpu.test.ts`)
- [x] The radius of the momentum of the pressure solver (0.99999, ADR 0029 decision 3) was tuned in the prototype with fixed pressures at the two foods. With the fixed flux of the app, a radius of 0.999999 brings the error on the fixed Maze network below 5 % after 5,568 iterations; the radius of the app is at 44 % after 4,160 iterations and at 6.7 % after 16,000 (`research/flow/solvers.ts`, 2026-11-13). A larger radius also lets a pressure swing three times as long. To decide: measure the Maze and the Tokyo scene with it, with the tests of the bounded pressure (owner decision). Plan: 0.999999 after the measurements of ADR 0029, decision 18 (2026-11-14). Measured on 2026-11-15 (ADR 0029, amendment 2026-11-15): the app keeps 0.99999. A larger radius settles a fixed network sooner (on the Tokyo network the error after a new draw is below 5 % after 100 to 150 steps with 0.999999, 250 to 450 with 0.99999), but lets the errors of a growing colony swing longer: in the growth of the Tokyo scene 0.999999 gives 40 to 51 % of the tube cells a flow memory above 0.5 at step 500 (0.99999: at most 0.1 %), a pressure of up to 1.1 · 10⁵, and fails a GPU test and a unit test of decision 6. The radii 0.999993 to 0.999998 trade in the same way; already 0.999993 gives hundreds of tube cells a memory above 0.5 in 4 of 5 seeds. The Maze with 0.999999 empties its dead ends no sooner. The Tokyo scene keeps its flux of 1.4: measured again with 1, 1.4 and 2 and the sites of decision 17, 1 is a little nearer to the organism's TL (1.69 against 1.89 at step 48,000), but not by more than two sets of ten seeds differ, and it leaves a food source without a tube in 9 of 80 samples (1.4: 2)
- [ ] The local solver is about half off in a field for the first 50 steps after the field draws new roles, and 10 to 31 % off 100 to 175 steps after it (ADR 0029, amendment 2026-11-15, the table of decision 6 with the sites of decision 17). A larger radius halves the time after a draw on a fixed network, but the growth of a colony brings errors that then swing longer. An option, not built and not measured: a cell that joins the network, or whose tube body crosses its limit, takes the momentum only some steps later; then a larger radius may keep the pressure bounded (owner decision)
- [x] Fault, seen by the owner on 2026-11-13: the flow brought dead agents of every strain to life (ADR 0029, decision 8). In the Foraging maze with Flow in the tubes on and a second strain switched on, the other strains appeared on the tubes of the first strain as soon as it reached the second food, without the inoculate tool. Fixed with a flow for every strain (ADR 0031, 2026-11-13): a strain is a slime mold of its own, its flux runs only through its own tubes between the foods that it covers, and it gives life only to its own agents. A scene with one strain keeps its bytes
- [x] The picture did not show how strong a tube is (the owner, 2026-11-13): on the Tokyo scene tubes vanish, but no tube looked thicker than another. The picture showed the trail, and a tube of Jones' agents has about the same width everywhere. Now the view draws every tube as wide and as bright as its flow memory says, while the flow is on (ADR 0034, 2026-11-13): every cell of a tube is a disc whose radius grows with the fourth root of the conductivity, up to 3.5 cells, so a tube is up to 3 cells wider on each side, and no tube is drawn across a wall. The switch "Draw the tubes by their flow" below the flow strength turns it off. No result of a simulation changes
- [x] The picture of the tubes draws a new tube thick: on fresh ground a tube has a flow memory of 0.2, so its radius is 0.67 to 0.88 of the largest until the flow memory follows its flux, by a factor e in 333 steps. A strain without a flux keeps that width on all its tubes, and a part of a network on fresh ground is thicker than most tubes with a flux. Decided on 2026-11-13 under the owner's delegation (ADR 0034, decision 7): the picture keeps the value that the model holds. A rule with fresh ground as the zero point was drawn and rejected: 53 % of the cells with a tube are below fresh ground in the Maze, 92 to 97 % on the Tokyo scene and 98.7 % or more on the Food ring, so most tubes would differ in brightness only
- [x] The gel style showed the picture of the tubes less clearly than the glow and the paper style: it hid the ground from a low trail on and had one colour, so a thin tube and a thick one differed mostly in width (ADR 0034). The owner asked for a gel relief that looks more like the organism (2026-11-13). Now a thick tube is higher than a thin one, has the full colour of its strain and hides the ground; thin gel is pale and clear, and the surface is smooth and wet (ADR 0009, amendment 2026-11-14)
- [x] Gel relief, the colour by thickness: mild (candidate B of the pictures of 2026-11-14) or strong (candidate C). The owner made it a setting of the look (2026-11-14): "Gel color" in the section Look, shown with the gel style, mild at the start (ADR 0009, amendments of 2026-11-14)
- [x] No view showed the flux itself (ADR 0034): the picture of the tubes draws the flow memory, the model's mean of the flux over time. The owner asked for a flow that is more visible (2026-11-13), and chose a moving view (2026-11-14). Now grains move in each tube along the flux of its strongest lane, as fast as the flux over the root of the conductivity says (ADR 0034, amendment 2026-11-14). They are a part of the picture of the tubes and have no switch of their own
- [x] A test brings dead agents to life by the flow in a step in which a tool is held (ADR 0029, decision 8; a reader of 2026-11-13 found that none did): `flow.gpu.test.ts`, on both backends (ADR 0031, 2026-11-13)
- [x] The growth rule put a child into any free cell of the 3 × 3 neighbourhood and did not check a wall corner (`divideInto()` in `growth.wgsl`; a reader of 2026-11-13), so a line of single wall cells that touch only at their corners stopped the agents but not their children. The GPU test "places no child across the corner of a wall" (`sim.gpu.test.ts`) reproduced it: on `main` 459 to 496 agents lay on the far side of such a line after 30 steps of growth, on both backends. Fixed on 2026-11-13 (ADR 0025, decision 35): a diagonal neighbour is free only if the two cells beside the corner between it and the parent's cell are not both walls. No scene holds such a pair of walls, so every scene keeps its bytes (36 of 36 digests after 500 steps, and the Foraging maze and the Tokyo rail network after 15,000 steps)
- [x] The textures of the flow are made at the first step that needs them, outside the error scopes of `createSim()` (`webgpu.ts`); the buffers of growth, the picture of the tubes, the view of a step that moves first and the maps of the picture have the same pattern (review of 2026-11-13; cleanup of 2026-11-14). An error there went to the console on WebGPU and stopped the app on WebGL2. Now an out-of-memory error after the start steps the grid down, as one in `createSim()` does (ADR 0028, decision 15, 2026-11-14)
- [x] The Tokyo scene had no light on the mountains and lakes (the illuminated runs of Tero et al. 2010, Fig. 2B). Since ADR 0042 (2026-11-15) the second scene Tokyo with light has it: light of one strength on 53 cells of SRTM elevations of 200 m or more and on Lake Kasumigaura; the scene Tokyo rail network is unchanged. Measured: the network holds about 5 % of its cells on lit ground (a quarter of the land) against about 10 % where the light would be in the scene without it; TL, MD and FT do not differ by more than two sets of seeds do
- [ ] The Tokyo scenes have no large food source outside the map (LFS in Fig. 2A of Tero et al. 2010); the specification of 2026-11-11 has its place, and is not in the repository
- [x] In Tokyo with light the colony first grew over the lit ground as over dark ground (16 % of the network at step 2,000; ADR 0042). Light stops growth (ADR 0050, the owner's choice of 2026-11-16): a birth onto a lit cell fails with the chance of the new setting times the brightness. On the first map the scene gave 3.3 % at step 2,000 and 1.3 % from step 16,000 on (10 seeds)
- [x] Light stops growth has the default 1 (the owner, 2026-11-16; ADR 0050). A link without the setting runs with 0, as it was made
- [x] In Tokyo with light the food Ito stayed unjoined with Light stops growth: the lit mountains and the coast enclosed it. The two cells of the coast from Odawara to Ito are dark now (the owner, 2026-11-16: all foods join, as in the study; ADR 0050), and a unit test checks that light encloses no food
- [ ] Tokyo with light on its map of 51 lit cells is measured with one seed only (ADR 0050; the owner stopped the campaign on 2026-11-16). Open: 10 seeds, WebGL2, and the digests of every scene with the default 1 (`research/flow/README.md`, part 15)
- [ ] North stays up on the Tokyo scene on its lattice. A grid shaped like a tall screen, chosen in the panel, turns the map by 90°, as every scene (ADR 0019, ADR 0024 decision 4): keep, or give a scene a frame that never turns (owner decision)
- [x] Starved ground stays closed to the colony for about 18 h of model time (ADR 0029, decision 7): a colony does not grow back into a region that it lost. Keep, or let the mark fade faster (owner decision). Plan: measure 18, 6, 3 and 1 h and take the shortest without faint strands (ADR 0029, decision 19 of 2026-11-14). Measured on 2026-11-15 and kept (ADR 0029, amendment 2026-11-15 (2)): with 12, 6, 3 or 1 h the mesh of the growth rule comes back between the tubes of the Tokyo scene, and its network is longer (TL 1.95 to 2.55 against 1.84 over the samples from step 16,000 on); with 1 h the dead ends of the Maze fill again while it thins. With 18 h the colony grows back into a region that it lost: the network taken off four cities joins them again within 7 to 13 min of model time, and foods that were away for 100 min are joined again within 10 to 33 min after they come back. What stays closed is the ground between the tubes. Changed on 2026-11-17 (ADR 0054): a starved tube that vanishes leaves its ground at the floor of the flow memory, and the time is 6 days, so that a colony with growth does not grow back into a dead end that it left; the Tokyo scenes run a flow strength of 2.8 with it
- [x] The Cut tool moves the agents of its wound to random open points of the whole grid (ADR 0023), and so does the rule for an agent under a painted wall (ADR 0038). On the Tokyo map these points lie also in the sea beyond the coast, and with growth they become colonies there: 100 steps of the Cut tool over four cities at step 24,000 made 3,997 agents into 19,946 and left trail in 50,001 cells of the sea, 6,475 of them still at step 48,000 (ADR 0029, amendment 2026-11-15 (2)). Where a cut agent goes: anywhere open, only on the ground that it can reach, or nowhere (it dies) (owner decision). Decided on 2026-11-15 under the owner's delegation and built (ADR 0039): while growth runs (growth on and Gf > 0), the cut and a painted wall kill these agents, and the colony grows back from the margin; without growth they are placed as before. The same Tokyo run on the branch: 3,594 agents after the cut, no cell of the sea with trail up to step 48,000, all 33 stations joined again by step 24,600. Every scene keeps its bytes (42 of 42 digests after 500 steps, flow off and as each scene has it)
- [x] Without growth the Cut tool and a painted wall sent their agents to random points of the whole grid. In Closed rim they made new colonies there, and the scene was lost (owner, 2026-12-25). In the extended model they go back into their own colony now, near the wound (ADR 0131, `research/cut/README.md`); the scenes of the Jones model keep the rule of the paper
- [x] An agent under a wall that was painted onto it was not moved off the wall (`docs/model.md`, section 7.5, found while the specification was written, 2026-11-13). It could step out of the wall, and deep in a thick wall it stayed there alive for good, with every move blocked. Decided on 2026-11-15 under the owner's delegation and built (ADR 0038): such an agent is placed as the Cut tool places its agents, at the first of 8 random points whose cell is open, with its heading, so the population stays. Only a wall painted during a run puts an agent there, so every scene keeps its bytes (42 of 42 digests after 500 steps, flow off and as each scene has it)
- [x] The cost of a step with decision 8 of ADR 0038 was not measured: other GPU campaigns ran the whole time on 2026-11-15, and the runs in one page scattered by up to 16 %. Measured on a free GPU on 2026-11-15 (ADR 0038, check of 2026-11-15): the Maze and the Foraging maze with the flow off take what they took before the rule, within 1 % on WebGPU and 4 % on WebGL2, also with the flag set (12 rounds in turns); the first build of the rule costs nothing either (8 rounds), so the 0.02 ms of decision 8 did not come again. Decision 8 stays. The rule of ADR 0039, which reads the tool and the wall byte while growth runs, costs nothing either: the Maze, the Foraging maze and the Tokyo scene within 4 % on both backends, with the flag clear and set (8 rounds, ADR 0039, check of 2026-11-15)
- [x] Respawn (flow on) can bring a dead agent to life in the wound of a held cut: it draws its point anywhere on the grid, and the cut clears neither the flow memory nor the tube body there (found on 2026-11-15, ADR 0039). While growth runs, the agent dies in the next step without a move or a deposit; without growth the cut moves it to a random point of the grid in the next step. Not measured how often. Decided on 2026-11-15 (ADR 0041, the coordinator under the owner's delegation of 2026-11-12): while the cut is held, a point in its wound is no respawn point, with and without growth, as the placement of ADR 0038 skips the wound. Both backends; no scene changes a byte
- [ ] The cost of a step with ADR 0041 is not measured: another GPU campaign ran on the machine on 2026-11-15. The rule adds one compare of a uniform for each dead agent in a build with the flow, and a distance only while the cut is held. Measure it on a free GPU with `research/flow/engine/turns.sh`, as the check of ADR 0039 did
- [ ] The stream of random numbers of a start round can equal another stream at a later step (`docs/model.md`, section 7.7, found while the specification was written, 2026-11-13). For seeds 0 to 999, start rounds 0 to 64 and steps below 10^6, this happens at one step in each of 134 (seed, round, stream) cases. Then the two draws give every agent the same number. Not measured whether a run shows an effect
- [x] Diffuse pass (tiled 3 × 3 mean, passes, decay, walls, food and light scent)
- [x] Collision mode (claims, ADR 0008)
- [x] Brush pass (food, light, wall, erase)
- [x] GPU tests: compile, diffusion vs CPU, mass balance, every rule branch, walls, determinism, seeds, collisions, Fig. 10 scale law (Metal and SwiftShader)

## M3 Rendering

- [x] Glow, gel, paper and agents styles; dither; sRGB
- [x] Auto levels from a GPU histogram (black 65th, white 99th percentile)
- [x] Bloom (thresholded dual filter in trail space)
- [x] Overlays for food, light, walls; pan and zoom
- [x] Food and walls with smooth outlines at any zoom: food below the trail and seen through the gel, walls as lit ridges with a drop shadow and the trail up to them, agents on food and blocked agents shown in collision mode, nothing left after erasing at any zoom, every cell centre drawn as `env` holds it, outlines that follow `env` after a change of boundary (ADR 0009, 2026-11-10)
- [x] Outlines in every replay of the edit list: one call of `Sim.paint` writes `env` and the outlines with the bytes of one call per stroke, on both backends; 100,000 strokes in 0.44 to 0.85 s on WebGPU and 0.15 to 0.52 s on WebGL2 (M3 Pro), an eraser holds its whole outline box (ADR 0009 item 11, ADR 0019, 2026-11-10)
- [x] Outlines beside the edge of a box and the rim of the dish: a stroke's distance counts only as far as the cells it paints allow, so a drag that runs on outside a box draws no line along the edge, an eraser there carves no food it does not erase, and a stroke that paints no cell changes no outline byte, on both backends; both backends outline the same cells, also for a stroke longer than a closed arena (ADR 0009 items 1 and 2, 2026-11-10)
- [x] How much food shows through the gel style's trail: `GEL_CLEAR` stays 0.6 in render.wgsl and render.frag (owner decision 2026-11-10: keep 0.6; ADR 0009 item 4)
- [x] On WebGL2 a drag of a wide eraser or wall whose outline box reaches far past the brush costs more than PR 3 alone: radius 1,000 cells on 3072 × 1920, 3.80 against 2.91 ms per stroke for erasers and 3.90 against 2.99 ms for walls (M3 Pro; in every other case at most 0.22 ms above PR 3 alone, mostly below it, ADR 0009). Against PR 2 alone (01059ae, no outlines), paired after the rebase on a busy host: 5.87 to 6.01 against 0.36 to 0.37 ms for erasers, 5.49 to 6.02 against 0.36 to 0.41 ms for walls. A subtraction holds every byte of its outline box, and WebGL2 searches 5 rings of `env` at each cell there that holds no layer. The bytes it can change lie within 7.07 cells of the brush; holding only those needs the same rule for the hold over the union of a run of outlines, which one draw cannot test per cell. The owner keeps the exact hold (decision 2026-11-10)
- [x] WebGPU outlines with six pipelines (paint.wgsl override constants `TILED`, `CORE`, `OWN_SEARCH`; ADR 0009 item 11): replays of walls and erasers as fast as before the review fixes of the join, but a new device on SwiftShader (the CI image) takes 16.2 to 16.8 s to build instead of 9.4 to 10.4 s (Metal: no change). One pipeline builds as fast as before, and makes those replays 10 to 14 % slower. The owner keeps six (decision 2026-11-10; ADR 0010)
- [x] Electrodes with round outlines and a surface (the owner's wish of 2026-11-17, ADR 0058): the outline of a pole comes from the distances of its strokes, in a buffer of its own of 4 B per cell that the outline pass of food and walls writes, on both backends; a pole is a lit stud with a dark line along its outline and a shadow, it covers all of what lies below it (0.9 before), and where two poles meet no ground shows between them. A dab of 2.5 cells and more lies within 0.06 cells of the circle of its brush (up to 0.5 cells off before). No run changes: the digests of every scene equal those of `main`. The fit of the grid counts the 4 B in every scene: of 2,916 cases of scene, backend, memory and canvas one gets a smaller grid. Both backends are held to two CPU copies (`outline-reference.ts`, `electrode-reference.ts`), and a frame without a pole draws the pixels of before
- [x] Electrodes, owner decision (ADR 0058; the owner accepted the look on 2026-11-17 on the pictures of the second build): the look of a pole: the stud with its dome of 1.5 cells, the blue and the red, the dark line, the shadow, and that a pole covers all of what lies below it.
- [x] Electrodes, measured on 2026-11-17 (ADR 0058, "The times": a draw with poles costs no more than before, a stroke of a pole 0.002 to 0.008 ms more, the first pole of a simulation 0.65 ms more on WebGPU and 5.3 ms on WebGL2): the time of a draw with poles and without them, and the time of a stroke of a pole, of an erase and a wall beside poles (they run the outline pass twice), and of the first pole of a simulation (it builds the pass). `research/electrode/README.md` has the commands; nothing else may use the GPU then
- [ ] Thin strokes and small dabs of poles, walls and food (ADR 0058, open points; ADR 0009): a stroke of the thinnest brush (0.75 cells) has knots, a dab of it on a corner of four cells is a small cross, and a dab of 1.5 cells is drawn up to 0.16 cells smaller than its brush. Cause: the spline of the view smooths, and the cover then adds a bump for a cell that is barely inside. Two ways on: add the bump only where the spline shows nothing of the body in the cell, or a spline that goes through its samples. Both change the rule that the picture agrees with `env` at every cell centre
- [ ] Seams of the picture (ADR 0058, open points): where a wall cuts a pole or lies over food, a quarter of the ground shows on the pixel between the two, because each is drawn over what lies below it; a wall thinner than 2 cells over food is drawn up to 0.14 cells narrower than the gap that it cuts into the food, which ADR 0058 closed for the poles alone; the tip of a pole that another pole cut is a small blob; and the shadow of a thin wall is blotchy in the paper style (seen on `main` at `a6ffe64`)
- [x] Scent view (owner decisions 2026-11-11, ADR 0024 decision 10 and ADR 0009, revision 2026-11-11): the toolbar switch Scent and the key S draw the food scent and the light repellent as a glow that fades out toward 0.01, in every style and zoom, on both backends, on a fixed log scale with a legend, and one line where the food scent weighs as much as the trail of a strand; it changes no byte of the simulation, and without it the pass draws the pixels of main at the same cost
- [ ] Scent view, owner decisions (ADR 0009, revision 2026-11-11): the glow curve (straight in log10, 0 at 0.01 to 0.45 at 10,000) and the colours; the strand (the 99th percentile of the summed trail); the switch stays on when a scene loads (the style does not); it goes into the link; the PNG export has no legend
- [x] Scent view, the line on the map (decided 2026-11-12 by the coordinator under the owner's delegation, ADR 0009, amendment 2026-11-12): where the food's difference across an agent's left and right sensors steers it as hard as a strand holds it; the ratio at the line is 1.00, 1.01 and 1.01 in Jones and in the extended model at decay 0.03 and 0.003, where the line at the food scent of a strand gave 7.4 and 0.95
- [x] The edge of a living tube in the gel style had teeth at a zoom of 5 and more, one for each cell (ADR 0057, open points). Fixed on 2026-11-17 (ADR 0060, decision 9): while a cell is a pixel wide or more, the gel reads its height as a quadratic B-spline of the cells, from four bilinear lookups in place of one. The picture of every scene in the gel style changes at the edge of the gel; the owner got pictures of before and after
- [x] The moving grains of the plasm went off with the switch "Draw the tubes by their flow" (the owner, 2026-11-22). Fixed on 2026-11-22 (ADR 0095): the grains show while the flow runs and the style draws the trail, with the switch on or off, and the switch changes only the tubes
- [ ] Model topic: the steering reach of food is about 12 to 14 cells from a food in every model (Transport network on 200 × 200, three dabs, 3,000 steps: Jones 12.6, extended at decay 0.03 13.8, at 0.003 11.9 cells; ADR 0009, amendment 2026-11-12). The far wider scent of the extended model at a low decay does not steer agents from farther away. Look at what that means for the extended model's goal of farther-reaching food (ADR 0022)

## M4 Interface

- [x] Panel, strain cards with live sensor diagram, attraction matrix, toolbar, stats
- [x] Presets (incl. exact Fogleman ports) and 6 experiments from the paper, verified in the gallery
- [x] Learn dialog (biology, six steps, controls, experiments, credits)
- [x] URL state (deflated, validated, bomb-safe) and PNG export
- [x] Shared links carry the scene with its food, light and walls: the engine's edit list exactly, on whole steps of 1/16 cell, the scene's shapes by the scene and one bit each; about 2,000 to 2,800 drag segments or 1,150 to 1,300 dabs fit in 8,192 characters (owner decision D8, ADR 0021, 2026-11-10)
- [x] A drawing too large for a link: the link holds the settings and the scene as it loads, without any part of the drawing, and the app shows the notice "The drawing is too large for a link." once each time a drawing grows too large. Measured capacity (1,280 × 720, brush 18 px): 2,698 to 2,779 drag segments or about 1,305 dabs on the Maze, 1,935 to 1,969 segments or about 1,154 dabs on Three strains; with a 60 px brush 1,420 segments. The owner keeps this (decision 2026-11-10; ADR 0021)
- [x] Caps of a link's drawing: 4,096 strokes and 64 passes over 4,096 × 4,096 cells of paint work. On an M3 Pro such a link painted in at most 83 ms on the GPU and took up to 77 ms of main-thread time in `Engine.load` (the sweep's `Placement`); a link that fills its 8,192 characters took 5 to 8 ms. Every new simulation paints the list again, and a new grid builds the `Placement` again. The owner keeps the caps (decision 2026-11-10; ADR 0021)
- [x] Keyboard shortcuts, touch pinch/pan, axe scan clean, startup auto-tune of grid size
- [x] Mobile layout check (375 × 812: settings closed, one toolbar row, no sideways scroll, error box fits)
- [x] Scene card (source, summary, what to watch, strains from the live settings, why), scene name over the canvas, presets in groups, Learn → Scenes; preset unit tests check the texts against the settings (2026-11-09)
- [x] One agent per cell: help, notice when switched off in a scene made for it, restart on every switch, kept off without `EXT_float_blend` (2026-11-09)
- [x] Dish scenes alike on every screen shape: food, light and walls in a frame of the short side, turned on a tall screen, and a dish's agents counted over the square of its short side. Shortest path ends as one band and Steiner tree as two junctions joined by a short bridge on wide and tall screens alike, and all eight foods of Shrinking plasmodium lie in the dish (WebGPU, 16:9 and 9:19.5, 5 to 10 seeds, 2026-11-10); the texts say what the GPU shows
- [x] Maze on every screen shape: a box or a periodic grid keeps its food, light and walls where they lie relative to its edges, so the Maze has both foods from 1:1 to 9:19.5 (ADR 0019, 2026-11-10)
- [x] Scene card: food, light and walls that differ from the scene (a Clear, painting) count as a change, so Reload scene is offered (owner decision, ADR 0019, 2026-11-10)
- [x] Maze keeps a path from food to food on every screen shape since walls block sensors: 12 of 12 runs at steps 2,000 to 15,000 on 16:9, 16:10, 9:19.5 and 1:1 (WebGPU, seeds 31 to 42); before, 0 of 12 at step 15,000 on 16:9 and 1 of 12 on 9:19.5. The texts say what the GPU shows (ADR 0020, 2026-11-10)
- [x] The scenes of Jones run on the lattice of their figure: 200 × 200 cells for Fig. 4, 5, 16, 18 and 19, 300 × 300 for Fig. 21 and 22, on every screen, with free space beside it and dimmed copies around a periodic lattice; another grid shows a hint with a way back; links hold the lattice, and an old link opens on its grid shaped like the screen; the app's scenes keep their bytes (owner rule 2026-11-11, ADR 0024 decision 3, ADR 0026)
- [x] Steiner tree with the foods of Fig. 19 (a square of 60 cells, foods of 2.7 cells): a tree from step 6,000 in 20 of 20 runs on both backends, two junctions with a short bridge as in Fig. 19, row 2; old links keep the foods they were made with (a revision of a scene's shapes in link version 2; ADR 0027, 2026-11-11). Before: an X in about half of the runs, a ring in the others
- [x] Review of the lattices (2026-11-11, ADR 0026): Cut and the clearing of chemicals act on the nearest copy of the brush on a periodic grid, so a tool on a copy or across an edge acts where the copy shows it (also on `main` when zoomed out), on both backends; a paused tool beside a closed arena runs no step; out of memory steps a lattice down by cells, so a 200 × 200 lattice no longer stops the app; the startup check lowers a link's lattice but never the scene's own; a lattice the device cannot hold is no change of the scene and offers no way back that fails; the hint names the grid, Jones' grid and the panel's settings, and keeps the focus; an old link's card says "This link changes the scene."
- [x] On a 2560 × 1600 screen a lattice of 200 × 200 cells has 8 device pixels per cell and looks soft and blocky (ADR 0026, review of 2026-11-11). A known look, no change (decided then)
- [x] Shrinking plasmodium in Jones' dish (0.945 of the short side) with the 19 foods of Fig. 21 and Jones' order of a step: 0 of 31 runs tear by step 2,800 on both backends, the same network in each run (IoU 0.84 to 0.85 at step 10,000); the density stays 0.5 (ADR 0027, 2026-11-11). Before: a hole around the middle food in 18 of 31 runs
- [x] Turing spots in Jones' order of a step: about 20 spots on 200 × 200 cells (exactly 20 in 28 of 30 runs at step 30,000 on WebGPU), spacing variation 3.6 % (5.7 % in Fig. 16), ψ6 0.88 (ADR 0027, 2026-11-11). Before: 28 to 29 % and rings with two spots
- [ ] Wound healing keeps a less regular spot pattern than Fig. 22: spacing variation 9.3 % at step 2,650 (20 seeds, WebGPU; 8.8 % on WebGL2) against about 3 to 5 % in the figure, a JPEG of the paper (ADR 0027). Open: cause not found
- [x] Each scene runs the order of a step of its paper (owner decision 2026-11-12, "Ja, je Paper"): the eight scenes of Jones 2010 move first (p. 133); the Foraging maze, the scenes of Fogleman 2020, the app's own scenes and the default settings sense first, as Jones 2011 (p. 1350), his later papers and Fogleman do. The setting Step order shows it in both models; a link without it gets its scene's order. Dunes and Dot grid have their dots again: the scenes on a periodic grid without walls give the bytes of main on both backends (ADR 0027, decisions 24 to 30)
- [x] The extended model's emission factor is now d / 0.1, so the plateau of a large food stays the same at every scent decay in Jones' order (ADR 0022 decision 13); the scent outside a food is then (1 − d) / 0.9 of before at decay d. Kept: the coordinator's decision of 2026-11-12. If a scene runs the order that senses first, its factor is the one of before, which keeps that order's plateau (ADR 0027, decision 5)
- [x] On a desktop window a lattice lay partly below the settings panel (ADR 0026). It stands beside the open panel now (ADR 0148, 2027-01-01)
- [ ] The copies around a periodic lattice show at 0.15 of their light (ADR 0026). Keep, show them brighter or darker, or show none and let tools act only on the lattice (owner decision)
- [ ] On a square window of 800 × 800 the toolbar wraps onto two rows, and its Brush slider lies on the bottom-right food of the Maze: a press there moves the slider and places no agent. The scene label covers the top-left food, and the stats line overlaps Pause, Step and Reset. At 1000 × 1000 both foods are free (app review of the growth branch, 2026-11-11; the layout is older than growth)
- [x] The reach of the food scent as a setting of the panel (the owner, 2026-11-14): Scent reach, in the extended model, sets Scent decay in cells: the distance over which the scent beside a long food falls to a tenth, ln(10) / κ, measured on both backends. It is no setting of its own, so scenes and links keep their bytes. Its help says that food still steers agents only up to about 12 to 14 cells, and names Trail saturation (ADR 0036 and its amendment; `research/scent/`)
- [x] Straight lines with Shift (the owner, 2026-11-14): with a brush tool (food, light, wall, erase) and Shift held, a click sets a start point, a preview shows the straight line from it to the pointer, and the next click paints that line as one stroke. The end of a line is the start of the next while Shift is held; Escape, letting go of Shift, a click without Shift or another tool ends it. The agent tools keep their way. The help of each brush tool, the README and the Learn dialog explain it (ADR 0035 and its amendment)
- [x] The owner's report of 2026-11-19: tubes tear as soon as they cover a certain share of the work surface, a scene forms no tubes after a switch to one agent per cell, and the tubes of Three strains show a bump for each agent. Three causes. The black level of the picture rose into the plasm above a cover of 35 %: it now stays below the plasm (ADR 0062). A switch to the rule gave a scene with several agents per cell one agent in every cell: it now gives Jones' 0.15 (ADR 0063). The start scenes had a trail made for several agents per cell and no food for the flow: the scenes of Start here and of Experiments now run the rules of the organism, with two new start scenes (ADR 0064).
- [x] The groups of the scenes (ADR 0064): Start here, Experiments, Jones 2010, Paper experiments (the experiments of the papers on Jones' model and the Maze, as their papers set them) and Agents share cells (the two old start scenes and Fogleman's three).
- [x] The texts about the grid of a scene named Jones and "the paper" also where the lattice is this app's choice, as in the Tokyo scenes (found with ADR 0064). They now do so only for a scene of Jones 2010.
- [x] The experiments of the papers with the rules of the organism (ADR 0064, option 6): Shortest path, Steiner tree and Shrinking plasmodium run on Slime mold, and their version on Jones stays (ADR 0147). The others are in the list of the scenes that stay, below
- [ ] The scene Three strains, the start scene until ADR 0148, loses its lattice of 1024 × 1024 cells on both backends with a memory hint of 2 GB or less: it needs 452.5 MiB on WebGPU and 458.6 MiB on WebGL2, and such a device has a budget of 256 MiB or less (ADR 0106, `research/start-scene/fit.ts`). It then runs on the largest grid shaped like the screen that fits, of up to 1024 cells on the long side. With a hint of 2 GB that is 768 or 1024 cells (512 on WebGL2 on a square canvas): a dish of 454 cells across on 16:10, more than the 363 of the lattice of 384 × 384 cells before. With a hint of 1 GB it is 512 cells (768 on a phone upright), and the dish (302 cells on 16:10) is smaller than before; with 0.5 GB 256 or 512 cells. That grid is no lattice of the scene, so the startup check may lower it (ADR 0026): on a weak GPU it will probably lower 768 or 1024 cells once or twice to 512 and start the run again each time (an estimate, ADR 0106 decision 4). A second, smaller lattice for such a device would keep the same picture on every screen (owner decision)
- [ ] Three strains on a slow GPU (ADR 0106): the startup check never lowers a scene's own lattice (ADR 0026), so a GPU about 4 times slower than an M3 Pro runs it at about 8 steps per second (31 to 33 on the M3 Pro), and its meshes fill the dish after about 6 minutes. Not measured on such a device
- [ ] Not measured (ADR 0062, ADR 0064): the time of a measurement of the levels with its third histogram; Two strains and Fleeing light with more than one seed in numbers, and on WebGL2 in numbers; Three strains on WebGL2 past step 1,500 (ADR 0106 ran 10 seeds on WebGPU, and 6 on WebGL2 to step 1,500); how far the tubes of Fleeing light keep from the lamp

## M5 Quality and reach

- [x] WebGL2 fallback backend (ADR 0003) with shared GPU tests (all model tests on both backends, e2e fallback test)
- [x] Security review and audits with four skills (sharp edges, supply chain, web security, GitHub Actions); findings verified and fixed or accepted with reasons in ADRs 0011, 0013–0017
- [x] Performance numbers on Metal (timestamp queries for compute passes, wall time for render passes) → `knowledge-base/webgpu-platform.md`
- [x] README (usage, development, architecture, credits, images from the gallery)
- [x] Performance of drawing and stepping (ADR 0028, amendment 2026-11-12): wraps with comparisons inside one period in the simulation and render shaders, which removes the WebGL2 draw cost of #26; the scent read from one texel while it holds only zeros; a frame draws only when it shows something new, and the stats read "paused"; no new frame while two are in flight; zoomed out, the mean of the trail under each pixel from a coarser map. A frame of the start scene 5.6 → 4.4 ms on WebGPU; the draw at 8 cells per pixel 27.7 → 1.9 ms; under a second GPU client 67 → 19 ms from a frame's start to its picture
- [ ] Zoomed out, still as before (ADR 0028, open items): the gel style's height field takes four taps per height lookup, for 9 lookups since the relief of ADR 0009 (amendment of 2026-11-14), the outlines of food and walls read the grid's cells, and the agents style shows the cell under the pixel's centre
- [x] 120 Hz displays: a frame has 8.3 ms there. The spatial sort every 32 steps makes its frame 1.4 to 2.4 ms longer at 1280 × 720 and 1.7 to 4.2 ms at 3024 × 1890 (4 million agents, M3 Pro, `knowledge-base/webgpu-platform.md`), so that frame can miss on a slower GPU. The gel style is no risk since the frame-rate work: 1.7 to 2.3 ms per frame (ADR 0009). The owner saw no stutter (2026-11-11). Measure in the app on a 120 Hz display if a stutter shows up. Measured in the app on a 120 Hz display (2026-11-12, ADR 0028, decision 10; start scene, 4.4 million agents on 1536 × 960, 2560 × 1600 pixels): every frame started in its own refresh interval; the picture of a frame with the sort was done 8.0 ms after its start at the median (9.3 ms for 9 in 10), so 1 to 2 of these frames per second end after the next refresh. Done (decision 13 there): the sort takes the place of one step in its frame, 0 to 1 % of these frames late against 19 to 52 %, at 116.3 in place of 120 steps per second
- [x] Waits in CI above a quarter of their limit, also on `main` (ADR 0010, 2026-11-10). The e2e waits for a started app (60 s: `tests/e2e/helpers.ts:31` and the waits in `app.spec.ts` and `scenes.spec.ts`) reach their limit in the CI image when the host is busy. With PR 3 on PR 2, in a review run beside other test containers and GPU measurements, "the Maze keeps its walls and food when the grid changes" failed at 60.1 and 63.7 s; side by side with PR 2 alone the longest waits were 58.8 s against 55.4 s, the medians 23.1 against 21.3 s. On PR 2 with and without ADR 0020 the longest of these waits took 23 to 37 s in three runs, and in a run of ADR 0020 under more load 60 s, a failure; the WebGL2 counting test without float blending took up to 19 s of 60 s, and 68 s under more load. On GitHub Fig. 10 took 271 s of 600 s on `main`. The owner chose longer limits (decision 2026-11-10): each wait that used more than a quarter of its limit has twice that limit now, and the verify job keeps its 30 min (ADR 0010)

## M6 Release

- [x] `scripts/github-setup.sh settings` before the first push of the workflows: it limits the environments `renovate` and `github-pages` to `main` (a job would create them unprotected) and adds both rulesets (owner)
- [x] Renovate GitHub App, variable `RENOVATE_CLIENT_ID`, secret `RENOVATE_PRIVATE_KEY` in the environment `renovate` (owner, ADR 0015); the first run with a token (2026-11-09) opened PRs #3 and #4 and the Dependency Dashboard #5
- [x] Commit on a branch, PR, CI green (needs owner OK)
- [x] `scripts/github-setup.sh codeql` after the first merge, once CodeQL has analysed `main` (ADR 0014); ruleset `codeql` active since 2026-11-09
- [x] CodeQL default setup also analyses `python` since 2026-11-09 (vendored `.claude/skills/` scripts): `python` stays (owner decision, ADR 0014), both script modes name the languages, high alerts 9–11 dismissed as "won't fix" with reasons
- [x] Report the findings in the vendored `supply-chain-risk-auditor` to Trail of Bits: private vulnerability report (token handling) and public issue (ReDoS, URL checks). Not reported (owner decision 2026-11-11); the findings have no impact here, and the copy stays unchanged (ADR 0017)
- [x] Ruleset `code owners`: `require_last_push_approval` off since 2026-11-09 (owner decision, ADR 0014). It required an approval on every pull request and kept Renovate PR #3 (`.node-version`, no code owner) blocked with all required checks green; after the change, auto-merge merged PR #3
- [x] Code owner review with 0 required approvals (ADR 0014): after the change, Renovate PR #4 (`.pre-commit-config.yaml`) stayed blocked with all required checks green and a review request to the owner; GitHub reports no errors in `.github/CODEOWNERS`
- [x] The owner's own PRs to code-owned paths need no bypass: the PR #7 merge passed ruleset `code owners` without a review (rule suite 5003859265, ADR 0014)
- [x] Site live at <https://karstensiemer.github.io/physarum-slime-mold/>, no custom domain (ADR 0018)

## Slime, dead ends and the growth front (plan of 2026-11-16)

The owner asked for this on 2026-11-16 and agreed to the plan the same day. Aims: the colony does not grow back into dead ends that it left; the app shows the slime that the plasmodium leaves behind; the ends of growth look like the crown of a tree (the tube is the trunk, the ends split again and again and get finer outward, and the crown moves forward with the growth). The rule of the tubes stays as it is.

A fresh agent starts here: read [docs/knowledge-base/slime-mazes-and-the-front.md](docs/knowledge-base/slime-mazes-and-the-front.md) first. It has every fact below with its source, its page and how it was read, the equations of the models of a front, and what each stage must read; ADR 0052 records the plan and the decisions, ADR 0053 what stage 1 measured about the dead ends, and ADR 0054 the mark of starved ground that stage 1b built. The notes of 2026-11-16 (`papers/notes-2026-11-16-slime-and-front.md`) stay on the owner's machine as the raw record, untracked, with the PDFs beside them. One stage is one pull request with its ADR, both backends and its measurement. Stages 2 and 4 are mostly design: the owner runs them at the highest effort.

Decided by the owner on 2026-11-16:

- The crown is not only drawn. The growth front gets a role in the flow, so that plasm flows in the crown and a trunk forms from the rule of the tubes that the app has (stage 4).
- The front is a sink only while it grows, and only a birth onto fresh ground counts (ground without slime). So a front that reached the end of a dead end has no sink, its tube starves by the rule in force, and deaths and births in place keep no tube alive.
- One slime for all strains.

Read in the code on 2026-11-16, not measured:

- Flux exists only between food sites with a role (`docs/model.md`, 8.4 and 8.5). A tube that leads only to a growing front carries no flux, so no trunk can form toward a front.

Measured in stage 1 on 2026-11-16 (ADR 0053; the commands are part 17 of `research/flow/README.md`), with the mark of starved ground of that day:

- **The repair alone does not reach the first aim.** The rule is built: with the flow, no child is born onto a starved cell (D < 0.01), and the test of the cell of the parent stays. It stopped a third of the births in the dead ends of the Snail maze, and no measure changed.
- **The cause was the mark of starved ground.** A cell is closed for births while D < 0.01. D falls only while the cell holds a tube, and a starved tube is gone soon. So each cell stopped at a D of its own between 0.0001 and 0.01, about a fifth of the ground of a dead end was open at any time, and the colony came back as a wave: a blind branch filled about twice in 10,000 steps.
- **The rule that stage 2 plans for the slime does not keep the colony out of a dead end.** Measured with the mark of starved ground in the place of the slime (the variant `weight`: the weight 0.025 in the pick, no effect when every free neighbour has the mark, no mark on a cell with a tube body): the blind branches hold 19 % of the trail of the route (16 % without it). In a dead end that the colony left, every free neighbour has slime, so the weight never acts there. A wall for births in place of the weight (the variant `left`) changes nothing either: a move does not read the mark, so agents walk onto the ground, their trail gives cells a tube body, and children follow there (this reason is read from the rules, not measured apart).
- **The cell of the child alone is worse than both cells** (the variant `child`): the tube of the route breaks at times. Keep the test of the cell of the parent when stage 2 changes the pick.

Decided by the owner on 2026-11-16, after the result of stage 1: the repair stays, and the cause gets more analysis and a fix in a pull request of its own (stage 1b), so that the first aim is reached.

Built and measured in stage 1b on 2026-11-17 (ADR 0054; the commands are part 18 of `research/flow/README.md`). Read this before the design of stages 2 and 4:

- **The mark is the same in every cell now, and it lasts.** In the step in which a starved tube vanishes, its ground falls to the floor of the flow memory, 0.0001. Ground without a tube recovers by 0.002875 % per step. So starved ground is open for births again after 160,182 steps (3.7 days of model time; 22 minutes at the default speed of 120 steps per second) and fresh again after 6 days. The 6 days are the longest avoidance of slime that a source reports, second hand. The time is the constant `FLOW.recover`; there is no setting.
- **The first aim is reached for the life of the mark.** Snail maze, 10 seeds: the blind branches hold 0.4 % of the trail of the route (17.6 % before), all 60 are below 10 %, and no child is born in the dead ends from step 20,000 on (917 to 5,670 per 1,000 steps before). Corn maze: 89 to 91 % of the tube cells lie on the shortest route (60 to 74 %). The Maze does not change.
- **When the mark has faded, the colony comes back once.** In runs to step 220,000 the blind branches of the Snail maze fill between the steps 173,000 and 183,000, each for 1,000 to 3,000 steps, and they are empty and closed again after it. Every mark that fades gives such a return: with the 18 h of before it came 20,025 steps after the ground closed. Only the time is a choice.
- **The mark stops births, not moves.** Agents walk off a tube onto closed ground and starve there with 1 to 2 % per step. They draw short twigs of 20 to 60 cells beside the tube, and 13 to 77 of them die per 1,000 steps in the dead ends of the Snail maze. Of the cells with a tube off the route, 98 to 100 % lie on closed ground (`GROUND=1` of `measure-mazes.ts`). In the Corn maze these twigs cross every door of a side route in about a fifth of the dumps, which the measure counts as a tube on that route.
- **A tube that vanishes before it starved leaves no mark** (D from 0.01 on), and a child can be born there: 3 to 6 % of the ground of the dead ends of the Snail maze, and 8 to 10 % in the Corn maze. The variant `mark` of `variant.ts` closes this ground too. It was rejected: the Tokyo scene then needs up to 13,000 steps to join four cities whose food came back (2,000 with the rule of the app).
- **The Tokyo scenes run a flow strength of 2.8** (1.4 before). The long mark makes the network leaner: with 1.4 the total length is 1.45 ± 0.14 at step 48,000, and with 2.8 it is 1.72 ± 0.06 (the organism: 1.75 ± 0.30 at 26 h, which are 46,800 steps). After step 48,000 the network settles at about 1.6. A link of a Tokyo scene that was made before keeps 1.4.
- **One time for all ground below fresh.** The slow recovery also holds for ground that a tube left before it starved: up to 58 h to fresh ground, 7 h before. No run takes this effect apart from the mark.
- Tools for the next stages: `variant.ts` runs a scene with another rule in the WGSL passes, without a change of the app (`leaky` is the mark of before, `mark` the wider one); `births.gpu.test.ts` with `births.ts` counts where children are born and where agents die; `measure-mazes.ts` has `WINDOW` and `UNTIL` for long runs and `GROUND` for the trail on closed ground; `VITE_RECOVER` of `dump.gpu.test.ts` sets another time of the mark for a run; `growthStep()` of `growth-reference.ts` takes the flow memory. On the owner's machine a run of the Snail maze to step 30,000 takes 50 s, one to step 220,000 takes 5 min, and a run of the Tokyo scene to step 48,000 takes 2 min.

Built in stage 2a on 2026-11-17 (ADR 0055; the commands are part 19 of `research/flow/README.md`). Read this before stage 2b:

- **The field, and how a rule reads it.** `docs/model.md`, 6.9, has the rule. A pass gets the life time in steps as `P.slime.x`, and a cell has slime while `held != 0u && P.grid.w + 1u - held < P.slime.x` (`hasSlime()` in `src/engine/slime-reference.ts`). On WebGPU the field is a storage buffer of the simulation, on WebGL2 a target of unsigned integers. `sim.readSlime()` gives it to a test.
- **A test gets a short life time** with a part of an hour: `slimeLife: 3 / 1800` is 3 steps. `sanitize()` rounds the setting of a link to whole hours.
- **Ground with slime for a scene**: a shape of the kind `slime` in a scene, or a stroke of the Slime tool. The engine paints it again after every reset, so it is new at the start of a run. The Y-maze needs this.
- **Tools**: `dump.gpu.test.ts` writes the field with `VITE_SLIME=1` and takes settings with `VITE_PATCH`; `tests/pictures/slime.spec.ts` makes the pictures of the layer.

Measured in stage 2b on 2026-11-17 (ADR 0056; the commands are part 20 of `research/flow/README.md`). Read this before the design of stages 3 and 4:

- **Agents that walk carry the front, not births.** A colony crosses an arm of 4 cm in 65 steps, which are 2.2 min; the organism needs 1.3 to 4 h. So a rule in the pick of a birth cannot steer a front. A rule for the front must hold the agents that walk ahead of the colony, on blank ground too.
- **A rule that one agent applies cannot give the choice without a slower colony.** It delays the entry into an arm with slime by the same time with a blank arm beside it and without one. The choice of the organism is a competition for plasm between the parts of its front. In the model a birth costs nothing, and the flow has no role before two foods are covered.
- **The prototype of stage 4 runs the Y-maze** (`research/flow/engine/y-maze.ts`; the layout is in `src/model/y-maze.ts` since ADR 0066) with three targets: 39 of 40 for the blank arm, no preference with slime on both arms, and the same time to the first food with slime on both arms as without slime (65 steps in the app of today).
- **The growth pass `win` binds 8 storage buffers**, the most that every WebGPU device has. A rule that reads the slime field there needs another way to the stamps.
- Tools: `y-maze.gpu.test.ts` runs 40 seeds in 2.8 min; `variant.ts` has the rules as `slime-…` and the variant `births`, which writes the free neighbours of each parent; `measure-y-maze.ts` makes the tables.

Built in stage 3 on 2026-11-17 (ADR 0060; the commands are part 22 of `research/flow/README.md`). Read this before the design of stage 4:

- **The front is the plasm that comes onto ground without slime.** The front stamp of a cell holds the step of that, plus 1, and stays while the cell has slime (`docs/model.md`, 6.9; `Sim.readSlimeFront()`). So the picture and the sink of stage 4 have one meaning of a front. A measure of the delay of the main vein behind the front can read the stamps.
- **The model grows arms, not a sheet.** In Tokyo at step 600 the colony is arms of full plasm, 8 to 15 cells wide, with blunt ends, and the front runs about 0.12 cells per step. No fine mesh lies at the front. The picture adds a skirt around the young arms, a thin veil of slime: it shows no plasm of the model, and it draws no vein (ADR 0060, decision 14). The crown of a tree that the owner asked for needs plasm that the model spreads at the front, so it needs stage 4.
- **The tubes move sideways** while the network gets shorter, onto fresh ground too. Such a cell gets a front stamp, and by the plan a birth there will be a sink.
- Tools: `tests/pictures/front.spec.ts` makes pictures of a scene at given steps in each style, fitted and close. It runs on the e2e port 4219 (`E2E_PORT`), never on 4173.

Handover for stage 4: the veins must come from the crown at the head of a tube (the owner, 2026-11-18; ADR 0060, decision 14):

- **What happened.** Stage 3 drew a fan on young ground: a sheet and a net of fine veins from a pattern that is fixed in the grid. The owner looked at it in the running app and took the veins out: "it disturbs the realism", and "the shader is too far from the real look". A drawn pattern follows neither the growth nor the flow, and one sees that at once. So no later stage draws a structure that the model does not hold. The renderer draws what the model has.
- **What the organism does** (the owner's two photos and two videos of 2026-11-18, https://www.youtube.com/watch?v=KJiTSsron0Q and https://www.youtube.com/shorts/h5UyX2mNEqw; `docs/fidelity.md`, row 6). A tube grows with a crown at its head (the owner's word is "Kamm", comb: it looks like the crown of a tree). The crown is a whole sheet of plasm with a lobed rim. It moves ahead of the tube. The veins are in the crown: they run toward the rim and fork there, finer and finer. The crown moves on and leaves the veins behind it. The strong veins stay and become the tube, the fine ones go. The veins do not run straight: they advance in a zigzag, like lightning, and they line up with the direction of the flow.
- **What follows for the model.** (1) The front must be plasm that the model spreads ahead of the tube, as a sheet: today the model grows arms of full plasm, 8 to 15 cells wide, with blunt ends, and no sheet. (2) The veins must form in that sheet from the flow: the head of the tube feeds the crown, the front is the sink, and the rule of the tubes that the app has (a tube gets wider with its flux) makes the veins. (3) The veins must stay when the front moves on, and the weak ones must go: the rule of the tubes does that too, if the flux is there. (4) Then the picture of the tubes draws the veins as it draws every tube. No pattern of the renderer.
- **What to measure on the prototype**, beside the list of stage 4 below: the crown is a sheet and not an arm (its width against the width of the tube behind it); the veins fork toward the rim (more and thinner veins near the rim than near the tube); the veins lie along the flow; and the delay from the front to the vein that stays, read from the front stamps (`Sim.readSlimeFront()`).
- **What stage 3 leaves for it.** The front stamp of each cell: the step at which plasm first came onto the cell. The skirt of the picture: a thin clear veil around young ground, below the plasm, which comes and goes without a jump. It is a picture and holds no plasm. When the model grows the crown, take the skirt out, or draw it from the plasm of the crown.
- **Pictures first.** Show the owner pictures of the prototype early, at a zoom of 5 and more, and let the owner look at the running app before tests and polish: the look is the owner's choice, and the fan of stage 3 was built to the end before the owner saw it move.

Prototype of stage 4 on 2026-11-19 (ADR 0065; `research/front/README.md` has the story and the commands):

- **A sink alone gives no crown.** The plasm must also move with the flow (a sensor reads the pressure), and the front
  needs its own speed: a territory that the agents at the rim push open. Then a tube grows a crown with veins along
  the flow, a cell becomes a vein 400 to 1,900 steps after the front, and the front runs 1.5 to 3 cm/h.
- **The Y-maze and a dish full of slime** (the rules of decisions 5 to 8): the crown and the fan take the blank arm
  40 : 0, show no preference with slime on both arms or none, and grow as fast on slime everywhere as without slime;
  the tree gives 31 : 9 and covers only 40 % of an open dish in 20,000 steps. A dish full of slime keeps its colony:
  its agents stay, and Jones' births go on.
- **The owner decided on 2026-11-19** (ADR 0065, decisions 5 and 6): slime is a weak sink of weight 0.025 (1.27 times
  slower on both arms), and the panel offers every form of the drift (a tree of tubes, a tube with a crown, a fan)
  as a setting. On the same day the owner decided that the births follow every sink, also on slime (decision 7): a
  colony in a dish full of slime must still give birth. Decision 8, an agent's choice: every sink sits at the edge of
  the territory, and the slime sets only its weight. `research/front/how-the-crown-forms.md` tells how the agents and
  the new rules make a crown.
- Not measured: Murray's exponent; the scenes of the app with these rules (they need the engine).
- **The forms of a GPU** (ADR 0067, 2026-11-19 and 20): the paid births go in the order of ADR 0065 with a key of its
  own per agent, which a GPU ranks in one pass; a sink looks along paths over open cells in the square of 13 × 13
  cells around it for ground without slime, and sees through no wall; the sums are integers of two words, and each
  sink takes its share with the rate that the sum counted. Measured on
  the prototype with 40 to 120 seeds per case of the Y-maze and 10 to 40 of the dish: every result stays in the spread
  of the seeds (`research/front/README.md`, step 9). Chances per agent cost the tree births where few agents can
  claim a child. ADR 0067 has the passes and the buffers of both backends; the start scene would lose its lattice at
  a memory hint of 0.5 GB.
- **The engine of stage 4, part 1 of 4** (ADR 0068, 2026-11-20): the territory of each strain in both backends, behind
  the setting `territory`, which no scene turns on yet: moves, respawn and births only onto it, the owners, the push
  and the start territory, against a CPU copy, with 38 wrong rules; every scene keeps its bytes.
  `research/front/ENGINE.md` has the state of the four parts and what the next part needs.
- **The engine of stage 4, part 2a** (ADR 0069, 2026-11-20): the push counts no diagonal neighbour between two walls,
  and each strain has its sinks in both backends: the sink test along paths over open cells, the mean of the sink
  rate in whole steps of 2^-24, the sums R, C and N in integers of two words, and the state, against a CPU copy
  exactly, with 63 wrong rules more; no rule reads the sinks yet, and every scene keeps its bytes.
- **The engine of stage 4, part 2b** (ADR 0070, 2026-11-20): the flow of each strain takes its sinks in both backends:
  the pressure with what the sinks take (2 times the flow strength, by the rates as R counted them) and what the
  covered ports or the tube cells give, the adaptation while the front took flux, and the drift in the sensors (a
  setting for all strains, 1.5 for now), against a CPU copy, with 39 wrong rules more; every scene keeps its bytes.
- **The engine of stage 4, part 3** (ADR 0071, 2026-11-20): the births that the flux pays in both backends: the budget
  of each strain, a key per agent of the front in the growth test, the new pass `rank` that lets the ⌊B⌋ agents with
  the least keys claim a child, and the paid parents of `win`, against a CPU copy, with 73 wrong rules more; every
  scene keeps its bytes. `rank` takes 0.74 ms per growth step on WebGPU and 0.05 ms on WebGL2 in the start scene at
  147,456 agents (M3 Pro).
- **The engine of stage 4, part 2c** (ADR 0072, 2026-11-20): the gap between the backends in the start scene with the
  rules was a chance of six seeds (over 18 seeds the medians are 1,486 and 1,531 agents at step 1,503), and both
  backends compute the flow of the scene as the CPU copy. The spikes of the pressure were patches of tube that held
  sinks and no port; a sink now lies on a tube that leaves the square of 13 × 13 cells around it or holds a port, in
  both backends and the CPU copy, with 17 wrong rules more; every scene keeps its bytes.
- **The start of a colony with the rules** (ADR 0073, the coordinator's decision of 2026-11-20 under the owner's
  delegation): a colony starts as the app starts every scene, without a food scent before it. With that start and the
  tube rule of ADR 0072 the prototype keeps its targets (Y-maze 40 : 0 with slime on one arm, 26 : 14 without slime,
  half of the dish after 5,500 steps). Open: the 26 : 14 (p 0.081); part E4 measures it in the engine over 40 seeds.
- **A drift that does not read the level of the ground** (ADR 0074, part E2d, prototype only): eight forms of the
  drift against a shift of the level of a network by ±200. Six read no level; of those, `take` (off the tubes, the
  pressure of the agent's cell less the drop that the flux of its sink would have over the sensor offset) grows three
  quarters of what the records grew, with a small spread, and keeps the Y-maze, the speed of the front and the dish with
  slime everywhere. The owner chose `take` on 2026-11-20, after the coordinator explained `all`, `take` and
  `mirror`.
- **The engine of stage 4, part 2e** (ADR 0075, 2026-11-20): the drift `take` in both backends, behind the setting
  `territory`: a sensor on a tube of its strain reads the mean pressure there, one off the tubes the pressure of the
  agent's cell less the sensor offset times what the sink there takes over the conductivity, and an agent off the
  tubes reads no drift. A pass at the start of each step writes take / G of each strain (WebGPU a texture of a layer
  per strain; WebGL2 two targets of a lane per strain, the mean pressure and take / G, in place of the four pressure
  samplers). Against a CPU copy, with a test that a shift of the pressure of the tubes moves no agent, and 40 wrong
  rules more; every scene keeps its bytes. The start scene with the rules on both backends grows alike: over 12 seeds
  every strain ends step 1,503 with 224 to 430 agents (medians 291 to 328, p 0.27 or more between the backends), as the
  prototype with `take` (284 to 435), where the form `all` gave 124 to 1,593.
- **The crown at the head of a tube** (ADR 0076, part E2f, prototype only): in a channel that opens onto open ground,
  with a measure of the forms from the model's fields, no weight of the drift `take` gives a crown or a fan: drift 0 a
  tree, 1.25 to 5 a sheet (50 of 50 runs). Jones' births refill the ground behind the front, and its thin sheet holds a
  full tube body. Jones' births only near the edge of the territory (`jones=edge`) leave tubes on bare ground, but the
  veins near the head run along the rim. The owner chooses (below).
- **The crown as a scene** (ADR 0087, 2026-11-21, part E5b; the owner's wish of that day): the scene Crown of veins
  under Experiments runs the best crown of the prototype, the case `none` of ADR 0084, word for word, in a box of
  520 × 340 cells with the neck of the prototype, cell for cell. On both backends it grows as the prototype grew, to
  step 16,000: the same agents, reach, sheet behind the rim and veins toward the rim, one smooth rim. The panel shows
  the rules of the growth front, the drift, the flow over 8 neighbours, the base conductance and the flux to the front
  where each acts, and Learn lists them; the help of the drift names a tree and a sheet. Part 4 has its first scene.
- **The scenes of Reid et al. 2012 with the rules** (ADR 0088, 2026-11-21, part E4; the owner's words of that day: "Ja,
  danach starten" and the settings for the avoidance of slime in the panel): the Y-maze with slime and Slime everywhere
  run the rules of the growth front, and the Y-maze has its two controls as scenes (Y-maze, both slimed; Y-maze without
  slime). With slime on one arm the colony takes the blank arm 40 : 0 on each backend (Reid: 39 of 40), with slime on
  both arms it shows no preference and is 1.06 times slower, and the dish takes as long with slime as without; the
  prototype gives the same. Weight on slime (0.025) and Reach to fresh ground (6 cells, at least 2) are settings now, in
  the Slime section of the panel while the rules run. Without slime the engine gives 66 : 74 over 140 runs on WebGPU (p
  0.55) and 5 : 5 on WebGL2: the open point of ADR 0073 shows no preference.
- **Waits for the owner: the rest of part 4 of the engine of stage 4** (the design of ADR 0067;
  `research/front/ENGINE.md` has the state): the other scenes with growth and the flow, their drift and whether each
  strain gets its own, their measures, and a test where a second strain grows on the slime of the first. The Crown of
  veins (ADR 0087) and the four scenes of Reid (ADR 0088) run the rules. The owner stopped this part on 2026-11-21
  while trying the crown ("die meisten Sachen funktionieren noch nicht so richtig": most things do not work right
  yet): no other scene turns the rules on until the owner finds them ready (ADR 0089). The next work is what the owner
  finds wrong with the crown. Then the picture: the skirt goes, or it is drawn from the plasm of the crown.

Open, for the owner:

- The 6 days and the flow strength of 2.8 are choices of the coordinator (ADR 0054, open points). The time is the default of the setting Slime life time since ADR 0055, and the strength is one constant.
- The strength of the film of the slime: the owner chose the look "wet film" on pictures on 2026-11-17 (ADR 0057). Its colours, its body and its light per style are the numbers of `SLIME_LOOK` in `src/engine/render.ts`, and the 4,095 steps in which a tube builds full slime are `SLIME_FULL` in `src/engine/slime.ts`: say so if one of them should be another.
- A rule for the moves on slime (ADR 0056, decision 5): it gives the choice of the Y-maze, and a colony that is 3.1 to 3.6 times slower on slime. It is not built. If the owner wants it before stage 4, it is a setting that is off in every scene.
- What the owner meant by slime that "should also be perfused" (ADR 0052, open points).
- The crown and the forms of the drift (ADR 0076, options): with `take`, the weights of decision 6 of ADR 0065 give a
  tree (0) and a sheet (1.25 to 5), no crown and no fan (10 seeds each, step 8,000, in a channel that opens onto open
  ground). The numbers for each choice, at drift 1.5:
  - Keep the rules: a sheet with a band of thick plasm at the rim and a thin sheet behind (agents on 15 % of its cells,
    a tube body on about nine of ten), 2 veins; the help text of the drift then names a tree and a sheet. Since ADR
    0087, which shows the drift in the panel, its help names them: the forms that the rules give now.
  - `jones=edge`, the agent's proposal as a step (Jones' births only within 6 cells of the edge of the territory): a band
    at the rim and tubes on bare ground (agents on 4 % of the old ground), the veins near the head along the rim (|cos|
    0.24), no crown. The Y-maze keeps its choices; the dish is 1.09 times slower and as fast on slime everywhere; a full
    dish gives no birth and keeps 0.42 times the agents (261 against 619). It changes the look at every weight above 0.
  - Look further first: the owner chose it on 2026-11-20, first as a small try (ADR 0077). The sink whose share
    follows its supply (`shareOn=supply`) gives no crown in 8 of 8 runs (drift 1.5 and 5, 2 seeds, with and without
    `jones=edge`): sheets, with `jones=edge` veins toward the rim but one smooth rim. The owner went on with a small try
    on 2026-11-20 (ADR 0078): a tube body that follows the cube of the share of agents (`bodyOn=cube`) gives no crown
    in 12 of 12 runs (drift 1.5 and 5, 2 seeds, alone, with `jones=edge`, and with both rules): small colonies of arms
    of full plasm, no sheet at the head. The owner said on 2026-11-20 that the crown research goes on. A still sheet
    without agents (ADR 0079): the rule of the tubes makes veins that fork toward the rim, with equal sinks and from
    twice the flux of E2f at the rim on (4, 7, 8, 17 veins at the radii 20 to 75), and none with `shareOn=supply`.
    The flux of a cell (ADR 0080): Q sums the 4 edges, so it reads a broad flow on a diagonal up to 1.41 times
    higher, and that seeds the V. A measure that reads every angle alike (`fluxOn=norm`, the prototype only) moves the
    main veins to 22° to 26° at k = 1, but it reads thin diagonal veins low: straight rays and veins along the axes,
    no forks toward the rim. A flow over 8 neighbours (ADR 0081, the prototype only): the veins of the still sheet
    follow no direction of the grid; they fork toward the rim at 4 times the flux of E2f (0.26 per rim sink). The
    growing colony with 8 edges (ADR 0082) forms no crown in 20 runs (k = 1, 2, 4, `jones=all` and `edge`): its rim
    holds 420 to 700 sinks, so it gets 0.03 to 0.15 per sink, and its veins end before the rim. The owner's choice:
    the 8 edges in the engine (it changes the bytes of every scene with the flow; the agent's advice once the colony
    shows a crown); more flux at the rim of the colony; or more time for the veins at the head. More flux (ADR 0083:
    k = 8 and 16) thickens the whole sheet; the base conductance 0.002 (a diagnostic) gives the veins of a crown, 5 to
    6 main veins that fork toward the rim, but one half disc with one smooth rim. A fed sink (`sinkOn=fed`) and Jones'
    births only on ground younger than 1,500 steps (`jones=young`, ADR 0084, to step 16,000): the rim does not split
    in 8 runs; `jones=young` gives a crescent of sheet at the rim fed by 1 to 3 thick tubes, bare ground behind.
    Open: what makes one part of the rim fall behind, so that the front splits into crowns. **Paused on 2026-11-21**
    by the owner, with the best form so far: E2n with both options off (ADR 0085, with pictures, the coordinator's
    guess of what is missing, and the next steps). The next part, E2o, is open below.
- Whether every scene with the flow moves to the flow over 8 neighbours (ADR 0086). The engine has it as the setting
  `flowEdges`, 4 in every scene, for the crown of ADR 0084: with 8 the veins follow the flow and not the grid (ADR
  0081). It changes the bytes of every scene with the flow, so each one needs its campaign again, and a step of the
  Maze takes 28 % more time on WebGPU and 38 % more on WebGL2 (M3 Pro).

The stages:

- [x] Stage 0, the sources (ADR 0052, 2026-11-16): the facts of the notes, each looked up on its page where a PDF lies in `papers/`, are in [docs/knowledge-base/slime-mazes-and-the-front.md](docs/knowledge-base/slime-mazes-and-the-front.md), and `docs/fidelity.md` has them in its rows 2, 5, 6, 19 and 20 and in the new rows 23 (slime) and 24 (Murray's law). The scene Maze follows the protocol of Nakagaki, Yamada and Tóth 2000, and the Snail maze and the Corn maze are another experiment; no run changed
- [x] Stage 1, the repair (ADR 0053, 2026-11-16): with the flow, no child is born onto a starved cell, and the cell of the parent is still tested. Ten new wrong rules. Measured over 10 seeds on WebGPU, and 2 or 3 on WebGL2: no measure of the Snail maze, the Corn maze or the Tokyo scenes changes, and the dead ends do not empty ("Measured in stage 1" above has the cause). Seven scenes change their bytes from about step 1,000 on: Snail maze, Corn maze, Tokyo rail network, Tokyo with light, Food ring, Rival networks and Tokyo, two networks
- [x] Stage 1b, the cause (ADR 0054, 2026-11-17; the owner asked for it on 2026-11-16): a starved tube that vanishes leaves its ground at the floor of the flow memory, starved ground is fresh again after 6 days, and the Tokyo scenes run a flow strength of 2.8. Ten new wrong rules. Measured over 10 seeds on WebGPU, and 2 or 3 on WebGL2: the blind branches of the Snail maze empty and stay empty until the mark has faded, the Maze does not change, and the Tokyo scenes keep their measures. The eight scenes with the flow change their bytes
- [x] Stage 2a, the slime field (ADR 0055, 2026-11-17): one field for all strains holds a stamp per cell, the step at which the cell last held plasm. A cell holds plasm while the trail of a strain is at or above its low level, and it has slime for the setting Slime life time after that (0 to 240 hours, default 144, the 6 days of ADR 0054; 0 is no slime). The slime and the mark of starved ground are two fields, and the same setting gives the mark its time: at 144 hours every scene keeps its bytes, and at 18 hours the Snail maze gives the runs of ADR 0054 with 18 hours, line for line. The flow memory keeps one recovery time, and the Tokyo scenes keep a flow strength of 2.8. A brush paints slime (key 9), an erase and a wall clear it, and a link holds the strokes. The picture shows the slime as a pale layer on the ground, with the switch Show slime in the new section Slime of the panel. No rule reads the slime yet, so no run changes. 119 new wrong rules. Open: the layer costs up to 2.5 ms of a draw on WebGL2 in a view that is zoomed far out, and the main chunk of the build is above the 500 kB of Vite's notice (ADR 0055, open points)
- [x] Stage 2b, the Y-maze (ADR 0056, 2026-11-17): a Y-maze after Reid et al. 2012 as research code, 40 seeds. The app has no preference (19 : 20 for the blank arm and the arm with slime). The rule of the plan, a weight of 0.025 for slime in the pick of a birth, gives 26 : 11, and no rule of the births does better: agents walk onto the slime at about 1 cell per step, and children follow. A rule for the moves gives 40 : 0 and no preference with slime on both arms, but its colony is 3.6 times slower on slime, where the plasmodium is not slower. So no rule reads the slime, and the avoidance goes to stage 4. Not measured: the U-shaped trap, food scent that lifts the avoidance, and a second recovery time of the flow memory (ADR 0054, option 6)
- [x] Stage 2c, the look of the slime (ADR 0057, 2026-11-17, after the owner saw the layer of stage 2a): the picture draws the slime as a wet film in place of the flat pale layer. The slime field holds an amount of slime per cell beside the stamp, for the picture alone: a cell under a full tube gains 1 of 4,095 per step up to the level of its plasm, so the film is thick where a tube stayed and thin where the colony only passed, and it keeps the shape of the tube that made it. The Slime tool paints a stroke with a rim of 4 cells. The renderer fills a map of the film for each state, with a coarse map for a view that is zoomed out, and reads it as a smooth surface: a milky body, the light of the lamp, static waves and beads; on paper a wet stain. Smooth at any zoom and fixed in the grid. No run changes. The extended model counts 11 B per cell for the slime in place of 4 B
- [x] Stage 3, the picture of the front (ADR 0060, 2026-11-17): the slime field holds a front stamp per cell, the step at which plasm came onto ground without slime. That is the first front in the life of the slime: plasm that comes back onto slime is no front, as a birth there will be no sink in stage 4. While growth is on, the picture draws a skirt around young ground, with the switch Show growth front: a thin clear veil of slime below the plasm, which a cell joins over about 20 steps and leaves with 150 steps. The skirt stays on its side of a wall. The first build drew a sheet and a net of fine veins; the owner took the veins out on 2026-11-18, because veins must come from the crown at the head of a tube (the handover for stage 4 above). Also built, on the owner's word of 2026-11-17: the plasm hides the film of the slime below it, and the edge of the gel has no teeth. No run changes. The slime field counts 15 B per cell in place of 11. Twenty-six new wrong rules. Also on the owner's word of 2026-11-18: the scent view shows the slime and the skirt, and Gel relief is the default style. The owner accepted the skirt in the running app on 2026-11-18. Open: the time of a draw with the skirt is not measured; the skirt has no CPU reference (ADR 0060, open points)
- [x] The test beds of stage 4 in the app (ADR 0066, 2026-11-19, the owner's wish of that day): two scenes of Reid et al. 2012 under Experiments. The Y-maze with slime has the layout of ADR 0056 with slime on its left arm, and Slime everywhere is a dish of 8.6 cm coated with slime, with a well of glucose. A scene can start its colony on a start spot without food, as the paper's plasmodium starts (`docs/model.md`, section 10). Today both show what the app without a rule for the slime does: no avoidance in the Y-maze, and the same run with the slime and without it. Open: the positions of the start and of the well in the dish of the paper (this app chose them), the age of the slime (new at the start of a run; the paper's was 8 to 12 h old), and the U-shaped trap of the paper, which no scene has
- [ ] Stage 4, the front as a sink of the flow (needs stage 2): a birth onto fresh ground takes plasm, and this plasm flows from the covered food through the tubes; the strength of the sink at a cell is the number of these births. First a prototype on the CPU (`research/flow/prototype`), and only then the passes. Measurements: the Murray exponent at branchings (in the organism the mean over 57 junctions lies between 2.53 and 3.29, with a median of 3.15, in trees that drain an arena; Akita et al. 2017), the delay of the main vein behind the front, the number of lobes, the speed of the front (`docs/fidelity.md`, row 6), the measures of the scene Tokyo (TL, MD, FT), and the dead ends of both mazes. Models to read first: de Almeida 2021, chapter 5, and Akita et al. 2017 (the front as a sink); Schenz and Ueda (three fields of the front, an oscillator and a flow with inertia), as the second way; the knowledge-base file has their equations, values and pages. From stages 1 and 1b: since ADR 0054 no child is born in a dead end that the colony left, so no sink can form there while the mark lasts. When the mark has faded, the colony comes back once onto ground that is open but not fresh; by the owner's decision such births are no sink, so stage 4 does not feed this return. Fresh ground is rare once the colony has covered a scene: none in the dead ends of the Snail maze from step 20,000 on, and about a sixth of the land of the Tokyo map from step 16,000 on (about half of the land is closed ground from step 48,000 on). The Tokyo scenes run a flow strength of 2.8 since ADR 0054; a sink at the front takes flux, so measure their TL again. From stage 2b (ADR 0056): the prototype also runs the Y-maze with its three targets, and it needs a source of plasm without a covered food (the block "Measured in stage 2b" above). From stage 3 (ADR 0060): the front stamps give the step at which the front reached each cell, for the delay of the main vein; the model grows arms of full plasm and no sheet, and the fan of the picture is drawn, so the prototype must show whether a sink at the front makes the colony spread there (the block "Built in stage 3" above)

Open, and to answer by the prototype of stage 4:

- In an open dish the front grows for a long time and its trunk stays as long. Does the window rule of the births limit this growth enough?
- The front takes flux from the foods. Do the tubes between the foods of Tokyo get thinner, and do TL, MD and FT stay within the spread of the seeds?
- Stage 4 changes the bytes of every scene with growth and the flow. If the measures of a scene leave their targets, the owner decides.
- From stage 0 (de Almeida 2021, Sec. 5.2.2): two foods that both give all the time lose the link between them, and foods that take turns keep it. The app draws the roles of its foods again every 300 steps. Do the links between the foods of Tokyo stay with sinks at the front?
- From stage 0 (the same thesis, p. 63): on regular lattices his fronts showed the lattice. Does the front of the app show its square cells?
- From stage 0 (an inference, not measured): by the relation n = 4/μ of Akita et al. 2017, the exponent 1.8 of the app gives n = 2.2 at small flux, below the organism's 2.53 to 3.29. The rule of the tubes stays, so the prototype must show which exponent the app reaches.
- The crown, paused since 2026-11-21 (ADR 0085). Next when it goes on, E2o: in the box of E2n with 8 edges, the base 0.002 and k = 2, a cell that the front reaches starts at the base level (D = 0.002) instead of D = 0.2; with `sinkOn=fed`, with `shareOn=supply`, and with `jones=young`. Does the rim split into heads, does its radius vary by angle (lobes), do the veins run toward the rim? If it splits, pictures to the owner first; if not, an isolating study of the rim, then a shuttle flow as an option. The zigzag of the veins is not studied yet.

## The owner's feedback of 2026-11-22 (plan of 2026-11-22)

The owner watched the app on 2026-11-22 and saw three things: a small colony flops from thin arms to a thick blob and
back; a circle without arms, with no tubes between its core and its rim; and too little growth. The plan, with its
measures, options and costs, is [research/front/PLAN-2026-11-22.md](research/front/PLAN-2026-11-22.md). The owner
approved phase 0 on 2026-11-22 ("Ja, Phase 0"), and all three studies of phase 1 on the same day. After
phase 0 the owner looks at the running app again (gate 0). At gate 1, on 2026-11-23, the owner chose study 1d before
any port (ADR 0096).

- [x] Phase 0a, the floor of the white level (plan 1.3, option A; ADR 0090, 2026-11-22): the white level is never
      below the median trail of the cells that hold an agent, and the strand of the scent view stands on the same
      floor. The picture changes, and no rule of the model. Its cap of the gain kept a dense young colony too dark,
      so the tubes looked milky until the colony covered about 2 % of the grid, and then their colours popped out.
      ADR 0094 (2026-11-23) removes the cap: the gain of a young colony does not depend on the density.
- [x] Phase 0b, the survey of the growth (plan 3.3, option 1; [GROWTH-SURVEY.md](research/front/GROWTH-SURVEY.md),
      2026-11-22): every scene with growth, the rules of the growth front off and on by a patch, one seed, 20,000
      steps. Without the rules the flow stops the growth: it closes the ground of the starved tubes. With the rules
      the budget of the paid births stops it, and Flow strength sets that budget. The capacity and the food stop no
      scene. The help texts of the growth settings now name these limits with numbers of the survey, so a rule of
      phase 2 that changes the growth measures them again.
- [x] Phase 1a, the credit of fresh ground (plan 2.4, option 2; ADR 0091, proposed, 2026-11-23): the prototype, 6
      seeds to step 12,000, in the box of E2n and in a dish with a ring of foods. A lower start of fresh ground gives
      more and finer veins that fork toward the rim, and a faster colony. No case thins the sheet, splits the rim into
      arms or ends the boom. Of the three jobs of `FLOW.fresh`, only the start acts.
- [x] Phase 1b, the boom at a new food (plan 2.4, option 3; ADR 0092, proposed, 2026-11-22): the respawn does not make
      the boom. At the second covered food the starvation stops, and Jones' births go on. No remedy of the plan passes.
      The proposal: while the rules run, every birth comes from the budget of the paid births. The measure No boom
      reads the rise from the second covered food.
- [x] Phase 1c, the food pays the growth (plan 3.3, option 2; ADR 0093, proposed, 2026-11-22): with `feed=flux` each
      covered food gives the front the flux of one food, and 9 foods give 3.7 to 4.4 times the mass of 1 food on 6
      seeds. The rate has a source (Mohberg and Rusch 1969). The pictures show a band at the wall. The proposal of 1b
      needs the deaths to give their plasm back to the budget: without that, the colony shrinks to about 100 agents.
- [x] Phase 1d, the three rules together (ADR 0096; ADR 0097, proposed, 2026-11-23): the prototype, the dish of Food
      ring with one food and with nine, to step 20,000; seeds 1 to 3 for today and for the front first, seed 1 for the
      other cases. Paid by the front first, the births thin the sheet (0.09 to 0.16 with one food), and the mass comes
      from the food alone. But the colony fills the dish by step 10,000 to 15,000 and then falls by half or more, and
      nine foods still rise by 102 to 114 % within 1,000 steps. The rate of Mohberg and Rusch stops a young colony
      (130 agents at step 20,000). The band at the wall is the zone behind the front that the drift of nine foods
      fills. No form reaches the aims; the agent recommends no port until the owner decides whether an agent is mass.
- [x] Phase 2, option 1 of ADR 0097 (ADR 0100, 2026-11-26): every birth from the budget, the front first, the plasm
      of the dead back to it, the flux per covered food and the cap on the credit, on both backends. Food ring with
      the levers of the crown. The Y-maze with slime then lost its choice (5 : 5); part A of ADR 0100 found the cause
      (the plasm of the dead keeps the budget above the front, and the rank pays every agent of it) and the rule: an
      agent of the front is paid only while k · P < B, in the share of its sink. With it and the drift of one food
      (part B, approved by the owner): the Y-maze 10 : 0 on each backend; Food ring 12,552 to 14,527 agents at step
      10,000 and 2,842 to 5,171 at 20,000 (3 seeds per backend), a sheet of 0.47 to 0.54 at 10,000, a mesh of veins
      with holes at 10,000 and no band at the wall.
- [ ] Open after ADR 0100 (the coordinator's decision 3): the boom at a new food (+57 to +86 % in the engine), the
      fall of a full dish while the budget holds the rest of the area, and the sheet above 0.3 at step 10,000 with
      nine foods. The middle of the mesh at step 10,000 is emptier than in the prototype. The Crown of veins grows 1.5
      times as fast as in ADR 0087 with empty ground behind its rim. Not measured: more seeds of Food ring (WebGL2
      lies 2 to 12 % above WebGPU at step 10,000 in 3 seeds), the Y-maze with 40 seeds in the engine. The owner
      watches the scenes run.
- [ ] Phase 3, after study 1d and only if the rim is still smooth: a rim that advances where the flux arrives (plan
      2.4, option 4), the prototype first.
- [ ] Phase 4, the scenes: a dish with the rules, and the parts E4b to E4e of ADR 0089, when the owner finds the rules
      ready (plan, section 5).
- Later (plan, section 5): a thick vein (plan 3.3, option 3), the axes of the grid (2.4, option 6) and the pulse (2.4,
  option 7). Food that is eaten is an item of the section "From the papers read on 2026-11-15".
- Not measured in phase 1, as each record says: the zigzag of the veins and the steps beyond 12,000 (ADR 0091); the
  study 1b in the prototype (ADR 0092); `feed=flux` in the engine, on WebGL2, in other dishes and at other strengths
  (ADR 0093). Phase 2 measures each rule that it ports in the engine, on both backends.
- [ ] Not measured in study 1d (ADR 0097), each in the prototype on the CPU: six seeds of every case (about 20 runs of
      15 to 35 minutes, about 30,000 tokens); the rules in a dish that they do not fill in 20,000 steps, to read More
      food and No stall without the full dish (640 to 768 cells, 1 to 2 hours a run); a stored budget spent at a food
      that comes after the dish is full (2 runs); nine foods with the cap of 9.1 on the credit and Jones' births first,
      or only at the edge of the territory (`jones=edge`), which could keep the plasm that the front cannot place off
      the fed ground behind it (1 run each, about 30 minutes).

The owner's open decisions (plan, section 6):

1. The physiological engine of the texts of ChatGPT. The plan says: not now, and the five small steps of its part 4.3
   instead. The other choices: the reading task first (about 150,000 tokens), or the engine (about 7 million tokens).
2. Growth that goes on comes only with the rules of the growth front. The scenes without the rules keep their pruning,
   so Tokyo, the mazes and Food ring still shrink to a lean network. The other choice opens the closed ground sooner,
   which reopens ADR 0054.
3. The cost of phase 2: about 850,000 tokens of helpers and about 6 hours of GPU (plan, section 5). The coordinator
   names the cost of each port before it starts. Phase 1 is approved, study 1d too (ADR 0096).
4. Answered on 2026-11-26 (ADR 0098): an agent is not mass. It stands for an area of plasm, and the rate of Mohberg
   and Rusch does not bind the growth. The switch of the rules in the panel now sets the levers of the Crown of veins.
   Open: whether the Y-maze scenes and Slime everywhere take these levers too (it changes their bytes).

Also open for the owner:

- The plasm of a large colony is drawn paler than its brightest strands. From about 2 % of the grid on, the 99th
  percentile sets the white level (ADR 0009), and ADR 0094 left that as it was. The owner says whether that look is
  right. The owner's report of 2026-12-20 (young tubes very white, as if the slime lay over them): ADR 0107 gives thin
  gel less white and the full colour from a thickness of 0.5 on; the levels stay. The owner accepted that look from
  its pictures on 2026-12-21; the question of the levels stays open.
- The description of pull request #126 keeps an old revision with a `Signed-off-by:` line in its edit history. GitHub
  keeps every edit of a description, so only a deletion of that revision on GitHub removes it.

## Rules of agents that share cells (ADR 0109)

- [x] Thick trail, uneven steps and the limit of a crowd: six settings per strain of the extended model, off by default,
      on both backends (owner decision 2026-12-21).
- [x] A scene that runs them: Closed rim (ADR 0110, 2026-12-21). The owner decided that it is built, and asked for the
      look of the video with a closed wall around the whole colony.
- [ ] The owner's word on the look of Closed rim. The owner saw the comparison pictures on 2026-12-21, also those with a
      Random turn of 0.06; there is no answer to them yet.
- [x] Fewer gaps in the young rim: a Random turn of 0.06 in place of 0.02 (ADR 0110, 2026-12-21). At step 700 the share
      of closed rays is 0.60 against 0.52; at step 1,500 there is no gain.
- [ ] Wider heads: in the video they are fans, in the scene round knobs. The fringe between them still has some bays. 17
      changes of the scene did not widen the heads (ADR 0110, round 6).
- [x] A rim that opens later: a Look ahead of 5 in place of 4 (ADR 0111, 2026-12-21). It stands until about step 2,000
      in place of 1,500, mostly because the colony grows more slowly. The young rim is less smooth (0.52 against 0.60 of
      the rays closed at step 700).
- [ ] A rim that stays. From about step 2,000 on it opens, and from step 8,000 on an even net fills the grid. More
      agents add little. Research code has two ways to a full edge: rules that move plasm, and births at the front in
      shared cells (ADR 0119). Neither is in the app: the outline keeps a trace of the grid, and in Closed rim the first
      way makes the middle thin (1.5 agents per cell at a radius of 600, 5.3 to 5.5 today, seeds 7 to 9).
- [x] Which of the two worlds is closer to the organism, and can they be joined? Neither is closer as a whole; both
      stay, and the app gets no limit per cell (ADR 0115, 2026-12-22, `research/worlds/`).
- [x] The next experiment on the two worlds (ADR 0119, 2026-12-24): in Closed rim, for each agent that disappears far
      behind the edge, one appears at the edge. The edge is fuller in all 8 seeds, but a closed ring tube forms. The
      owner: the edge looks a little better, but the ring disturbs the likeness, and the look is more angular, and so
      unnatural.
- [x] Can both worlds be joined, so that all experiments are solved with the look of Closed rim (the owner's question of
      2026-12-23; ADR 0119, `research/worlds/JOINING.md`)? Not yet. Three mazes and growth work in shared cells, by the
      flow and a new birth rule. The look holds only in part. The rim rules do not go into the app now, and both worlds
      stay.
- [x] The joined rules in the app (ADR 0133 and ADR 0134, 2026-12-26, `research/joined-rules/`): the scene Living dish
      grows, has flow, empties dead ends through their tube and turns away from its slime.
- [x] The lost plasm of Living dish (ADR 0143): agents walked out of the fed tubes into the dead ones beside them and
      starved there. Empty tubes close now. At step 12,000 1.34 million agents live, not 0.54 million (seed 101).
- [x] A net at rest grows an arm to new food (ADR 0143, 2026-12-31): 30 of 30 new foods in Living dish.
- [x] In the joined model a grid that must be smaller keeps the shape of the scene, and the Supply reach follows (ADR 0143, 2026-12-31).
- [ ] What Living dish still does wrong (ADR 0133, ADR 0143):
  - Thin ends of closed tubes stand for hours, also at step 30,000. The lace beside thick tubes is gone since the whole set runs.
  - A wall painted across the one tube of Shortest path: the foods are joined again after 2,500 to 7,000 steps (4 seeds), but some of the new arms lead to
    no food, run straight with sharp corners, and most still stand 10,000 steps after the wall. Cause not measured. It belongs to points 6 and 8 below.
  - Plasm that is cut off dies within some hundred steps. A real piece lives for days (ADR 0132).
  - Without food, or with one food, the colony grows to its Capacity and does not thin. A real one leaves or shrinks.
  - Two foods close together: the full net stands for 6,500 steps, and then 57 and 59 % of its cells with a tube go within 2,500, since
    all weak tubes reach the limit of the flow memory at about the same time. The plasm stays now: at most 9 % is lost (2 seeds).
- [ ] **The pace of the slime mold, lowest priority** (the owner, 2026-12-30: first the performance and the width of new arms). The
      rules of ADR 0143 have the right order of events but not the right times:
  - The open dish loses its veins at the end faster than one real colony: 0.71 mm of vein per mm² at 6.7 h and 0.20 to 0.23 at 16.7 h (3 seeds). That colony has
    0.36 at 13 h and still 0.31 at 26 h (Nakagaki 2004, Fig. 2, 3 foods in another arena). First ask if this is a fault: in the
    same paper about 50 colonies end between 1.0 and 3.4 times the shortest tree, and the colony of the figure is among the longest.
    A more exact solver thins the dish faster: tube cells at step 33,000 are 101.6 thousand with 16 iterations, 92.8 with 12 and 68.5 with 48 (1 seed, ADR 0151).
    The repair of point 1 below made this fault greater: at step 24,000 the dish has 71.7 thousand visible tube cells, before 85.5 (6 seeds, ADR 0152). Covered food (ADR 0153) gives some back: 72.5 to 81.9 thousand (3 seeds). The length of vein at 16.7 h is older than that.
  - A slower wall is no repair (study). With the rate 0.0003 the same course only takes longer, and the Maze keeps 6 to 12 loops. The organism needs a
    mechanism that holds the net from about 13 h on. Ideas: a flow that changes its direction and pattern, old walls that break down slower.
  - New food is joined within 0.1 to 1.2 h. The organism needs about 10 h for food that is far away. The pace of the smell (0.25 per step) is an
    invention, so do not tune it to hide the gap.
- [ ] Few seeds behind the scenes on Slime mold (ADR 0147). One seed each: seven cities. Two: Berlin. Three: Tokyo
      with light, Slime everywhere, Corn maze. With covered food (ADR 0153): one seed for Berlin,
      Germany and the USA, three for Tokyo, Food ring, Fleeing light, Shrinking plasmodium and the Corn maze, five for the Snail maze. The other cities did not run again.
- [ ] Not tried with the joined rules in the app: a Flow strength that fits every grid. The U-shaped trap of
      Reid et al. 2012 fails: before ADR 0143, 6 of 6 colonies came to the food over their slime (the organism 8 of 24).
- [x] WebGL2 moves the agents that share cells, and gel too thin to show costs no light (ADR 0142, 2026-12-30).
- [x] The gel, the glow and paper draw every line of agents while agents share cells (ADR 0145, 2027-01-01).
- [ ] Work of the graphics card gets lost now and then on the M3 Pro, seen twice on 2027-01-01. On WebGL2 the test "act from the next step on after a move of a slider" of
      `thick.gpu.test.ts` read an agent that had not moved, in 1 of 3 runs of the whole suite. About 780 repeats of it alone, in 4 browsers at once, passed. On WebGPU one run
      stopped after a second with "Agent ids are not a permutation (slot 1, id 0)", and the next one passed. The cause is open.
      On 2027-01-01 the browser closed in 2 of 24 research runs, without a message (Shrinking plasmodium and a Y-maze). Both passed when they ran again.
- [ ] The part `webgpu-rest-1` of the GPU tests took 20 of its 30 minutes on 2027-01-02, and it hit the limit once on a slow runner before two tests got cheaper (#260). The joined rules take about 58 ms per
      step on WebGPU with software graphics, whatever the size of the grid, and 3.5 ms on WebGL2. Find out why. A further split of the parts changes `ci.yml`, so it needs the owner's review.
- [ ] A sort every 16 steps on WebGL2 saves about 4 % more of a step of Living dish. It was measured only with two other
      changes that are not in the app (ADR 0142).
- [x] The choice of three models in the panel: Slime mold, Extended, Jones (ADR 0138, 2026-12-27).
- [x] The joined rules as the rules of the other scenes: 24 scenes moved, and each keeps its settings of before in `earlier` (ADR 0147,
      ADR 0149, 2027-01-01).
- [ ] The scenes that stay on their model for now (ADR 0147), each with the run on Slime mold that would decide:
  - Tokyo with light: the light turns away no clear share of the tubes (point 14). Seeds 111 to 113 to 46,800: fewer than 2 % of the tube cells on lit ground.
  - Three strains, Two strains, Rival networks and Tokyo, two networks: the nets lie on each other (point 4). Rival networks, seeds 111 to 113 to 24,000: at most
    5 % of the tube cells hold two strains, and each strain joins its foods.
  - Crown of veins: an even net without a trunk (1 seed). Seeds 111 to 113 to 12,000: more than half of the tips hang on one trunk.
  - Coarsening network: the net does not get coarser (point 7). Seeds 111 to 113 to 50,000 with `window.ts`: veins and junctions fall as in the paper.
  - Voronoi diagram: the net ignores the edges. 0.12 of it lies on them at step 12,000 (seed 111), the value of chance; on Jones 0.87. Each of the 7 dots
    stays free. First the strength of the repellent against the smell of the ring, then seeds 111 to 113.
  - Electrotaxis: the field moves nothing. The start fills the whole box, and at step 12,000 48.5 % of the agents stand on the side of the cathode (seed 111). First the
    start: a drop between the poles in place of a full box. If the colony still ignores the field, its effect on the agents is missing in the joined rules. Then seeds 111 to 113.
  - Japan: on 1,024 × 1,024 cells its land is too narrow. The tubes cover 80 % of it and melt into a sheet (ADR 0149). Seeds 111 to 113 on 1,536 × 1,536 to
    70,200: the tubes cover less than half of the land, and 95 % of the places are on one net. The larger grid needs 2.25 times the memory.
  - Stair light and the three other lamps: `research/light-circuits/final.ts` on twice the grid: no lamp wrong for good, 90 % right 600 steps after a switch.
  - Slime gate: nobody ran it on Slime mold. Slime mold has covered food now (ADR 0153), with 0.001 in place of the 0.0001 of the scene, but it also has the
    flow and the slime, which the scene runs without. Count the right answers over its truth table, 10 seeds each.
  - Transport network, Minimizing network, Turing spots, Turing stripes, Wound healing and the looks stay by the word of the owner.
- [x] Every scene has a full set of settings for every model, so Living dish on Jones is a net and not small grains (ADR 0144,
      2027-01-01).
- [ ] The research goes on, in this order (ADR 0119). First the Flow strength. We set 24 in the mazes and 90 in a dish of
      1,536 cells, where 24 is too weak. The mazes also hold at 48 (one seed each). Try one value from 48 to 90 in all
      scenes; if none holds, find a rule that follows the open ground. Second the trace of the grid in the outline: flat
      sides, and tubes that lie parallel on them. Third the middle of the dish, which empties at about step 3,500, with
      growth alone too. Then Tokyo. The Y-maze works since ADR 0134.
- [x] Growth and flow in shared cells as a stage of their own in the app: built as ADR 0133 (2026-12-26). Open from its
      list: the diamond of a colony in the open, and the Flow strength.
- [x] Closed by ADR 0138 (2026-12-27): the panel has three models, and the switch One agent per cell shows only under Extended.
      Before: name the setting by what an agent stands for (owner decision): a choice "What an agent stands for", a piece of
      area or an amount of plasm, in place of the switch One agent per cell. Texts and panel only; no stored value and
      no link changes (ADR 0115).
- [x] A notice when the app runs fewer agents than a scene asks for, on both backends (ADR 0124, 2026-12-24). WebGL2
      holds at most 4,194,304 agents and WebGPU 16,777,216. The grid stays as it is.
- [x] The scene Siege (ADR 0112, 2026-12-22): the owner made it in the app from Closed rim with four strains. Agents per
      cell 1 on 2,048 × 2,048 cells and Deposit 10 in place of his 4 agents per cell, so that it runs on WebGL2 too.
- [ ] The owner's word on Siege: 1 agent per cell on both backends (grainier red tubes, fewer closed red loops), or his
      run with 16.8 million agents on WebGPU only.
- [ ] Siege holds its lattice only in Chromium with a memory hint of 8 GB; in Firefox, Safari and with less memory its
      dish is smaller on every screen (ADR 0112).
- [x] A run without the look ahead (the heads and the sharp edge go, so the setting stays), and WebGL2 against WebGPU over
      a whole run: equal byte for byte (ADR 0108, 2026-12-21).
- [x] Looks that keep the detail of shared cells: Balance strains, Gel depth and Clear thin gel, display only (ADR
      0113, 2026-12-22). Closed rim, Siege, Dot grid and Dunes set them. Detail from agents was tried and dropped: it
      drew an afterimage of tubes that had moved.
- [x] Fine traces and Light and shade, display only (ADR 0116, 2026-12-23): the thin lines in the holes of Closed rim
      show as lines and not as balls, and its tubes look round. Only Closed rim sets them.
- [ ] The owner's word on the pictures of ADR 0116.
- [ ] The owner's word on the looks of ADR 0113, also whether Siege opens in the gel now that all its strains show (its
      fine lines flicker there at 960 steps per second).
- [x] The style Agents only with one agent per cell looked coarse: each agent is now a fine line of its last places with a
      dot, display only (ADR 0117, 2026-12-24).
- [x] The owner's word on the pictures of ADR 0117: "Sieht gut aus" ("looks good"), 2026-12-24, to the merged picture. The
      owner said nothing on the light apart: Wound and Stripes have about 0.4 of the mean light of before.
- [ ] Cyclones: the thin gel at the edges of its yellow strands shows dark brown patches of the ground. Clear thin
      gel takes the pale fringe away but fades the thin links, so the scene keeps the defaults (ADR 0113). Look at it
      with the owner.

## Where the joined model still misses the organism (2026-12-30)

The owner decided on 2026-12-30: the new rules are close enough, so they go into the app with these faults open. The numbers are those of the built rules
(ADR 0143, 2026-12-31), or it says "study". "Guess" marks a cause that nobody measured. A repair copies a mechanism of the organism. It is no tuned value for one scene.

**The owner's order**: first the performance (points 9 and 10), then the width of new arms (point 6), then the other points. The pace comes last (see "The pace of the slime
mold" above).

1. [x] **Tokyo and other nets between many foods kept too many tubes, because the solver is not exact** (ADR 0152, 2027-01-02).
   - Cause: after a change of the roles of the foods the flux is wrong for about 150 steps, and the wall of a tube read it. The wall now skips it.
   - Measured after ADR 0153, as times the shortest tree: Tokyo 1.83, 1.66 and 1.59, before ADR 0152 2.10 and 2.10 (organism 1.75 ± 0.30, Tero 2010), with a mean distance of 0.83 to 0.85 (0.85 ± 0.04) and a fault
     tolerance of 0.79 to 0.87 (0.80 ± 0.13). Berlin 2.03, Food ring 1.45 to 1.87, Steiner tree 1.6 to 1.8 times the Steiner tree, and Fleeing light 3.5 to 4.5 at step 24,000.
   - Open: the land of Tokyo has 0.29 of the true width, and nobody measured what that adds. The tubes of Food ring bend more than before; compare them with the organism.
2. [ ] **Foraging maze: the way is too long.**
   - Measured at step 30,000: 1.08 to 1.28 times the shortest way, 1.16 in the mean, 2 of 6 seeds within 1.10 (ADR 0153; before 1.32 in the mean, 8 seeds). Dead ends hold 0 to 0.20, 2 of 6 within 0.10.
   - Cause (guess): the search ends as soon as one arm has the food, and this arm need not be on the short way. Then no other way competes.
   - Repair: measure when each way reaches the food, and the flux in each. If the guess holds, let the other fronts go on until the signal of
     the joined food has run through the tubes to them.
3. [ ] **The Maze keeps loops.**
   - Measured at 13 h: 2 to 5 loops, length 1.32 to 2.18 times the shortest way, no dead ends (4 seeds, ADR 0153). About 6 of 19 real mazes kept a double way too.
   - Cause: the main way is thick, and thin side ways beside it carry just enough flux to live.
   - The settled flux of point 1 changes nothing here, because two foods never change their roles.
   - Repair: build the contest of veins: a vein lasts only if its resistance is below that of the net around it (Marbach 2023), so loops go one by one. Then count the share of runs with a second way over 20 seeds, and not only the dead ends.
4. [ ] **Nets of several strains lie on top of each other.**
   - Measured: in Two networks 9.9 % of the tube cells hold both strains at step 24,000 (1 seed; limit 5 %), and a thick clump stays at one rim. Study: three strains share about half at step 12,000.
   - Cause: the tube of one strain is no obstacle for another one. Real plasmodia that do not fuse turn away when they touch, and often before.
   - Repair: the prototype `apart` (a tube body of another strain is closed ground) brought the overlap of the trails to 0 and that of the
     bodies to 10 to 13 %. Build it, then test two drops: strangers turn away in 38 of 40 runs, one strain fuses in 38 of 40. Until then the scenes with several strains stay on their model.
5. [ ] **Shortest path keeps a curve that is a little too long.**
   - Measured: one tube in 5 of 5 runs at step 55,000, length 1.04 to 1.20 (ADR 0153; before 1.07 to 1.27). One of the five lies at the limit of 1.20. The exact flux does not repair it: 1.01, 1.18 and 1.25 with 48 iterations.
   - Cause: two ways compete, and the longer one can win when it is thicker at the start. One of five runs had a second way at step 40,000.
   - Repair: foods of the real size first (point 6): with foods of 10 mm the tube is 1.04 to 1.06 times the straight line in 3 of 3 runs. Then the contest of veins of point 3, which weighs resistance, so length counts in it. Then a run over 20 seeds.
6. [ ] **New arms in Shortest path are too thick.**
   - Measured: 0.73 to 0.88 mm at half height, the old limbs 0.61 to 0.73 (organism 0.3 to 0.7; 8 runs). The edge of the arm is still a little rough 10,000 steps after the food. In the dish the arms are right: 0.35 to 0.65 mm.
   - Cause: too much plasm in the tube. No plasm gets lost, and the foods hold little of it, so it stays in the few tubes that are left. Tested on 2027-01-01 with less plasm (Density and Capacity 1.2 and
     1.68 as today, then both 0.6, 0.3 and 0.12; seeds 122 to 125, a new food at step 40,000): at step 50,000 the new arm is 0.86, 0.70, 0.64 and 0.43 mm wide, with about 35, 14, 8 and 3 agents per tube cell.
   - The organism keeps almost all of its plasm on the foods, and the amount goes with their area and strength (Nakagaki et al. 2007, two papers; the one with the area we know only from its abstract). No source
     that we found gives a share in percent. Our foods are 1.6 mm wide. Foods of 4 mm with a layer of 0.2 to 0.3 mm would hold about 7 % of the plasm, and foods of 10 mm about 45 %.
   - The size of the foods is the likely cause. With foods of 20 mm on the rim the one tube is 0.35 mm wide in 3 of 3 runs, and a new arm too (only 1 of 3 arms was long enough to measure; before ADR 0153). But the net between round foods of 10 and 13 mm broke. Since ADR 0153 it holds. Measure the arm again.
   - Tried without a gain: a rule that stores plasm in a food by its area. The arm is as wide as without it and comes at half the speed, and the net breaks as before.
   - Repair: Shortest path and Steiner tree get larger foods at the rim of the dish, as in the photos of Nakagaki et al. 2004: blocks 10 to 12 mm wide or more, of which a corner or a side lies in the dish. With four foods (Fig. 7) they lie
     at the corners of a rectangle. The layouts `two-foods-10`, `rim-foods` and `four-foods-5` in `research/one-model/layouts.ts` have run, but none of them has that shape. Checks: two large foods leave fewer ways than two small ones, and a sheet empties into a food within 6 to 15 h (Akita et al. 2017).
   - Open beside it: new food on the empty side of the dish was never found in 36,000 steps (4 foods). Ask first what the organism does.
7. [ ] **A net without food does not get coarser** (Coarsening network, Slime everywhere). The app had this fault before.
   - Measured: 386 thousand tube cells at step 6,000, 386 thousand at step 24,000 and 383 thousand at step 50,000 (one seed). The number should fall.
   - Cause: without two foods no flux runs, so no tube wins and none starves.
   - Repair: the plasm streams by pressure from the contracting tubes, also without food. This stream feeds thick tubes and empties thin ones. It is also needed
     for Crown of veins, Electrotaxis, Voronoi diagram and the U-shaped trap of Reid 2012.
8. [ ] **Dead arms and lumps stand too long.**
   - Measured at the last step, tube cells with almost no flow that lie more than 6 cells from a tube with flow, over all tube cells: Living dish 0.42 to 0.43 at step 24,000 (3 seeds, ADR 0153; 0.30 to 0.44 in 6 seeds of ADR 0152, before that 0.41 to 0.53), Steiner tree 0.05 to 0.22 (before ADR 0152 0.33 and 0.53), Food ring 0.04 to 0.20,
     Shortest path, which has no arm, 0.01 to 0.07. "Almost no flow" is a flow memory below 0.05. Steiner tree and Food ring have no arm left that ends without a food; what counts there is a link of a loop. Three foods: 0.21 and 0.26 in the runs of ADR 0147, by a count of its own. Judge a repair by this number: all cells with almost no flow are 0.76 to 0.87, but most of them are the closed skin of a living tube. In Three foods thick arms without a food stood after 30 hours; not measured since ADR 0152. New food that
     is taken away after 20 minutes left a lump in 3 of 6 cases; the two that we followed were gone after 16,000 and 24,000 steps more.
   - Cause: a tube without flow starves by a clock of 4 hours that is the same for a thin and a thick tube, and its plasm then goes home slowly.
   - Repair: the plasm streams by pressure (point 7), so a contracting arm pushes its plasm out.
9. [ ] **WebGL2 misses 60 frames per second on Living dish**: a frame takes 20.7 ms at step 6,000 and 17.1 at step 18,000 (M3 Pro, ADR 0151), and it needs 16.7. WebGPU takes 13.4
       and 10.1 ms.
   - The step alone takes 16.6 and 14.2 ms. Before ADR 0150 and ADR 0151 it took about 22 at step 6,000.
   - Cause: the picture costs 3 to 4 ms more. The size of the canvas does not change that, so the time goes into the passes over the grid that
     prepare the gel. Nobody has measured them one by one.
   - Tried without a gain (ADR 0143, ADR 0150): the foods that smell found once per step, the roots of the edges stored beside the cell, and blocks at rest.
   - Repair: measure each pass of the picture. Then draw the picture only every second step on a slow device, or make the dearest pass cheaper. In reserve: no edges on bare ground saves 0.2 to
     0.5 ms of a step, but two runs had fewer living tubes.
10. [ ] **The new rules need more memory**: 184 bytes per cell and strain for the flow against 80, so the largest grid shrinks.
    - Repair: keep the smell only while a food is open (16 bytes), and store the flux only for blocks that hold a tube (96 bytes).
11. [ ] **Numbers that we invented**: 0.05 (a wall holds its plasm), 15 cells (a tube with an old wall looks less far; its 50 minutes have a source,
        Schenz 2018), 300 cells (reach of the smell), 0.25 (its pace), 0.3 (flux that a front takes), and the wall that only new arms have.
    - Repair: look for a measurement of each in the papers. Without one, test half and double the value: a rule whose value does not matter can lose it.
12. [ ] **A slow device gets no smaller grid in a scene with a lattice** (ADR 0026). 25 scenes on Slime mold are such now (ADR 0147, ADR 0149), also the Maze and the Foraging maze, which had none before. Proposal: in the joined model the check at the start may take the
        next smaller lattice of the same shape, as the memory does now (ADR 0143). A decision that ADR 0147 left open.

13. [ ] **The veins of Living dish are too straight and too few.**
    - Measured at step 30,000 (3 seeds): over 3 mm a vein is 1.013, 1.017 and 1.016 times as long as the straight line (organism 1.02 to 1.09). The net has 0.20, 0.22 and 0.23 mm of vein per mm²; the one colony that we
      measured had about 0.30 at that hour, in another arena.
    - Cause: not looked for.
    - Repair: find first at which step the veins get straight, and which rule pulls them.
14. [ ] **Tokyo with light crosses the light.** - Measured on Slime mold at step 46,800 (3 seeds each): 5.1, 3.5 and 5.3 % of the tube cells lie on lit ground, and 7.1, 5.3 and 4.2 % on the same ground without light. So the scene stays on Extended, which has about 1 %, by another count. Around the one
        lamp of Fleeing light no tube is left on lit ground (3 seeds). Lit means half brightness or more.
    - Cause: not looked for.
      - Repair: find first at which step the tubes come onto the lit ground, and whether the first sheet leaves them there. Then copy the organism: light costs its plasm, so a tube in the light should lose plasm and conduct less.

## Presets of single strains (ADR 0118)

- [x] Presets on each strain card and in Add strain, 10 for shared cells and 11 for one agent per cell; the buttons at the matrix keep the own weight,
      and Chase differs from Merge with two strains (2026-12-24, `research/strains/`).
- [ ] The owner's word: Sponge is the weakest, and beside a net Labyrinth, Islands and Whirls (one agent per cell) look
      much alike. Drop some?
- [ ] The owner's word on the presets, on the default relation Lodger, and on names and order in the list.
- [ ] Pictures in the list, in the color of the strain: a name and a sentence alone say little.
- [ ] Search good sets of three and four presets, and test the presets on WebGL2 over long runs, with more seeds, and
      with food and light in shared cells.
- [ ] Later, if the owner likes the presets: a button for a random tested set, a way back from the last pick, and a
      short text under the relation that runs.
- [ ] More than four strains: four are enough for now (the owner, 2026-12-23). The plan lies in
      `research/strains/MORE-STRAINS.md`.

## Slime circuits (ADR 0121)

- [x] The scene Slime gate: OR and AND, with switches, outputs and a truth table (2026-12-24).
- [ ] A half adder. The one try with a third colony was right in 0 of 12 runs of row 01: the colony goes on to the last food
      ([NOTES.md](research/circuits/app/NOTES.md)). Next: keep that food out of the lane of y.
- [ ] A faster answer with both inputs on. x needs 3,000 to 8,000 steps to spread and find AND.
- [ ] An AND that needs both signals. Now AND means that OR is taken already.
- [ ] A gate that feeds the next one. An output is now a covered food, not a signal that a next gate can use.
- [ ] The plan of the paper with one strain. With both inputs on it is right in 65 % with the rules of the app and in 78 %
      with those of the paper, on the CPU ([RESULT.md](research/circuits/RESULT.md)).

### Circuits with light as the switch (ADR 0122, ADR 0132)

- [x] Stair light, Two votes of three, One plus one, Adds 0 to 3, with toggles, lamps and a table (2026-12-24).
- [x] The owner saw agents behind a lit switch. Now nothing gets through, and what is cut off starves (ADR 0132, 2026-12-26).
- [ ] A shorter wait after a rest: the slime must grow back through an empty channel, up to 570 steps in Adds 0 to 3.
- [ ] Supply reach with several strains and with many foods, counted over a whole scene.
- [ ] The full adder and three bits plus three bits. Both were right in every counted run, and their layouts exist
      ([circuits.ts](research/light-circuits/circuits.ts), [ladder.ts](research/light-circuits/ladder.ts)). They need an explanation and a picture with less text.
- [ ] A latch: a lamp that holds itself on. The app must then turn a light on when the lamp is on, and the text must say so.
- [ ] A lamp that switches the light of the next circuit, for a chain or a counter. The same step of the app.
- [ ] Own circuits: a person draws channels, a battery, lamps and switches, and the app reads them.
- [ ] A living counterpart. In the sources that we found, only heat has opened a tube between two places, not light.
- [ ] The rows of the four scenes again after a change of growth, light, the supply or the sensors
      (`bash research/switches/go.sh built`).

## The view Nebula (ADR 0120, ADR 0127)

- [x] The nebula in the app, with its explanation and with clouds (the owner asked for it, 2026-12-24).
- [x] The rules of Closed rim in 3D as a second kind of nebula (the owner asked for it, 2026-12-25).
- [ ] The owner's word on the growing net: its colors, its speed, and whether it is the right one to open first.
- [ ] The growing net on the owner's PC: does the volume of 384 cells run live with Full power?
- [ ] More dark room in the growing net after step 1,000, and in the dive around step 210 to 240.
- [ ] WebGL2: sums per pixel by blending of points, and the volume as slices of a 2D texture.
- [ ] A real phone: speed, heat and touch. So far only a phone screen in Chromium on a Mac.
- [ ] Tubes of the growing net look a little like soft plastic in a large window: 224 cells set the limit, not the pixels.
      An export should take 384 cells.
- [ ] Runs of more than 5 minutes, and more seeds than 21 and 42.
- [ ] The owner's word on the clouds: how bright, and how many folds.

## Films (ADR 0123)

- [x] Hide all controls, the card Video, and the export as MP4 (2026-12-24).
- [ ] One upload to YouTube by the owner: do the threads and the dark ground survive? Then fix the sizes and the rates.
- [ ] One export on the owner's PC (Windows, NVIDIA): does the encoder of Chrome take 3840 × 2160 at 60 pictures per second?
- [x] An export of the Nebula, both kinds, and 1440p for every film (ADR 0129, 2026-12-25).
- [ ] One film of the Nebula on the owner's PC: does the encoder take 4K, and how long does it take with 7.5 million agents?
- [x] Films of up to 12 hours, a time lapse and music (ADR 0140, 2026-12-30).
- [ ] The owner's word on the three kinds of tunes: Calm, Dark and Lively.
- [ ] One whole film of an hour: does the browser close a file of 20 GB or more, and does the memory stay level?
- [ ] A film of a scene goes on in a hidden tab, as one of the Nebula does. An hour of film needs the tab in front for hours.
- [ ] A frame in the shape of the film before the start. Until then an upright film from now shows less at the sides.
- [ ] The star web in 4K: its near threads look like sand. It needs more agents or wider points. Its films end at 1440p.
- [ ] Switches that turn during an export: a list of steps at which a switch turns. Until then flip first and choose From now.
- [ ] A log of the strokes of the user, so that an export can paint them again at the same steps.
- [ ] A real phone: does its recorder give a clean picture once the button Show controls went away?
- [ ] A camera that moves from one view to another in a film.
- [ ] A smoother automatic exposure. It moves in small steps every six pictures, on the page and in a film. In one film of
      Closed rim the largest step was 1.5 % of the light.
- [ ] Firefox and Safari: write to the private files of the page, then offer a download. It needs twice the room on the disk.
- [ ] A full disk loses the film, since the browser drops the file. The same way over private files could keep it.

## The show without end (ADR 0126)

- [x] Scenes one after another with `#show`, the slow camera, the address for OBS, and a fade for the export (2026-12-25).
- [ ] One stream by the owner with [the guide for OBS](docs/live-stream.md): 30 minutes, then a night, both Unlisted. Does the
      Browser source run WebGPU? How many Mbit/s do the fine threads need? Does the memory stay level?
- [x] The growing net of the Nebula as an entry, one turn of 65 s in each round (ADR 0130, 2026-12-25).
- [ ] The growing net in the show with Full power, on the owner's PC: it starts with 1.5 million agents and may go up to 7.5
      million, one size each round (ADR 0130). Does it get there, and does it keep 60 pictures per second?
- [ ] The fades of Three strains stutter on a shared graphics card (ADR 0130). Do they on a free one? If so, let the scene
      make fewer steps per second while it fades.
- [ ] A film that repeats with a crossfade, for scenes that look the same all the time. The first 2.5 s must wait on the disk.
- [ ] A real loss of the graphics device, by hand with `about:gpucrash`.
- [ ] The speeds and the steps of the program again on the owner's PC. Three strains can then run longer.
      Does it start too empty at step 60? On a slow computer a later step costs more time in the dark.

## Full power (ADR 0124)

- [x] The switch Full power, 3,840 cells in the list of grids, the scene Wide weave and Test this computer (2026-12-24).
- [ ] The numbers of the owner's PC (RTX 4080 Super): turn on Full power, press Test this computer, and send the text. It
      also says whether Chrome takes the right graphics card. Then choose which grids and scenes to name for that PC.
- [ ] More than 16.8 million agents, only if a picture asks for it. The number of an agent has 24 bits today.
- [ ] Nebula in 4K: first find the cause of its fine lines, which look like a comb.
- [ ] Wide weave on the graphics card of a PC, on a phone, and in Firefox and Safari.

## A better UI (ADR 0125)

- [x] The dialog Scenes with twelve pictures, Back to the last scene with its drawing, keys after a click, Style and Speed
      at the top of the panel, a line of help (2026-12-25).
- [x] The first two seconds of the start scene were three small dots (ADR 0125). Living dish is the start scene now, and it
      shows a colony after two seconds (ADR 0148, 2027-01-01).
- [ ] Agents of the tool Inoculate do not come back with Back: a notice says so (ADR 0125).
- [ ] The pictures of the dialog go stale when the look changes: run `research/look/scene-pictures.mjs` again.
- [ ] Back returns a new run, not the old one. The state of the agents would take up to 1 GB for each scene.
- [ ] A phone, a tablet and Safari: only emulated so far.

## From the papers read on 2026-11-15

Findings of three readers of the papers in `papers/` (untracked) and of later papers of Jones and colleagues; the free links and licences are in [docs/knowledge-base/papers.md](docs/knowledge-base/papers.md). Ordered by value. Check every value on its page before it goes into code.

- [x] An electrode tool and a scene Electrotaxis (Tsuda, Jones, Adamatzky and Mills 2011, arXiv 1204.1752), built on 2026-11-15 (ADR 0047): the tool Electrode paints a cathode or an anode into a byte of its own of each cell, with no more memory. A cathode releases +255 · Electrode strength per step and an anode −255, in Jones' one map in the Jones model, and in the food scent and the repellent in the extended model; an electrode is no food site of the flow. A link of version 4 holds the strokes. The scene Electrotaxis has the paper's values (1,500 agents in a vertical line, SA 22.5, RA 45, SO 5, deposit 5, Mean window 15, ±255) on a lattice, with positions and a decay of 0.01 that this app chose, because the paper gives none. Measured over 10 seeds on each backend: the colony moves toward the cathodes in 10 of 10 runs and never turns (the organism: 13 of 16, p. 4); with the poles swapped it goes the other way, and with the 3 × 3 mean or without the electrodes it stays. Since ADR 0058 the view holds the outlines of the poles in 4 B per cell: "no more memory" holds for the simulation
- [ ] The field of the scene Electrotaxis settles before the agents start (Tsuda et al. 2011, p. 10: 400 steps). The app has no phase without agents: the field and the agents start together (ADR 0047). Measured with the scent of an empty run copied in before the first step: the colony is then 16 to 18 cells farther at step 450 (66 to 73 cells of 100 against 50 to 53), and 640 to 785 agents stand at a cathode at step 800 against 420 to 539; the direction is the same. Needs: a setting for steps without agents at a reset, on both backends
- [ ] The scene of Fig. 12 of the same paper: two more current sources in the way of the colony, which split the front of the organism (p. 5, Fig. 6: the smaller front was gone after 16 hours). The Electrode tool can paint it; nobody measured it. Exact only with the oscillatory motor mode below
- [x] A Voronoi scene with repellents (Jones and Adamatzky 2015, arXiv 1503.06973, p. 7 and 8; ADR 0048, 2026-11-15): the scene Voronoi diagram, a Jones scene with the paper's values (SO 5, SA = RA = 60°, deposit 1, a 5 × 5 mean, growth and shrinkage every 3 steps), on 239 × 239 cells with the dish, the ring and the seven dots of Fig. 6a and 10. Measured at step 10,000 over 30 seeds on each backend (`research/voronoi/README.md`): 0.87 of the network's cells lie within 3 cells of a Voronoi edge (WebGL2 0.84; cells at random 0.12), and the network is the whole diagram in 26 of 30 runs (21 of 30). No brush with a hard edge: a smooth dab with a radius of 2.5 cells releases as much as the paper's 3 × 3 cells and gives the same numbers as hard dots. The sweep of the strength gives the hybrid of the paper at 0.025 to 0.15 and the diagram only at 0.5. The deflected path of Fig. 8 is measured and not a scene: 20.8, 34.0 and 50.2 cells with a strength of 0.5 against 16.5, 32.5 and 51 in the figure. The paper states no lattice, no strengths and no number of agents
- [ ] Jones' light rule as a second light mode (Jones and Adamatzky 2012, Bioinspir. Biomim. 7, p. 7): a sensor value that an agent samples on a lit cell is multiplied by a factor below 1. The paper's text says that the values of an agent in the lit region are multiplied; one factor on all three values changes no comparison of Fig. 1(b), so no heading. Its explanation on p. 7 to 8 needs the factor per sample: an agent at the edge reads the dark side as stronger. So the rule acts only at the edge of a lit area, as the repellent of this app does, and it does not answer the finding of ADR 0042 (read in the paper and in `agents.wgsl`, 2026-11-16, not measured; ADR 0050). Needs: one setting and a few lines in the agent pass of each backend. Scenes: a blob split and guided by light (Fig. 6 to 8), which also need the oscillatory motor mode below
- [ ] The oscillatory motor mode (Jones and Adamatzky 2012, p. 4; Tsuda et al. 2011, p. 8): a blocked agent keeps its heading and a private position that moves on along it, and it moves and deposits when the cell at that position is free; with the chance pID per step the private position resets. Jones names the random new heading of a blocked agent as the cause of the missing oscillation. Needs: one more position per agent, the setting pID (0 = today's rule), `docs/model.md` 7.5 and 7.6 on both backends. Scenes: an oscillating blob (Fig. 3: 9,380 agents, SA 90, RA 45, SO 15, pID 0.05 then 0.01) and a travelling fragment (Fig. 4: 900 agents, SO 9, pID 0.001). Risk: the parallel claims of ADR 0008 may change the waves; compare the domains with Fig. 3 first. The only way to `docs/fidelity.md` row 17 that follows a paper of Jones
- [ ] Food that is eaten (Jones and Adamatzky 2012, p. 7; Jones, "Exploiting environmental computation", p. 2; Voronoi paper, p. 10): a covered food cell loses a fixed amount of its food byte per step. Needs: a food field the step can write, one setting. Scenes: a spanning tree grown from one inoculation site (Exploiting environmental computation, Fig. 3; try Covered food first, which exists) and radial against dendritic growth on a rich background that runs out (Fig. 1 and 2). Gives `docs/fidelity.md` rows 18 and 19 a rule
- [ ] A France map scene as a check that no parameter was fitted to (Adamatzky, Allard, Jones and Armstrong 2017, Environ. Plan. B 44): 12 runs on a dish of 220 mm cut as France, 15 oat flakes, inoculated in Paris; all 15 reached by day 4 (p. 5 to 7); the frequency of each city link over the runs (p. 9) and the proximity graphs that the organism's graph holds (p. 13). Needs: the outline of mainland France (Natural Earth, public domain, or OSM under ODbL as the coast of Tokyo), our own city coordinates, the extended model with growth and the flow as in Tokyo; a Jones variant with a sheet on half of the land and slow or fast shrinkage (mean degree 2.12 against 2.75, p. 14 and 15; the rates are not published). The paper names 15 cities on p. 5 and 20 in a caption on p. 15
- [ ] A strength for each food and sources that change at a given step, and with them the scene Learning array (Whiting, Jones, Bull, Levin and Adamatzky 2016, Sci. Rep. 6, CC BY 4.0, p. 5 to 9): 8,000 agents, SA 60, RA 60, SO 9, deposit 5, a 5 × 5 mean with damping 0.9, a 5 × 5 array of point sources at 5 per step, a stimulus of 500 per step at two nodes from step 500 to 2,500, the occupancy per node as the measure. Today every food has the byte 255 and one global strength (`docs/model.md` 6). The lattice size is not in the text (read Fig. 6). A strength per food also answers the owner's question of 2026-11-15 about a scent per food
- [ ] A TSP scene (Jones and Adamatzky 2014, Natural Computing 13, arXiv 1303.4969): 200 × 200 cells, 20 nodes at least 25 cells apart, a node projects 1.275 into its 3 × 3 window and 0.01275 while an agent is in it, a 3 × 3 mean times 0.95, SO 7, SA = RA = 60, deposit 5, 10,000 to 15,000 agents inside the convex hull, agents outside the hull removed, growth every 5 (9 × 9, 1 to 10), shrinkage every 10 (9 × 9, 0 to 80), stop when every node has fewer than 15 agents in its 5 × 5 window (p. 8, 22 to 25). Result: tours 1.04 to 1.09 times the optimum, mean 1.07 (p. 1). Needs: a start layout inside a polygon, removal outside it, the stop test, a read-out of the tour. Note: the paper tests the 3 × 3 around the node centre for all 9 cells; `docs/model.md` 6.5 tests each food cell's own 3 × 3. The organism itself does not form a tour (p. 5)

## The closed rim of the owner's video (2026-12-21)

The owner showed a video of a simulation and wants its look: thick tubes, large holes, and filled fans that join to a
closed rim ([how-the-closed-rim-forms.md](research/front/how-the-closed-rim-forms.md)). The owner approved the rules
and the scene, and said to keep researching until the look is reached.

- [x] The study and the form of the rules (ADR 0108, 2026-12-21): six settings per strain for agents that share cells.
      No change of the rules of the growth front gave the look (40 changes in Crown of veins).
- [x] The rules in the app, on both backends (ADR 0109, 2026-12-21).
- [x] The scene Closed rim (ADR 0110, 2026-12-21), without slime: the slime that a colony leaves made the holes grey from
      step 4,000 on. What the look still misses stands in the section on ADR 0109.
- [x] The algorithm of 36 Points itself, from a disc (2026-12-22, [36-points-test.md](research/front/36-points-test.md)):
      no parameter set keeps a closed rim while its colony grows, so copying it would not give the look.
- [ ] The closed rim in a box or a dish. Two runs in a dish (Look ahead 4): at step 4,000 a tube lies along nearly the
      whole wall (ADR 0111). Not run: later steps, a Look ahead of 5, a box.
- [ ] A thin margin with many fine veins in the scenes with the rules of the growth front (point 6 of
      [models-from-the-web.md](docs/knowledge-base/models-from-the-web.md)): levers for parts of 1.1, 1.3, 1.6 and
      1.7 did not give it. Still to try: 1.1 with patches per lane that switch every 30 to 60 steps, the background
      term of 1.3, and 1.2, 1.4 and 1.5.

## Later (not in scope now)

- HDR canvas when supported (optional)
- A replay of 100,000 strokes whose kind changes with every stroke at one place takes 4.8 to 4.9 s on WebGL2 (0.10 s without outlines; on a busy host after the rebase 7.2 s against 0.11 to 0.12 s for PR 2 alone; ADR 0019): every stroke is a run of outlines of its own. Look again only if real edit lists do this
- Jenson-style contagion between strains; adaptive angles by the trail ("36 Points" idea, own parameters only, license note in knowledge base; sensors and steps by the trail are built, ADR 0109)
- MCPM steering (the oscillation of Jones 2012 is an item of "From the papers read on 2026-11-15")
- Tracer agent with path history (shuttle streaming, Jones Fig. 7); video recording
- A modelled back and forth of the plasm (shuttle streaming, `docs/fidelity.md`, 17): a pumping of the tubes that drives the flux, with waves along the network (Alim et al. 2013, PNAS 110: 13306, not yet read for this project; Kramar and Alim 2021), or the oscillation of Jones above. Today the model holds the mean flow (Tero et al. 2007), and the picture of the tubes swings its grains with one fixed period, in the picture alone (ADR 0034, second amendment of 2026-11-14). The owner asked to note it for later (2026-11-14) Test targets from the papers of 2026-11-15: a period of 60 to 200 s, 30 to 100 steps at 2 s per step (Whiting, de Lacy Costello and Adamatzky 2014, arXiv 1406.2021, p. 1, cited there); a frequency about 12 % higher within 10 min of a new oat flake (Table 1, p. 4); a phase that differs along the network, up to neighbours in anti-phase (Miranda, Adamatzky and Jones 2011, arXiv 1212.1203, p. 5)
- Coarsening network (ADR 0045, `research/coarsening/README.md`): why the app coarsens 1.6 to 1.7 times more slowly than the model of Baumgarten, Jones and Hauser 2015 at sensor distances 3 to 7 (likely the update of all agents at once, ADR 0008; a sequential update on the CPU reference would test it); the distributions of the lengths and widths of the veins (log-normal in the organism); the same runs on WebGL2; the extended model with the flow against the log-normal widths of the organism
- The swing of the grains in the picture of the tubes (ADR 0034) with a phase along each tube and a period from the local food scent, by the targets above: it would remove the one phase of the whole network (`docs/fidelity.md` row 17) without a model rule, and it may mislead, because it shows an oscillation that the model does not have (owner decision)
- Fronts of one culture meet without fusing at once: a vacant strip at 10 h, fused by 16 h (Jones and Adamatzky 2015, arXiv 1503.06973, p. 4); pieces fuse within 8 h (Tsuda et al. 2011, p. 5). The app's one strain and Jones' model merge at once (p. 9 of the same paper). It needs a contact inhibition that no paper specifies
- Sensor width > 1 and sensitivity threshold `sMin`
- After the scene Voronoi diagram (ADR 0048, `research/voronoi/README.md`): the hybrid graphs of Jones and Adamatzky 2015, Fig. 13 to 16 (planar shapes as repellents, 20 nodes with a band of agents each, circles), which need a start layout around shapes; the reading that a node weight of the paper is the app's Repellent strength, which no run tests, and with it the end of the range at 0.5 (the paper's largest weight is 0.7); a path scene whose repellent comes at a given step (Fig. 7 and 8: from a random start the network closes a loop around a repellent and does not bend around it); why about one run in five ends with a loop around one outer dot in place of two spokes, and whether the paper's update in random order changes that; the paper's Fig. 9 (a ring around one repellent against its strength), which fits a 3 × 3 mean and not the 5 × 5 that the paper calls typical
- The mean window (ADR 0046) in the extended model: it needs a rule for the window at walls, which are sinks there, and a formula for Scent reach with a window above 3 × 3 (ADR 0036). The scene Electrotaxis uses the window of 15 × 15 cells (ADR 0047), and the scene Voronoi diagram 5 × 5 (ADR 0048); the time of a step with a wide window is not measured sensing first.
- Custom domain `physarum.karstensiemer.de` (steps in `knowledge-base/github-pages.md`)
