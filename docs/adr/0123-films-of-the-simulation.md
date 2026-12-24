# 0123: Films of the simulation: hidden controls and an export

- Status: accepted. The owner asked on 2026-12-24 for a way to make videos for YouTube, with the controls hidden, and for
  an export. An agent decided the rest under the owner's delegation of 2026-11-12.
- Date: 2026-12-24
- Extends [ADR 0122](0122-slime-circuits-with-light-as-the-switch.md) (the layer of a circuit in a picture),
  [ADR 0121](0121-a-slime-gate-that-computes-by-growing.md) (the names over the gate),
  [ADR 0120](0120-the-view-nebula.md) (its sentence “Art, no simulation of a real nebula”) and
  [ADR 0104](0104-maps-of-cities-and-countries-and-the-real-rail-network.md) (the credit of the rails).

## Context

- The key H left the names, the scene label and the pointer in the picture, a new window size lost the zoom, and a touch
  screen had no way back. The check at the start could lower the grid in the middle of a recording.
- A recorder of the screen drops pictures when the computer is busy. An export draws each picture and waits for it.
- The proof before the first line of the card, on an M3 Pro in headless Chromium: the scene Closed rim, 3,072 × 1,728
  cells, 6.4 million agents, 60 s at 3840 × 2160 and 60 pictures per second, 2 steps per picture. All 3,600 pictures were
  in the file. A mark drawn into each one showed 2 steps between all of them. It took 140 s. The file has 901 MB
  (120 Mb/s). The memory of the page rose to 510 MB in 45 s and stayed there.

## Options

1. **Only hide the controls**, and leave the film to a recorder. Little code, but an uneven film on a busy computer.
2. **`MediaRecorder` on the canvas.** Little code too, but it records in real time and drops pictures as well.
3. **WebCodecs with a writer of our own.** Exact steps, any speed of the computer. It needs an MP4 writer, about 200 lines.
   A package for that would be a new dependency.

## Decision

Options 1 and 3.

1. **H hides everything but the picture**, in the app and in the Nebula, also by a button and on touch. H, Escape or the button
   Show controls brings all back. The pointer hides after 2 s of rest. Notices wait.
2. **The names go too**, unless the box Show names in the picture is on. The lamps, the light of a tube, the rails and their
   credit belong to the picture and stay: the license of the rails asks for the credit. In the Nebula the sentence about art goes while the
   controls are hidden. It stays in the normal view.
3. **The grid stays** from the first H or the first opening of the card on: the check at the start lowers it no more. The card offers
   the way back to a grid that was lowered before.
4. **A new window size keeps the view**: its middle, and the cells along the short side. A view that nobody moved fits again.
5. **The card Video (key V)** shows the picture in a frame with the shape of the film. What lies in the frame is the film. Tools rest;
   drag and wheel move the picture.
6. **Four sizes**, all with 60 pictures per second: 3840 × 2160 with 120 Mb/s, 1920 × 1080 and 1080 × 1920 with 40, and
   2160 × 2160 with 70. YouTube asks for less, but it encodes every film again, and fine threads need the rate.
7. **The export** draws a picture, reads the layers, encodes, and goes on. It writes to the disk while it runs, so the memory does
   not grow with the film. The index has its place at the start of the file. A film from the beginning starts after its first steps:
   at step 0 no trail lies yet, and the film would open with an empty picture.
8. **Circuits and the gate can be exported.** Their layers advance by the steps of the run and the time of the film, not by the
   clock. The drawing is the one of Save PNG. Switches rest during an export: flip first, then choose From now.
9. **The file says BT.709**, as YouTube asks. Chromium writes the curve of sRGB into the stream; the writer changes this one number, not
   the pixels.
10. **No WebM and no way without the dialog.** A browser without H.264 or without a place on the disk says so on the card and offers
    the recording of the screen.

## Consequences

- The passes of the engine did not change, and the scenes keep their bytes.
- **A full disk loses the film.** The browser drops the whole file after a failed write (measured with a small quota). The card
  says so. After a stop, an error of the encoder or of the graphics card, the film so far is kept.
- The tab must stay in front: a hidden page gets no pictures, so the export waits.
- Another graphics card can round in another way, so the same seed can make another film there. Only one Mac was tested.
- A grid below about 3,000 cells looks soft in 4K. The card says so; it does not change the grid, since another grid grows another
  network.
- Chrome and Edge on a computer can export. Firefox and Safari have no such dialog for a place on the disk.
- Tests run the loop with a made-up encoder, so they pass where Chromium has no H.264. The test of the real encoder says which way
  it ran.
- Not tested: a Windows PC with an NVIDIA card, a real upload, the real dialog, and a film of three minutes.
