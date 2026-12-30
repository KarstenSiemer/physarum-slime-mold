// The choice of the music on the cards that make a film (ADR 0140). Both cards share it.
import { Composer, decode, MOODS, Playlist, RATE, type MoodId, type Music, type Stereo } from './music';

export type MusicId = 'none' | MoodId | 'files';

/** A file of the user. The page keeps a copy: a film of an hour must not break because the file moved. */
export interface Track {
  readonly name: string;
  readonly data: Blob;
  readonly seconds: number;
}

/** How much of the music Listen plays, in seconds. */
export const SAMPLE = 30;

interface Choice {
  id: MusicId;
  /** The number of the tune that the app makes. */
  tune: number;
  tracks: Track[];
  /** The files are being read. */
  reading: boolean;
  /** Which files the browser cannot read. */
  said: string;
  /** Listen: it makes the sound, or plays it. */
  sounds: boolean;
}
export const music = $state<Choice>({ id: 'none', tune: 1, tracks: [], reading: false, said: '', sounds: false });

/** The music of the choice from its start; undefined without one. `read` gives the sound of a file. */
export function musicOf(read: (file: Blob) => Promise<Stereo> = decode): Music | undefined {
  const { id, tune, tracks } = music;
  if (id === 'none' || (id === 'files' && tracks.length === 0)) return undefined;
  return id === 'files'
    ? new Playlist(
        tracks.map(
          ({ data }) =>
            () =>
              read(data),
        ),
      )
    : new Composer(id, tune);
}

/** What the text for YouTube says of the music. The user knows the source of their own files, and the app does not. */
export const musicCredit = (): string[] =>
  music.id === 'none' || music.id === 'files'
    ? []
    : [`Music: made by the app, ${MOODS[music.id].label.toLowerCase()}, tune ${music.tune}`];

/** Takes the files that the browser can read, in their order, and says which it cannot. */
export async function takeFiles(files: readonly File[], read: (file: Blob) => Promise<Stereo> = decode) {
  if (files.length === 0 || music.reading) return;
  stopListening();
  music.reading = true;
  music.said = '';
  const [tracks, bad]: [Track[], string[]] = [[], []];
  try {
    for (const file of files)
      try {
        const data = new Blob([await file.arrayBuffer()]);
        const [left] = await read(data);
        if (left.length === 0) throw new Error('No sound in it.');
        tracks.push({ name: file.name, data, seconds: left.length / RATE });
      } catch (err) {
        console.warn(`No music from ${file.name}:`, err);
        bad.push(file.name);
      }
    // A choice of which nothing can be read does not take the last one away.
    if (tracks.length > 0) music.tracks = tracks;
    if (bad.length > 0) music.said = `The browser cannot read ${bad.join(', ')}.`;
  } finally {
    music.reading = false;
  }
}

let player: AudioContext | undefined;

export function stopListening() {
  music.sounds = false;
  void player?.close();
  player = undefined;
}

/** Plays the first seconds of the music. Call it in the task of a click: else the browser stays silent. */
export async function listen() {
  stopListening();
  const chosen = musicOf();
  if (!chosen) return;
  music.sounds = true;
  const mine = (player = new AudioContext({ sampleRate: RATE }));
  try {
    const [left, right] = await chosen.read(SAMPLE * RATE);
    if (player !== mine) return;
    const sound = mine.createBuffer(2, left.length, RATE);
    sound.getChannelData(0).set(left);
    sound.getChannelData(1).set(right);
    const [source, volume] = [mine.createBufferSource(), mine.createGain()];
    source.buffer = sound;
    source.connect(volume).connect(mine.destination);
    const start = mine.currentTime;
    volume.gain.setValueAtTime(1, start + SAMPLE - 2);
    volume.gain.linearRampToValueAtTime(0, start + SAMPLE);
    source.onended = () => {
      if (player === mine) stopListening();
    };
    source.start(start);
  } catch (err) {
    console.warn('No sound to listen to:', err);
    if (player === mine) stopListening();
  }
}
