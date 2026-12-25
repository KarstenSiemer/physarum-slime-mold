# 0131: The agents of a cut go back into their own colony

- Status: accepted. The owner decided on 2026-12-25 that they go back into their own colony. An agent chose the rule and
  its values, under the owner's delegation of 2026-11-12.
- Date: 2026-12-25
- Extends [ADR 0023](0023-agent-tools.md) (the Cut tool) and [ADR 0038](0038-an-agent-under-a-painted-wall.md) (an agent
  under a painted wall). [ADR 0039](0039-the-cut-and-a-wall-kill-while-growth-runs.md) stays: while growth runs, the
  agents of a wound die.

## Context

Without growth, the Cut tool moved the agents of the wound to random points of the whole grid, and so did a wall painted
onto agents. Jones did the same (Jones 2010, Sec. 4.3), but his colony fills the arena. In Closed rim most of the grid is
empty. There the agents started new colonies, and one stroke destroyed the picture.

## Options

The study [research/cut](../../research/cut/README.md) compared six rules in Closed rim: one stroke of a second through
2.8 million agents.

| An agent of the wound goes                | Outside the colony | New colonies after 500 steps | Still in the wound |
| ----------------------------------------- | ------------------ | ---------------------------- | ------------------ |
| anywhere open (before)                    | 22.3 %             | 153                          | 0.3 %              |
| anywhere with plasm of its strain         | 0.3 %              | 0                            | 3.2 %              |
| next to another agent of its strain       | 0.5 %              | 0                            | 0.1 %              |
| straight to the edge of the wound         | 2.1 %              | 0                            | 0.6 %              |
| **near itself, onto plasm of its strain** | 2.0 %              | 0                            | 0.6 %              |
| nowhere, it dies (18 % of the agents)     | 0.6 %              | 0                            | 0.1 %              |

- With the second and the third rule a wounded colony loses agents to other colonies of its strain. The second does not
  empty the wound of a small colony. The third gives another result in each run on WebGPU.
- The fourth piles up a ridge and two spikes, and it has no answer for a wall.

## Decision

1. **The fifth rule, in the extended model without growth.** An agent of the wound draws points around itself. It takes the
   first one outside the wound whose cell is open and holds plasm of its strain. If it finds none, it moves as usual.
2. **The Jones model keeps the rule of the paper**: random points of the grid.
3. **Two squares**: 8 points up to 2 radii away, then 8 points up to 4 radii away. A radius below 8 cells counts as 8, so
   that a narrow cut still finds plasm. The first square keeps the agents near the wound, the second helps where the wound
   takes most of the colony.
4. **Plasm is the low level of the trail** of the strain (model.md 6.9). Both backends pack it already.
5. **Under a wall the square grows**: 16 cells to each side, and twice as many every 8 steps, up to 4 radii of the stroke, as
   far as a cut of that radius. So an agent takes the ground beside the wall first. A search of all sizes in one step
   took five times as long.
6. **After the widest square an agent looks 16 cells far again.** Under a wall over the whole colony the agents wait,
   alive, until the wall is erased where they are. The nearest open ground made 200 new colonies in one step.
7. **The model is read from a value that both backends have**, `P.model.z`, which is 1 in the Jones model. The plan of the study
   wanted a new one.

### Changed in the review of 2026-12-25

The first build doubled the square in every step until it covered the grid, and it stayed so wide. Two reviews found what
follows from that. Points 5 and 6 are the repair.

| Case                                                               | First build              | Now                |
| ------------------------------------------------------------------ | ------------------------ | ------------------ |
| A wall over one of two colonies of a strain, 370 cells apart       | 203 of 800 agents change | none               |
| A wall over the upper half of Closed rim: share of agents up there | from 49 % to 17 %        | from 49 % to 49 %  |
| A wall over all of Closed rim, one hole erased: still in place     | 759 of 2.8 million       | 2.6 of 2.8 million |

Without the limit of 4 radii a growth every 8 steps kept 42 % in the second case. The price: agents stay hidden under a wide
wall for up to about a second longer.

## Consequences

- **No scene changes without a tool and without a painted wall.** The digests of all scenes on both backends are equal to
  the version before: 106 runs of 500 steps, and 28 runs of 3,000 steps of the scenes with walls, food or starved cells.
- **The tests compare both backends with a CPU copy**, agent by agent (`src/engine/cut-reference.ts`), with a cut that
  moves, a narrow cut, a cut over everything, and a wall that is painted and erased. 32 new wrong rules (CB1 to CB32 in
  `research/flow/engine/mutate.ts`) each fail at least one test.
- **A step without a tool takes as long as before** (four rounds in turns, within 1 % in Closed rim and the maze). A step
  with a held cut in Closed rim is faster: 3.2 ms in place of 3.9 ms on WebGPU, 9.5 ms in place of 14.0 ms on WebGL2.
- **A cut can still break the network of the maze for good.** Then it starves. This was so before: 5 of 12 cut runs broke
  with the old rule, 6 of 12 with the new one (WebGPU, six seeds, one cut through all tubes and one through a
  single corridor). Twelve runs do not show whether the rules differ there.
- A cut or a wall can move an agent to another colony of its strain, when that one is nearer than 4 radii, or than 32 cells
  for a radius below 8. With a cut of radius 3 and a colony 26 cells away, 160 of 800 agents changed in 30 steps.
- A cut held over the whole young colony shows a black screen after about 3 seconds: the agents are alive, but the cut
  clears their trail. After about 9 seconds a ring as wide as the brush appears, and it grows on after the release. No agent is
  lost.
- Under a wide wall that covers a part of a colony a few agents can stay behind (5,021 of 1.2 million after 100 steps in the
  second case above). They come out when plasm grows near them or when the wall is erased.
