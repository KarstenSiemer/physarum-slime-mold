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
3. **Two squares**: 8 points up to 2 radii away, then 8 points up to 4 radii away. The first keeps the agents near the
   wound, the second helps where the wound takes most of the colony.
4. **Plasm is the low level of the trail** of the strain (model.md 6.9). Both backends pack it already.
5. **Under a wall the square grows**, since the shader does not know how wide the wall is: 16 cells to each side, and twice as
   many in each step after the wall was painted. A search of all sizes in one step took five times as long.
6. **Under a wall over the whole colony the agents wait**, alive, until the wall is erased. The nearest open ground made 200
   new colonies in one step.
7. **The model is read from a value that both backends have**, `P.model.z`, which is 1 in the Jones model. The plan of the study
   wanted a new one.

## Consequences

- **No scene changes without a tool and without a painted wall.** The digests of all scenes on both backends are equal to
  the version before: 106 runs of 500 steps, and 28 runs of 3,000 steps of the scenes with walls, food or starved cells.
- **The tests compare both backends with a CPU copy**, agent by agent (`src/engine/cut-reference.ts`), with a cut that
  moves, a cut over everything, and a wall that is painted and erased. 19 new wrong rules (CB1 to CB19 in
  `research/flow/engine/mutate.ts`) each fail at least one test.
- **A step without a tool takes as long as before** (four rounds in turns, within 1 % in Closed rim and the maze). A step
  with a held cut in Closed rim is faster: 3.2 ms in place of 3.9 ms on WebGPU, 9.5 ms in place of 14.0 ms on WebGL2.
- **A cut can still break the network of the maze for good.** Then it starves. This was so before: 5 of 12 cut runs broke
  with the old rule, 6 of 12 with the new one (six seeds, one cut through all tubes and one through a single corridor).
  Twelve runs do not show whether the rules differ there.
- A cut that reaches two colonies of one strain can move an agent from one to the other, when the other is nearer than 4
  radii.
