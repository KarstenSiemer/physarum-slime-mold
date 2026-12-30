# 0125: A choice of scenes with pictures, Back, and keys that work after a click

- Status: accepted. The owner asked for the new UI after he saw its drawing. An agent decided the rest under the
  owner's delegation of 2026-11-12.
- Date: 2026-12-25
- Extends [ADR 0120](0120-the-view-nebula.md) (the history of the browser),
  [ADR 0021](0021-links-carry-food-light-and-walls.md) (the link in the address),
  [ADR 0123](0123-films-of-the-simulation.md) (a new scene while the card Video is open),
  [ADR 0118](0118-presets-of-single-strains.md) (the name of a preset) and
  [ADR 0104](0104-maps-of-cities-and-countries-and-the-real-rail-network.md) (the credit of the map of Paris).
- Extended by [ADR 0127](0127-the-growing-net-in-the-view-nebula.md) (2026-12-25): the picture of the Nebula shows its new kind.
- Extended by [ADR 0137](0137-the-scenes-in-groups-by-theme.md) (2026-12-27): the groups go by theme.

## Context

- The app has about 50 scenes, and only a list of names led to them. Nobody can see from a name what a scene looks like.
- After a click on the list, the keys stayed with the list. Space opened it again, and a letter picked another scene.
- Each scene replaced the address, so Back left the app. A drawing was lost with the next scene.
- Style and Speed, the two settings that people use most, stood far down in the panel.

## Options

For the choice of a scene:

1. **Pictures in the panel.** Always in sight, but 320 pixels wide: small pictures and a long way to the settings.
2. **A dialog over the page.** Room for large pictures and for every name at once. It covers the simulation while it is
   open.

For Back:

1. **Keep the state of the agents.** The same run comes back, for up to 1 GB of memory for each scene.
2. **Keep the settings and the drawing.** The run starts again. Small, and it lives with the page.

## Decision

Option 2 both times.

1. **The dialog Scenes** has twelve pictures and every scene by its name in its group. A button in the header, one in the
   panel and the key G open it. The pictures show one of each kind first: a start scene, shared cells, a circuit, a maze.
   Nebula has a picture too, and it opens its view. The scene on screen has a light frame and a label; the yellow frame
   is the one of the focus. A button of the header still works while the dialog is open: it closes the dialog and does its
   own work. On a phone a pick also closes the settings, which would cover the scene. The list Preset stays.
2. **The pictures** come from the app itself (`research/look/scene-pictures.mjs`): WebP, 600 × 350 pixels, 343 kB together. A
   unit test holds them below 500 kB. The browser loads them when the dialog opens for the first time.
3. **Back** returns the scene before, with its drawing, for the last 10 scenes. Only the page keeps them. After a reload
   the link in the address counts. The page can write only the address of the entry on top. So when a scene goes before its
   last stroke is in its address, the page keeps the newest link in `sessionStorage` until that entry is on top again. A
   scene that goes within 2 s and unchanged gets no entry, so the arrows in the list do not fill the history. Agents of
   the tool Inoculate belong to the run, not to the drawing: they do not come back. A notice says what comes back and what
   is gone.
4. **After a press of the mouse, the picture has the keys.** A person who uses the keyboard alone keeps the keys of each
   control: Tab or an arrow gives them back. Enter always presses the focused control. A letter without a shortcut does
   nothing in a closed list: it would pick another scene.
5. **Style and Speed** stand at the top of the panel. The chips of the scene card lie in About this scene.
6. **A line of help** under the scene name says how to begin, and at the start scene also what the picture is. It goes
   with the first stroke of a tool. To move the picture is no stroke: Move is the tool at the start. A circuit has
   switches and no line of help.
7. **Small faults** of the same review: two presets of a strain had the name Whirls, so the one with one agent per cell is
   now Turning pads. Two sentences of Learn and one of `docs/model.md` were out of date. A new scene with the card Video
   open now sets the steps per picture again.

## A close camera at the start: tried, not built

The start scene shows three dots for its first two seconds. We tried a camera that starts near the colonies and moves back
to the whole dish. We looked at nine pictures of the first 10 s for each camera; after 12 s all of them show the same. For
each picture we ran the engine to the step of its time, 120 steps for a second, so a busy computer does not count.

- 2.5 times as near until 2 s, back at 12 s: from 3 s to 8 s the colonies are larger. But the red colony grows under the
  settings, foods are cut at the edges, and the dish cannot be seen while the line of help says to draw in it.
- 3.5 times as near until 1.5 s, back at 9 s: the red and the yellow colony are cut until 4 s.
- Without it, three small branched colonies stand in the whole dish at 4 s, and three nets meet at 8 s.
- The first two seconds are dots with each camera. The first ten seconds were not clearly better, so the camera stays as it
  was.

## Consequences

- The pictures go stale when the look changes. Run the script again then.
- A new scene shows in the dialog by its name without more work. A new group needs a look at the columns.
- Back gives a new run of the scene, not the old one.
- A browser without the selector `:open` cannot say that a list is open. After a press of the mouse, letters do not search
  in an open list there.
- A phone, a tablet and Safari were only emulated.
