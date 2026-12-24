# Slime as a wire, light as the switch: uses, circuits and sources

Date: 2026-12-24. Web reading, and a check of the circuit plans without slime (part 4). No run of the engine
belongs to this page. More about gates of slime: `research/circuits/SOURCES.md`.

Marks: **[text]** read in the text of the paper today. **[page]** a summary tool read the web page for me; I did not see
the sentence myself. **[before]** taken from `research/circuits/SOURCES.md`. **[abstract]** only the abstract.
**[2nd]** read in another paper. **[own]** my own count or judgement.

## 1. What the living slime mold switched or drove

| Work                            | What was switched, and by what                                | How fast                            | How often right                                    | Mark                 |
| ------------------------------- | ------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------- | -------------------- |
| [Thermic switch][thermo] 2015   | A tube is a contact; a heater opens it                        | opens in 190 ± 9 s; cycle 40–60 min | means of 3 cycles; "reproducible", no rate         | [text]               |
| The same, a latch of two NANDs  | One bit is held; a real relay and an amplifier join the gates | set 240 ± 40 s, reset 385 ± 55 s    | all states but the forbidden one were shown        | [text]               |
| [Light gates][mayne] 2014       | NOT and NAND; a green LED keeps the tube away                 | NOT 1–4 days; leaves in 2–6 h       | 25 % of NOT never grew; no rate for NAND           | [page], [before]     |
| [Channel gates][tsuda] 2004     | AND, OR, NOT; food and mutual avoidance                       | 11–18 h                             | 69 %, 100 %, 83 %                                  | [2nd], [before]      |
| [Jones, Adamatzky][jones] 2010  | AND/OR gate and half adder, **simulation only**               | not in hours                        | 81/90 and 38/60                                    | [before]             |
| [Frequency gates][whiting] 2014 | Heat and food change the beat; a computer sets the threshold  | 20–30 min                           | OR 90 %, AND 77.8 %, NOT 91.7 %; adders calculated | [before]             |
| [Fluidic gates][fluid] 2014     | A touch stops the flow in one tube, another takes it          | flow back after 59 s (17–119 s)     | 12 experiments, no rate                            | [before]             |
| [Wires][wires] 2013             | A tube carries the current of an LED array                    | 24 h without a break                | 12 of 12                                           | [page], [before]     |
| The same, healing               | A cut of 1 to 2 mm closes by itself                           | 6–9 h                               | 12 experiments, no failure named                   | [page], [before]     |
| [Practical circuits][practical] | Low current LEDs at 9 V; an LCD with one tube per segment     | —                                   | "each segment was tested"; no rate                 | [text]               |
| [Robot][robot] 2006             | A star of slime moves six legs; light on a point is the input | not found                           | not found                                          | [page], press only   |
| [Touch sensor][touch] 2013      | A load gives a voltage pulse of 0.7 to 11 mV                  | pulse of 68 to 326 s                | 21 experiments; poor repeatability                 | [page]               |
| [Color sensor][color] 2013      | Red and blue change the beat; green and white look the same   | —                                   | no rate                                            | [abstract], snippets |
| Oscillator, memristor, PhyChip  | See `research/circuits/SOURCES.md` part 2                     |                                     | memristor disputed; no working chip found          | [before]             |

- **The lamp of 2013 was real.** Supply about 19 V, six white LEDs, 4.4 to 4.8 V on them and 11 to 13 µA through the
  tube. After 24 h the current was 3.9 µA. [page] The tube carries the current; the supply makes it.
- A resting tube of 20 mm has 2.27 ± 0.30 MΩ, a heated one about 9,450 MΩ. [text, thermic switch] So "tube" and "no
  tube" differ by a factor of about 4,000: a tube is a fair relay contact.
- Routing: a grain of salt pushed a wire away from one LED, an oat flake pulled it to another. [page, wires]

## 2. Light on the living slime

- **Blue light on a part of the body**, 470 nm, 150 to 250 W/m²: the lit part was empty after 71 min (SD 17, N = 12) in a
  straight body and 65 min (SD 18, N = 6) in a Y; slowest 108 min. It thins and pulls back. [text, [Chen and Alim 2023][chen]]
- **Weak LEDs**: 2 to 6 h to leave. [page, light gates]
- **A tube between two foods can stay in strong light.** Nakagaki et al. 2007 lit part of the dish with up to 95,000 lux.
  One main tube still joined both foods; its lit piece was only shorter. One food seems to lie in the light (my reading of the figure), so the tube had no dark way. About 10 experiments per strength. At 95,000 lux
  the measured "risk" was 2.14 by one measure and 1.62 by the other, against 1 in the dark. [text, [PRL 99, 068104][risk]]
- **It can cross weak light**: in a trap of dimmed blue light the search took about 1.5 h, then a few arms crossed.
  [page, [2506.12803][trap]] With 50 to 70 lux branches stopped, turned or, once, went in. [page, [0908.0850][steer]]
- **No way out**: about 5 h after light the body breaks into balls with about 8 nuclei each, for a time. [abstract, seen in a
  search result, [Kakiuchi 2001][frag]] In the light gates pieces sometimes went into a resting state. [page]
- **Colors: the sources disagree.** Hato 1976: blue (490 nm) and far red (720 nm) repel, red (650 nm) attracts; above a
  threshold more light changes nothing. [abstract, [Hato][hato]] Light gates 2014: green repels most, then red, yellow, blue. [page]
  The app should say "bright light", not a color.

**What this means for the idea [own].** "Light keeps a new tube away" is shown. "Light empties a lit part" is shown for a
part with free slime beside it. "Light cuts a tube in the middle between two foods" is **not** shown in anything that I read,
and Nakagaki speaks against it at up to 95,000 lux. In the app this is a rule of the model, not a copy of an experiment.
Heat did open such a tube, in about 3 minutes, and it closed again. An honest text: "Light stands for any switch that opens
a tube. With a living slime mold a heater did this."

## 3. Does relay logic of slime and light exist?

- **Nearest: slime as a heat relay** (Walter, Horsfield, Mayne, Ieropoulos, Adamatzky, [arXiv 1512.02483][thermo]). The tubes are
  heat switches. AND, NAND, AND into AND, NAND into NAND, and a latch were built. But the logic is done by a summing amplifier and
  a threshold, and an ordinary relay joins the gates. The tubes are not wired in a row and side by side as contacts.
- **Second: the light gates** ([arXiv 1403.3973][mayne]). A lamp decides if a tube closes a circuit. Its NAND is "a tube to Y
  or to Z", so two contacts side by side, each open while lit. The authors propose light between gates and did not build it.
- **Light with feedback of a computer**: Aono's group lights 64 lanes anew every 6 s and the branches grow and withdraw
  ([Zhu et al. 2018][tsp], search result only). It solves the travelling salesman problem, not a truth table.
- **Another medium**: light valves for chemical waves give OR and AND-NOT ([arXiv 1204.5345][bz], search result only).
- I found no switching network of slime tubes in the sense of Shannon, with light or without, and no adder of that kind, in
  four searches. This is no proof that none exists.
- The theory is old and fits exactly: contacts in a row, side by side, and bridges; [Shannon 1937][shannon] has the parity of n
  switches with 4(n − 1) contacts, a lock and a binary adder. [text, scan with errors]

## 4. The circuits, checked without slime [own]

A script ran each plan through all rows, looked for crossing lines and counted contacts. It is not kept: `circuits.test.ts` checks the plans that were built. All rows are right, and no lines cross.
A contact is one patch of light over a tube. `a` is lit, so broken, while the input is 0; `a'` is lit while it is 1.

| Circuit                           | Inputs | Contacts | Lamps | Rows | Note                                             |
| --------------------------------- | ------ | -------- | ----- | ---- | ------------------------------------------------ |
| Street lamp: on when it is dark   | 1      | 1        | 1     | 2    | not in the script; NOT                           |
| Two-hand press                    | 2      | 2        | 1     | 4    | AND, in a row                                    |
| Alarm of 3 doors                  | 3      | 3        | 1     | 8    | OR, side by side                                 |
| Stair light, 2 switches           | 2      | 4        | 1     | 4    | XOR, a ring; 4 is the least (all nets tried)     |
| Stair light, 3 switches           | 3      | 8        | 1     | 8    | the battery stands inside a ring                 |
| Two votes of three                | 3      | 5        | 1     | 8    | 5 is the least (all nets tried)                  |
| Half adder                        | 2      | 5        | 2     | 4    | stair light plus one tube; 5 is the least        |
| Full adder                        | 3      | 11       | 2     | 8    | least not known                                  |
| Two bits plus one bit (0 to 4)    | 3      | 10       | 3     | 8    | least not known                                  |
| Lock, code 1011, lamp for wrong   | 4      | 8        | 2     | 16   | 4 without the second lamp                        |
| a + b as a digit 0, 1, 2          | 2      | 8        | 7     | 4    | segments a, d, e are one lamp group; b always on |
| Crossroads, 2 roads, 3 lamps each | 2      | 6        | 6     | 4    | the red lamps are nodes; needs a clock           |
| Latch: set, reset, hold           | 2      | 3        | 1     | —    | the lamp must switch a light itself              |

- **The flat dish is no obstacle.** Light comes from above, so the switches need no wires. A formula built only of "in a row" and "side
  by side" never crosses itself, and one input may light many patches. So **every** truth table fits on the dish; the price
  is more patches. A plan with several lamps can hang separate nets on one battery.
- **Sneak paths.** A tube has no direction. A shared net can light a lamp backwards. The script catches it: it reads all lamps in all rows.
- **Between two rows** both senses of an input change at once. Breaking and growing take different times, so a lamp may flash or both
  green lamps of the crossroads may be on. Count the time, and read a lamp only after it is steady.
- **Slime grows along the whole ring**, also into dead ends. A tube with no food behind it may thin out in the model and has to grow
  again at the next switch. This is the main risk of the larger plans and needs runs.

Truth tables: stair light 0 1 1 0 (three: on for 1 or 3). Press 0 0 0 1. Doors: off only for 000. Votes: on for two or three.
Half adder: sum 0 1 1 0, carry 0 0 0 1. Full adder: sum on for 1 or 3, carry on for 2 or 3.

## 5. Ranking for the app [own]

1. **Stair light, two switches.** Everybody knows it, [the wiring][stairs] is the same ring, 4 patches, one lamp. Each click flips the lamp.
2. **Self-healing wire.** 1 contact, no table. The user cuts the tube, the lamp goes off, the slime grows together, it goes on. It is the
   one item with a living lamp and a living healing behind it (part 1). Best first step; it teaches the parts.
3. **Half adder with a digit** (5 contacts with two lamps, 8 with a digit). "1 + 1 = 2, counted by slime." The digit has a living
   cousin: the LCD with one tube per segment.
4. **Two votes of three.** 5 contacts. [Used in satellites and in memory][votes]; show one broken sensor that is outvoted.
5. **Two-hand press.** 2 contacts. Both hands must be [on the buttons][press]; the press stops when one leaves. A picture of a press that moves is the
   lamp. The rule of 0.5 s between the hands is not in this circuit.
6. **Lock with a code.** 4 contacts, 8 with a red lamp. 16 rows make a small puzzle. It checks levers, not the order of keys.
7. **Alarm of several doors.** 3 contacts, very easy, but a real tube says "door open" late, so it is a poor alarm.
8. **Full adder**, or **two bits plus one bit** (11 or 10 contacts). The answer to "something more complex". Only after 1 and 3 work.
9. **Latch.** 3 contacts, but the lamp must darken its own hold patch. The app does that part, so the text must say it. The living latch
   needed a relay too.
10. **Crossroads light.** 6 contacts and a pretty picture, but it needs a clock, and slow tubes can show two greens for a while. A bad
    example for safety, a good one for "why real signals wait at all-red".

A seven-segment digit is not a circuit of its own here: it is the best **display** for number 3. A **street lamp** (1 contact, light by day =
lamp off) is the most natural use of a slime that flees light and is a good first click before number 1.

## 6. Feedback in the picture [own]

- Lamp: glow and a short "on" the moment the flood fill reaches it; color the joined tube from the battery, so that the user sees where it breaks.
- Show the row of the table that the switches select, and mark it when the steady lamp agrees with it.
- Say "growing" while a tube is on its way, so that a slow lamp does not look like a wrong one.

## 7. Not verified

- No access (HTTP 403, 503 or a check page): Tsuda 2004 and 2006/2007, `uwe-repository` files, `srep19948` and `srep23924`, PMC4738259, PMC6304117.
- Light strength and speed of the branches in Aono's chip; numbers of the robot; the rate of the color sensor.
- The light threshold of Hato 1976 (abstract without a number); the text of Kakiuchi 2001.
- The rule of 0.5 s for two-hand controls: maker pages in a search result, not the standard ISO 13851.
- Lines marked [page] come from a summary tool. Check the sentence before a number goes into the app or an ADR.

[thermo]: https://arxiv.org/abs/1512.02483
[mayne]: https://ar5iv.labs.arxiv.org/html/1403.3973
[tsuda]: https://eprints.soton.ac.uk/263377/
[jones]: https://arxiv.org/abs/1005.2303
[whiting]: https://arxiv.org/abs/1406.2021
[fluid]: https://www.db-thueringen.de/servlets/MCRFileNodeServlet/dbt_derivate_00043485/1-s2.0-S136970211400025X-main_pdfa.pdf
[wires]: https://ar5iv.labs.arxiv.org/html/1309.3583
[practical]: https://arxiv.org/abs/1511.07915
[robot]: https://www.electronicdesign.com/markets/robotics/article/21758403/food-seeking-organism-mobilizes-six-legged-robot
[touch]: https://ar5iv.labs.arxiv.org/html/1306.0258
[color]: https://arxiv.org/abs/1312.4139
[chen]: https://doi.org/10.1088/1478-3975/accef2
[risk]: https://eprints.lib.hokudai.ac.jp/repo/huscap/all/29728/PRL99-06.pdf
[trap]: https://arxiv.org/html/2506.12803v1
[steer]: https://ar5iv.labs.arxiv.org/html/0908.0850
[frag]: https://doi.org/10.1562/0031-8655(2001)073%3C0324:LIIFOT%3E2.0.CO;2
[hato]: https://www.jstage.jst.go.jp/article/csf1975/1/3/1_3_269/_article
[tsp]: https://doi.org/10.1098/rsos.180396
[bz]: https://arxiv.org/abs/1204.5345
[shannon]: https://fab.cba.mit.edu/classes/862.16/notes/computation/Shannon-1937.pdf
[stairs]: https://en.wikipedia.org/wiki/Multiway_switching
[votes]: https://en.wikipedia.org/wiki/Triple_modular_redundancy
[press]: https://www.osha.gov/etools/machine-guarding/presses/two-hand-controls
