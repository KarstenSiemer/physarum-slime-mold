# 0123: Films of the simulation: hidden controls and an export

- Status: accepted. The owner asked on 2026-12-24 for a way to make videos for YouTube, with the controls hidden, and
  for an export. An agent decided the rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0122](0122-slime-circuits-with-light-as-the-switch.md) (the layer of a circuit in a picture),
  [ADR 0121](0121-a-slime-gate-that-computes-by-growing.md) (the names over the gate),
  [ADR 0120](0120-the-view-nebula.md) (its sentence “Art, no simulation of a real nebula”) and
  [ADR 0104](0104-maps-of-cities-and-countries-and-the-real-rail-network.md) (the credit of the rails).
- Extended by [ADR 0124](0124-full-power-the-wide-weave-and-a-test-of-the-computer.md) (2026-12-24): with Full
  power, the button for a sharp grid offers 3,840 × 2,160.
- Extended by [ADR 0125](0125-a-choice-of-scenes-with-pictures.md) (2026-12-25): another scene sets the steps per picture again.
- Extended by [ADR 0126](0126-the-show-without-end.md) (2026-12-25): the show without end, and a fade for the export.
- Extended by [ADR 0129](0129-films-of-the-nebula.md) (2026-12-25): films of the Nebula, and 1440p for every film.
- Extended by [ADR 0138](0138-one-default-model-and-versions-of-a-scene.md) (2026-12-27): the text for YouTube reads the model and the group.
- Extended by [ADR 0140](0140-long-films-a-time-lapse-and-music.md) (2026-12-30): films of up to 12 hours, a time lapse and music.

## Context

- The key H left the names, the scene label and the pointer in the picture, a new window size lost the zoom, and a touch
  screen had no way back. The check at the start could lower the grid in the middle of a recording.
- A recorder of the screen drops pictures when the computer is busy. An export draws each picture and waits for it.
- The proof before the first line of the card, on an M3 Pro in headless Chromium: the scene Closed rim, 3,072 × 1,728
  cells, 6.4 million agents, 60 s at 3840 × 2160 and 60 pictures per second, 2 steps per picture. All 3,600 pictures
  were in the file. A mark drawn into each one showed 2 steps between all of them. It took 140 s. The file has 901 MB
  (120 Mb/s). The memory of the page rose to 510 MB in 45 s and stayed there.

## Options

1. **Only hide the controls**, and leave the film to a recorder. Little code, but an uneven film on a busy computer.
2. **`MediaRecorder` on the canvas.** Little code too, but it records in real time and drops pictures as well.
3. **WebCodecs with a writer of our own.** Exact steps, any speed of the computer. It needs an MP4 writer, about 200
   lines. A package for that would be a new dependency.

## Decision

Options 1 and 3.

1. **H hides everything but the picture**, in the app and in the Nebula, also by a button and on touch. H, Escape or the
   button Show controls brings all back. The pointer hides after 2 s of rest. On a touch screen the button Show controls
   goes after 3 s, and a tap brings it back for 3 s, so that a recording is clean. A stroke does not bring it back.
   Notices wait.
2. **The names go too**, unless the box Show names in the picture is on. The lamps, the light of a tube, the rails and
   the credit belong to the picture and stay. In the Nebula the sentence about art goes while the controls are hidden.
   It stays in the normal view.
3. **The credit shows with every map from OpenStreetMap**, on the page, in Save PNG, in a film and in the text for
   YouTube. The coast or the lakes of seven cities and of Tokyo come from there, not only the rails, and the license
   asks for the credit.
4. **The grid stays** from the first H or the first opening of the card on: the check at the start lowers it no more.
   The card offers the way back to a grid that was lowered before. Where the grid is soft in the film, one button starts
   a new run with a finer grid in the shape of the film, as fine as the graphics card holds.
5. **A new window size keeps the view**: its middle, and the cells along the short side. A view that nobody moved fits
   again.
6. **The card Video (key V)** shows the picture in a frame with the shape of the film. What lies in the frame is the
   film. Drag and wheel move the picture. The card and the keys 1 to 9 choose the tool for the time without controls.
   The film starts with the speed of the scene, and the frame runs as fast as the film will.
7. **The layers have one layout for every window.** The rails, the credit, the names and the lamps are laid out on a
   page whose long side has 1,280 pixels, and scaled to the frame and to the film. Before, a film of a small window had
   thick rails and a large credit. The credit has 1.1 % of the long side.
8. **Four sizes**, all with 60 pictures per second: 3840 × 2160 with 120 Mb/s, 1920 × 1080 and 1080 × 1920 with 40, and
   2160 × 2160 with 70. YouTube asks for less, but it encodes every film again, and fine threads need the rate. A calm
   scene needs less: 5 s of Closed rim had 30 MB of the 75 MB of its rate. The card says “at most”.
9. **The export** draws a picture, reads the layers, encodes, and goes on. It writes to the disk while it runs, so the
   memory does not grow with the film. The index has its place at the start of the file. A film from the beginning
   starts after its first steps: at step 0 no trail lies yet, and the film would open with an empty picture. The run
   rests from the click on, also while the browser asks for the file.
10. **No wrong picture goes into a film.** The export waits up to a minute for a part of the picture that is still being
    built, and ends with an error after that. When the graphics card runs out of memory, the engine starts a new run on
    a smaller grid: the film ends there, and the card says why.
11. **Circuits and the gate can be exported.** Their layers advance by the steps of the run and the time of the film,
    not by the clock. The drawing is the one of Save PNG. Switches rest during an export: flip first, then choose From
    now.
12. **The file says BT.709**, as YouTube asks. Chromium writes the curve of sRGB into the stream; the writer changes
    this one number, not the pixels.
13. **The text for YouTube claims no more than the app.** Where agents share cells, it says “made with a simulation
    inspired by the slime mold”. It names the source of the scene. It belongs to the saved film, not to what the card
    shows later.
14. **No WebM and no way without the dialog.** A browser without H.264 or without a place on the disk says so first on
    the card, and the card then holds only the recording of the screen.

## Consequences

- The passes of the engine did not change, and the scenes keep their bytes.
- **A full disk loses the film.** The browser drops the whole file after a failed write (measured with a small quota).
  The card warns before the export and says it after the loss. After a stop, an error of the encoder or of the graphics
  card, the film so far is kept.
- The tab must stay in front: a hidden page gets no pictures, so the export waits. The browser then lets the computer
  sleep; the page asks for the lock again when the tab shows.
- An address that changes during an export, such as by the button Back, counts after it.
- Another graphics card can round in another way, so the same seed can make another film there. Only one Mac was tested.
- A grid below about 3,000 cells looks soft in 4K. The card says so. It changes the grid only by a button, since another
  grid grows another network. A scene with a fixed grid stays soft.
- A tap that paints on a touch screen also brings the button Show controls into the picture for 3 s.
- Chrome and Edge on a computer can export. Firefox and Safari have no such dialog for a place on the disk.
- Tests run the loop with a made-up encoder, so they pass where Chromium has no H.264. The test of the real encoder says
  which way it ran.
- Not tested: a Windows PC with an NVIDIA card, a real upload, the real dialog, a real phone, and a film of three
  minutes.
