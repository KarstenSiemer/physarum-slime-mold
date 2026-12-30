# 0139: Every box over the picture closes

- Status: accepted (the owner asked for it; the details by an agent under the owner's delegation of 2026-11-12)
- Date: 2026-12-30
- Extends [ADR 0009](0009-rendering-pipeline.md) (the legend of the scent view).

## Context

The owner reported on 2026-12-30 that boxes with information open over the picture and stay until a reload. He asked that each
one closes by itself after the time to read it, or by a cross.

The app had these boxes:

- The texts about the controls, up to about 50 words for a tool. They were `title` attributes: the browser draws them, and no
  page can close one. This is the likely source of the report. A box that hangs was not seen in a test, because a headless
  browser draws no `title`.
- The notices. They went after 7 s or more, but nobody could close one sooner.
- The legend of the scent, the line of help, the message of a failure and the line about the speed in Nebula. They had no cross.
- The line that the rail network did not load. It never went.

## Decision

1. **No `title` on an element.** A control has its text in `aria-description`, which a screen reader reads too (`tip()` in
   `src/ui/tip.ts`), and `src/ui/Tip.svelte` draws it. The text comes after 0.6 s. It goes when the pointer leaves, with a press, a key or the wheel,
   and after the time to read it: 0.3 s per word, and 4 s at least. It takes no clicks from the picture.
2. **A cross** on each notice, the legend of the scent, the line of help, the message of a failure and the line about the speed in
   Nebula. The notices still go by themselves.
3. The cross of the legend closes only the legend. The glow stays, and the switch Scent brings the legend back.
4. The rail network that does not load gives a notice.

## Consequences

- A new box over the picture needs a cross (`src/ui/Close.svelte`) or a time. `tests/e2e/popups.spec.ts` tests them.
- `glass.test.ts` fails on a `title` on an element.
- After a failure the run stays stopped, also when the user closed the message. Only a reload starts it again.
