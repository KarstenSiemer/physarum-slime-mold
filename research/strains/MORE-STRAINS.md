# More than four strains

**Decision of the owner, 2026-12-23: four strains are enough for now.** Nothing of this plan is built. It stays here for
later.

- Date: 2026-12-23. A plan, no decision yet. Nothing in `src/` changed.
- Question of the owner: we support only 4 strains. How hard are more, or an unlimited number?

## The answer on one page

- **Four is a choice, not a wall.** One texel of the trail has four numbers, and each strain has one of them. A sensor
  then reads all strains with one read (ADR 0006). Eight strains need a second texel per cell. No limit of a GPU
  stands against 8, and none against 12.
- **The price of 8** (estimated, not measured): a step takes about 1.3 to 1.75 times as long on WebGPU and 1.1 to 1.9
  times on WebGL2. The memory per cell goes from 102 to 166 B. Scenes with one to four strains pay nothing.
- **Unlimited is possible, but only if strains lose freedom.** With four scents that strains mix, 8 or 16 strains cost
  almost nothing. But then all strains share one decay, the table of attractions is not free, and the rules of Closed
  rim lose the trail that they read. That is wrong for presets of single strains.
- **The eye is the real limit.** In our pictures 8 strains read well and 16 are a colourful noise. Colours get close,
  and each strain gets few agents.
- **Recommendation: 8 real strains, each with a trail of its own**, built in layers, so that 12 stays possible. The
  flow in the tubes and the rules of the growth front stay at four strains.
- **First the presets of single strains, then this.** They work with four strains, and most of the owner's wish is
  there. More strains do not help a strain that breaks because it gets half of the agents.

## Where four is fixed

`four-places.ts` counts lines by patterns (`list` prints them). It can miss a line or count one that stays.

| Part              | Files | Lines | The largest                                              |
| ----------------- | ----- | ----- | -------------------------------------------------------- |
| WGSL              | 13    | 121   | `agents.wgsl` 36, `growth.wgsl` 31, `render.wgsl` 18     |
| GLSL              | 20    | 118   | `growth.frag` 26, `agents.frag` 18, `tubes.frag` 15      |
| engine TypeScript | 9     | 51    | `pack.ts` 18, `gl/sim.ts` 11, `exposure.ts` 8            |
| CPU references    | 3     | 21    | `growth-reference.ts` 12, `territory-reference.ts` 8     |
| model             | 4     | 39    | `params.ts` 20, `presets.ts` 12, `link.ts` 5             |
| UI                | 3     | 10    | `Matrix.svelte` 4, `state.svelte.ts` 4, `Panel.svelte` 2 |
| **all but tests** | 52    | 360   | about 55 of them only for the flow, the tubes, the front |
| tests             | 27    | 191   | `sim.gpu.test.ts` 38, `params.test.ts` 24                |

What the lines hold:

- **The number of the strain in an agent.** Two bits, `a.bits & 3u`, at 58 lines in both shader languages.
  WebGPU: the id fills bits 3 to 26 (`common.wgsl:48`), bits 27 to 31 are free. `agentId()` (`common.wgsl:64`) and
  `sim.ts:1531` take every bit above 2 as the id, so they need a mask. WebGL2 holds the bits as a float, exact to bit
  23; the highest in use is 16 (`growth.glsl:15`), so bits 17 to 23 are free. Three more bits give 32 strains.
- **The settings of a strain.** One lane of a `vec4` for each setting, and the table `attraction: array<vec4f, 4>`
  (`common.wgsl:5` to `41`, `common.glsl`, `pack.ts:234`). A uniform block has room for hundreds of strains.
- **The trail and its deposits.** One `rgba32float` texel (`diffuse.wgsl:39`), one `vec4u` of counts per cell
  (`agents.wgsl:472` and `565`), one blended point per agent on WebGL2 (`points.vert:51`; four panels without float
  blending, `:54`). The sensors use `dot(trail, attraction[s])`.
- **The count of living agents**: `tally: array<atomic<u32>, 4>` in `agents.wgsl:90`, `init.wgsl`, `growth.wgsl`.
- **The start**: `strainEnd`, `startEnd` as `vec4u`, and `while (s < 3u …)` (`init.wgsl:140`).
- **The picture**: four colours (`render.wgsl:20`), the sum `v.x + v.y + v.z + v.w`, the agents style
  (`render.wgsl:672`), the histogram of each strain (`histogram.wgsl:72`), the gains of Balance strains, the bloom.
- **The scent view**: up to four sensor spreads (`scent.ts:114`, `render.wgsl:31`).
- **The slime and the front**: four levels (`slimeLow`), four shares of young ground in the map of the front.
- **The flow**: a state for each strain. WebGPU has layers. WebGL2 has a sampler for each strain (`tools.glsl:61`). The
  territory has one bit per strain in a byte, so 8 fit. The sinks have fixed arrays (`array<vec4f, 8>`, 40 counts).
- **Links**: `sanitize()` cuts the list at four (`params.ts:1024`), `link.ts:226` and `:307` refuse more origins.
- **UI**: `MAX_STRAINS` in `addStrain()` and the panel, four colours in `PALETTE`, a table of number fields.

## Hard limits and choices

| Limit                                                 | Kind   | What it means                                                                                 |
| ----------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------- |
| A texel has 4 channels                                | hard   | a layer more for every 4 strains                                                              |
| WebGPU: 4 storage textures in a pass by default       | hard\* | trail and scent: 12 strains with single textures; an array texture counts as one, so no limit |
| WebGPU: 8 storage buffers; `settle` uses all          | hard\* | counts must stay in one buffer (they can)                                                     |
| WebGL2: at least 4 draw buffers                       | hard   | trail layers and scent in one pass: 12 strains, then a second pass                            |
| WebGL2: at least 16 textures in a pass                | hard   | the draw uses 14 (ADR 0099); an array texture counts as one                                   |
| Layers of an array texture: at least 256              | hard   | 1,024 strains; never reached                                                                  |
| Agents: 16.8 million on WebGPU, 4.2 million on WebGL2 | mixed  | 24 bits for the id; 2^22 is a choice (`gl/backend.ts:135`)                                    |
| Memory: 512 MiB if the browser does not say           | choice | `memoryBudget()`; at most 1 GiB                                                               |
| Two bits for the strain                               | choice | free bits exist on both backends                                                              |
| `MAX_STRAINS`                                         | choice |                                                                                               |

\* The default that every device has. The app asks for no more (`gpu.ts:25`).

## The ways

Memory at 1,536 × 1,536 cells, without agents. 1.2 agents per cell add 86 MiB on WebGPU and 146 MiB on WebGL2.
Today: 102 B per cell, 230 MiB. All other numbers are **estimated** from the sizes of the textures.

| Way                              | Strains | B per cell | MiB | Free table | Own decay | Old scenes           |
| -------------------------------- | ------- | ---------- | --- | ---------- | --------- | -------------------- |
| today                            | 4       | 102        | 230 | yes        | yes       |                      |
| A, B: a layer more per 4 strains | 8       | 166        | 374 | yes        | yes       | same bytes           |
|                                  | 12      | 214        | 482 | yes        | yes       | same bytes           |
|                                  | 16      | 262        | 590 | yes        | yes       | same bytes           |
| C: four scents, mixed            | any     | 102        | 230 | no, rank 4 | no        | same bytes           |
| C with a map of the colour       | any     | 134        | 302 | no, rank 4 | no        | same bytes           |
| D: three strains and the sum     | 9       | 214        | 482 | in part    | yes       | same with 4 or fewer |

A layer more holds: the trail twice (32 B) and the counts (16 B). From the fifth strain on there is also one picture
texture (16 B, below). A scene that moves first with two diffusion passes needs 16 B more per layer for its view.

Without a memory hint from the browser the fit allows 512 MiB. With 1.2 agents per cell on WebGPU, 8 strains need 460 MiB
and fit at 1,536 × 1,536. 12 need 568 MiB, so the grid falls to 1,024. On WebGL2 already 8 strains need 519 MiB and fall.

**The slime comes on top.** The extended model always holds the slime field, 15 B per cell or 34 MiB, also with a Slime life
time of 0 (`slimeModel()`, `slime.ts:63`, `sizing.ts:202`). With it, 4 strains need 349 MiB on WebGPU and 409 on WebGL2, and 8 need 494 and 553. So 8 still fit on WebGPU, with little room, and the numbers above hold only if the field goes away for more than
four strains.

**The agents are the tighter limit.** WebGL2 runs 4,194,304. On 1,536 × 1,536 cells that is 1.77 per cell, so 0.22 for each of
8 strains, and Closed rim needs about 0.8. Eight strains with the agents of their presets need a grid of about 768 × 768, or
presets that live on few agents. This is why the presets come first: they tell how many agents a good strain needs.

### A and B: a layer for every four strains

A (a second texture) and B (an array texture) are the same work. Take the array: one binding, one loop over the
layers, and 12 strains are then only a number. With four strains or fewer the lines of today stay in the source
(`//#if` of `variant.ts`), so old scenes keep their bytes. The layers appear with the fifth strain.

**A storage buffer in place of a texture is worse.** WebGL2 has none, and `settle` has no free binding.

**Speed.** ADR 0028 measured the passes of Three strains on 1,536 × 960 cells with 4.4 million agents (4.2 on WebGL2),
M3 Pro, two diffusion passes:

| Pass, ms per step   | WebGPU, 4 | WebGPU, 8 (estimated) | WebGL2, 4 | WebGL2, 8 (estimated) |
| ------------------- | --------- | --------------------- | --------- | --------------------- |
| agents and sensors  | 1.68      | 1.7 to 3.4            | 2.65      | 2.7 to 5.3            |
| deposit             | (above)   | (above)               | 6.84      | 6.8 to 13.7           |
| diffusion, 2 passes | 1.54      | 2.6                   | 2.06      | 3.4                   |
| the whole step      | 3.58      | 4.6 to 6.3            | 12.0      | 13.4 to 22.9          |

- The sensors read two texels each in place of one, 6 per agent in place of 3. The upper number doubles the whole pass.
- The diffusion moves 40 B per cell in place of 24. The scent does not double.
- The upper number of the WebGL2 deposit draws the points twice. Two targets in one draw should cost less.
- Closed rim takes 2.66 ms (WebGPU) and 7.85 ms (WebGL2) today (ADR 0111). With the same factors: 3.4 to 4.7 ms and
  8.8 to 15 ms.
- 16 strains: about 1.9 to 3.3 times the step of today on WebGPU.

**The picture stays as it is.** This saves most of the work in `render.wgsl` and `render.frag`. The renderer adds up
four amounts times four colours. For more strains one small pass per frame folds the trails T_s with the colours c_s
(linear, 0 to 1) into four amounts:

    red = Σ T_s · r_s / 3    green = Σ T_s · g_s / 3    blue = Σ T_s · b_s / 3    black = Σ T_s − red − green − blue

The renderer gets the four "colours" (3, 0, 0), (0, 3, 0), (0, 0, 3) and black. The sum is the whole trail, no amount is
below 0, and the colour is exact for any number of strains. The picture of the tubes already works like this: it is a
texture that the renderer draws in place of the trail (`sim.ts` `pictureTexture`). Balance strains goes into the fold. The
agents style needs the fold of the counts too. Glow, gel and paper use the channels only through the sum and the colours,
so they stay exact (read in `glow()`, `paper()`, `gel()` of `render.wgsl`). Two places do not and need a line for more
than four strains: the bloom takes its threshold from each channel (`bloom.wgsl`, `prefilter`), and a place without trail
takes the colour of strain A (`strainMix()`, `gel()`). The veins use the channels as strains too, but they need the flow,
which stays at four.

### C: strains and scents apart

The idea is better than it looks. A strain does not have to lay one scent. It can lay a **mix** of the four. Strain t
lays the vector `d_t`, strain s weighs with `w_s`, and s then feels `w_s · d_t` from t. Trails add up, so this is exactly
a model with a trail for every strain, but only for tables of rank 4 or less.

- **The rule "follow yourself, flee everyone else" fits, for any number of strains.** Give each strain a point on a
  sphere. `more-strains-cpu.ts` found such tables: with 8 strains each feels +1 from itself and −0.7 to −3.2 from the
  others, with 16 −0.7 to −7.5. So "strains with the same scent cannot tell each other apart" holds only without a mix.
- But not with one equal weight for all others. That table has full rank.
- **One decay for all strains.** The decay belongs to a scent. Siege needs two decays (0.09 and 0.9, ADR 0112), and
  Cyclones, Dunes and Dot grid also have other decays per strain. A preset of a strain must bring its decay.
- **Closed rim breaks.** Thick trail and Look ahead read the trail of the strain itself, and Crowd limit counts the
  agents of each strain. Four mixed scents hold neither.
- **The colour**: a map of its own that agents lay and that spreads with the trail, red, green, blue and the amount,
  32 B per cell. The colour is red, green and blue over the amount. It can be exact only because there is one decay.
  Without a map the scents could be the colours: then who looks alike likes each other. Nice, but the colour of a
  strain is then no free choice.
- Speed: as today for the sensors. WebGPU adds four numbers per agent in place of one. The map costs one more
  diffusion, about 0.5 to 1 ms (estimated).

C is good for a mode of its own, "a crowd of colonies" that differ only a little. It is no way to more real strains.

### D: own trail and the sum of all

A sensor reads one texel that holds three strains and the sum of all strains. Then one read is enough for any number of
strains: own trail, two free partners, and one weight for everybody else. It saves reads and costs a layer per three
strains: 8 strains need 3 layers in place of 2. It covers Rivals, Ignore and Merge, but not Chase in a ring of eight.
It is worth it only if the prototype shows that the reads are the bottleneck. A cheaper form keeps the layers of A and
reads the second one only for a strain that has a weight there.

### Not worth it: half floats

`rgba16float` would halve the memory. But a decay of 0.0001 rounds away (ADR 0005), so small decays stop working.

## What the eye gains

A small copy of the rules on the CPU: the settings of Three strains, 384 × 384 cells, 3 agents per cell, 400 steps, one
seed. The numbers are the share of the largest strain in squares of 8 × 8 cells. By chance alone it is above 1 / n.

| Run                                             | Share | By eye                                        |
| ----------------------------------------------- | ----- | --------------------------------------------- |
| 4 strains, each flees the others with 0.7       | 0.86  | clear lines                                   |
| 8 strains, the same                             | 0.57  | clear lines on a noisy ground                 |
| 8 strains, 0.3, all others together as with 4   | 0.58  | the same                                      |
| 8 strains, four mixed scents, −0.7 to −3.2      | 0.67  | the cleanest 8: broad bands beside each other |
| 16 strains, each flees the others with 0.7      | 0.10  | grey: no strain finds itself                  |
| 16 strains, 0.14, all others together as with 4 | 0.40  | single lines in a colourful noise             |
| 16 strains, four mixed scents, −0.7 to −7.5     | 0.37  | bands and grey fields of holes                |

- **A new finding for the button Rivals.** With 16 strains the weight −0.7 to everybody mixes them all. With more
  strains the weight must fall, about as 3 / (n − 1). With 8 both weights work.
- **Unequal weights look good.** A strain that flees some a little and others a lot makes ordered bands. This is worth a
  try with four strains too, as a button of the table. It is one run. It is no reason for way C: with a trail for each
  strain the table is free, so way A can hold the same weights. Weights end at −2 today, and this table has −3.2.
- **Colours.** The smallest distance between two colours that are light enough, at best (OKLab, greedy choice): 0.38
  with 4, 0.25 with 8, 0.20 with 12, 0.17 with 16. In thin mixed lines the eye needs more distance than on a map.
- **Agents.** With 8 strains each has an eighth. Rivals that split the ground keep their local density. Strains that
  share the ground do not. Closed rim has about 1.2 agents per cell. Eight times that on 1,536 × 1,536 cells is 22.6
  million, above the limit of both backends.

So 8 gives a real gain: two groups of four, or six rivals and two hunters. 16 gives almost none in this look. Large
separate colonies may carry 12.

## What stays at four

- **The flow in the tubes** and all that needs it: the picture of the tubes, the veins, the growth front with its
  territory, sinks and paid births. The flow costs 80 B per cell and strain (180 MiB at 1,536 × 1,536) and 12 ns per cell
  and strain. On the grid of 1,536 × 960 that is 18 ms a step for each strain (ADR 0031), so 144 ms for eight.
- The slime of the extended model, at first: four levels. It needs a decision, because it holds no strain at all and
  could take the largest share over the strains.
- The panel says it: with Flow in the tubes on, "Add strain" stops at four. With more than four, the switch is off.

## The plan

Each step is one pull request. A pass changes in WGSL and in GLSL together.

1. **A prototype that measures** (`research/strains/`, no change of `src/`). The passes `advance`, the deposit and the
   diffusion with 1, 2, 3 and 4 layers, by text changes of the shaders. Measure on a quiet machine, in turns: Three
   strains, Closed rim and Siege on both backends. Also the read of the second layer only where a weight needs it.
   Proposed gate: 8 strains take at most 1.75 times the step of 4 on WebGPU and at most 2 times on WebGL2, and Closed rim
   with 8 strains stays below 16 ms on WebGL2. If it fails, stop, or offer more strains on WebGPU only.
2. **The number of the strain behind one name.** `strainOf(a)` in both languages, the mask in `agentId()`, the settings
   of a strain as arrays. `MAX_STRAINS` stays 4. The digests of all scenes must be equal.
3. **The layers in the simulation.** Agents, start, deposit, counts, diffusion and the CPU reference for up to 8 strains;
   the memory in `sizing.ts`. The UI still stops at 4. Tests: the fifth to eighth strain against the reference, both
   backends, WebGL2 also without float blending. Wrong rules in `mutate.ts`.
4. **The picture.** The fold, the levels, Balance strains, the agents style, the scent view.
5. **One agent per cell.** The passes `claim` and `settle`, growth without the flow, Inoculate and Cut for 8.
6. **The app.** The limit is 8. Eight colours, a table that one can read with 8 rows, Rivals with the weight above, the
   stop at four with the flow. Links: a row keeps four weights while there are at most four strains, so old links and
   new links of old scenes keep their bytes. A build of before opens a link with 8 strains with the first four.
7. **Scenes** with 6 to 8 strains, from the strain presets, chosen by pictures.
8. **A decision on 12**, by the numbers of step 1 and by pictures. No plan for 16.

Size, estimated: steps 2 and 3 are the large ones, about 300 lines of source each with their tests. All steps together
touch about 50 files. The risk lies in WebGL2: the deposit is its slowest pass already.

## Open for the owner

- 8 real strains, or a mode with many simple colonies (way C)? Both are possible; they are two features.
- Is it fine that more than four strains have no flow in the tubes?

## How to repeat

    node --import ./research/flow/register.mjs research/strains/four-places.ts [list]
    node --import ./research/flow/register.mjs research/strains/more-strains-cpu.ts <folder> [own-8,mix-8] [steps]

The second one takes about a minute for 4 strains and several minutes for 16. Not measured here: any time on a GPU.
