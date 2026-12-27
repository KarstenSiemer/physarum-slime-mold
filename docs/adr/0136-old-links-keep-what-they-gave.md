# 0136: Old links keep what they gave, and a file proves it

- Status: accepted (an agent under the owner's delegation of 2026-11-12)
- Date: 2026-12-27
- Extends [ADR 0027](0027-jones-fidelity.md) (the revision of a scene's shapes) and
  [ADR 0050](0050-light-stops-growth.md) (the light of Tokyo with light).
- Extended by [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (2026-12-27): scenes keep earlier versions.

## Context

The owner decided on 2026-12-26 that one model comes behind every experiment. So many scenes get new settings. People have saved
links to the scenes of before. No test held such a link as fixed text: each test made its link with the code that it tests. Once the scenes
have changed, the code cannot make the old links any more.

## Decision

1. **`src/model/old-links.json` holds 101 links** and what each must give: settings, strains, scene, arena, shapes, strokes. One for each
   scene of today, 11 that a user changed, and 36 of older forms, made by the code of their day.
2. **The file only grows.** `node research/old-links/add.ts` adds a new scene, or a scene with new shapes. When a test fails, the code is
   wrong and not the file.
3. **`defaultSettings()` is frozen.** A link leaves out values that it shares with an older default, and takes them from there. A new
   default of the app must come from a scene.
4. **Tokyo with light gets the revision that it missed.** ADR 0050 took two lit cells of the coast away on 2026-11-16, without a new
   revision. Links of the days before then lost their foods, walls and light. The list of before is now revision 0, and that of
   today is revision 1. A link that names revision 0 can mean either, so the number of its shapes tells which.

## Consequences

- A scene keeps its id for ever, and never gets fewer strains or another arena under its old links. A test for each says what to do.
- 2,007 links, every scene at each of the 69 commits that touched `src/model/`, were opened once and compared by a script. Only
  Tokyo with light had lost something.
