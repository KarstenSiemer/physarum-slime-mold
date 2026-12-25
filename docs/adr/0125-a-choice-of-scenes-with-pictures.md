# 0125: A choice of scenes with pictures, Back, and keys that work after a click

- Status: accepted. The owner asked for the new UI after he saw its drawing. An agent decided the rest under the
  owner's delegation of 2026-11-12.
- Date: 2026-12-25
- Extends [ADR 0120](0120-the-view-nebula.md) (the history of the browser),
  [ADR 0021](0021-links-carry-food-light-and-walls.md) (the link in the address),
  [ADR 0123](0123-films-of-the-simulation.md) (a new scene while the card Video is open),
  [ADR 0118](0118-presets-of-single-strains.md) (the name of a preset) and
  [ADR 0104](0104-maps-of-cities-and-countries-and-the-real-rail-network.md) (the credit of the map of Paris).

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
   Nebula has a picture too, and it opens its view. The list Preset stays.
2. **The pictures** come from the app itself (`research/look/scene-pictures.mjs`): WebP, 600 × 350 pixels, 401 kB together. A
   unit test holds them below 500 kB. The browser loads them when the dialog opens for the first time.
3. **Back** returns the scene before, with its drawing, for the last 10 scenes. Only the page keeps them. After a reload
   the link in the address counts. A scene that goes within 2 s and unchanged gets no entry, so the arrows in the list do
   not fill the history.
4. **After a press of the mouse, the picture has the keys.** A person who uses the keyboard alone keeps the keys of each
   control: Tab, an arrow or another key that is no shortcut gives them back. Enter always presses the focused control.
5. **Style and Speed** stand at the top of the panel. The chips of the scene card lie in About this scene.
6. **A line of help** under the scene name says how to begin. It goes with the first action on the picture.
7. **Small faults** of the same review: two presets of a strain had the name Whirls, so the one with one agent per cell is
   now Turning pads. Two sentences of Learn and one of `docs/model.md` were out of date. A new scene with the card Video
   open now sets the steps per picture again.

## A close camera at the start: tried, not built

The start scene shows three small dots for its first seconds. We tried a camera that starts near the colonies and moves
back to the whole dish, and looked at 14 pictures of the first 30 s for each: 2.5 times as near until 4 s and back at 24 s,
and 4 times as near until 3 s and back at 20 s. The computer was busy: it made 26 steps per second in place of 120.

- 2.5 times: the colonies are larger, but they lie near the edges of an empty picture. The dish cannot be seen, and foods
  are cut at the edges.
- 4 times: one colony is in the picture, the two others are cut.
- The cause is the slow growth of the first 200 steps, and no camera changes it. The first ten seconds were not clearly
  better, so the camera stays as it was.

## Consequences

- The pictures go stale when the look changes. Run the script again then.
- A new scene shows in the dialog by its name without more work. A new group needs a look at the columns.
- Back gives a new run of the scene, not the old one.
- A phone, a tablet and Safari were only emulated.
