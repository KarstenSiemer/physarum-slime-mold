# 0140: Long films, a time lapse and music

- Status: accepted. The owner asked on 2026-12-30 for films of any length (“an hour is fine”), for a time lapse of twice or
  three times the speed, and for music, made by the app or added later. An agent decided the rest under the owner's
  delegation of 2026-11-12. The owner has not heard the music yet.
- Date: 2026-12-30
- Extends [ADR 0123](0123-films-of-the-simulation.md) (the export: its length, its steps per picture, its file) and
  [ADR 0129](0129-films-of-the-nebula.md) (the card of the Nebula, which shares these parts).

**In short.** A film lasts from 5 seconds to 12 hours. The card asks for its speed in times of the scene, up to 60 ×. A film
can have music: a tune that the app makes from a number, or files of the user.

## Context

- The card stopped at 180 seconds. A higher limit alone would have lost the film: with 216,000 pictures (one hour) the writer
  of the index failed at the end, since it gave every number to one call as an argument (`RangeError`, tried on 2026-12-30).
- “Steps per picture” from 1 to 8 was the time lapse already, but the owner did not see that. The fastest scene has 960 steps
  per second, so it needs 16 steps per picture. Its films ran at half of its speed.
- The file had no sound.

## Options for the music

1. **Only a hint how to add it later.** No code, but one more program for each film.
2. **Music from a library.** Each piece has a license, needs a credit, and makes the page larger. YouTube can still claim it.
3. **Files of the user.** Little code. The user answers for the rights.
4. **A small synthesizer.** The app makes the music from a number. Nobody else owns it, and it lasts as long as the film.

## Decision

Options 3 and 4.

1. **Length** in minutes and seconds, up to 12 hours: YouTube takes no longer film. The index is now one buffer.
2. **Speed** in place of steps per picture, from 0.5 × to 60 × of the scene. Each choice is a whole number of steps, so the film
   stays even, and the text names both numbers. A film has at most 240 steps per picture. The growing net of the Nebula gets
   3 ×, 4 ×, 6 × and 8 × for a film.
3. **Three kinds of tunes**: Calm, Dark and Lively. Long chords, a bass, and plucked notes with an echo and a room
   (`src/ui/film/music.ts`). The same number gives the same tune in every film. The chord, the key and the number of plucked
   notes change, so an hour does not repeat.
4. **Own files** play one after the other with 2 s in common, and begin again. The page keeps a copy, so a film does not break
   when a file moves. Only the files that sound lie in the memory as samples.
5. **AAC with 192 kb/s**, two sides, 48,000 samples per second. Each picture has exactly 800 samples. Every player takes AAC.
   A browser without an encoder for it says so, and its films have no music.
6. **The music goes out at the end** in the time of the fade (2.5 s), also without a fade of the picture. It comes in slowly only with
   the fade “Out of black and into black”. A film that a person stops ends without the fade.
7. **Listen** plays the first 30 s before the export.
8. **An error of the music ends the film** and keeps it so far, as an error of the pictures does.
9. **The text for YouTube** names a tune of the app. For own files it says nothing: the app does not know their source.

## Consequences

- A film without music has the same bytes in its index as before.
- **A real film** from Google Chrome on an M3 Pro has a track of H.264 and a track of AAC with the same length, and `ffmpeg` reads
  both without an error. This was a short film that was stopped after 1.5 s.
- The tunes are even: the loudness of the first minute is -18 to -20 LUFS, and no sample passes 0.5. In the first version the room
  answered some tones of the bass much louder than others, so the bass now stays out of it.
- The music costs about 0.5 s of work for each minute of film.
- **A long film needs time and room.** An hour in 4K has up to 54 GB. By the proof of ADR 0123 (60 s in 140 s) it takes more than two
  hours, and a time lapse takes longer. The tab must stay in front, and a full disk still loses the film.
- A file with an hour of music takes about 1.4 GB of memory while it plays.
- An encoder of AAC starts with some silence (up to about 45 ms), so the music comes that much late. Nothing in it follows the
  picture.
- Not tested: a whole film of an hour, the encoder of Windows, and how YouTube treats the tunes.
