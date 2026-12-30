// The music of a film (ADR 0140): one that the app makes itself, from a number, or the files of the user one after the other.
// Without Svelte and without the sound of the browser: a film reads the samples as it goes, and a test reads them too.

/** Samples per second: 800 for each picture of a film. */
export const RATE = 48_000;

/** The left and the right side, with the same number of samples. */
export type Stereo = readonly [left: Float32Array, right: Float32Array];

export interface Music {
  /** The next `n` samples. It never ends. */
  read(n: number): Promise<Stereo>;
}

/** What a kind of music is made of. */
interface Mood {
  readonly label: string;
  /** Seconds. */
  readonly beat: number;
  readonly beatsPerChord: number;
  /** The notes of the scale, in semitones over the root. */
  readonly scale: readonly number[];
  /** The steps of the scale that carry a chord. No diminished one is among them. */
  readonly chords: readonly number[];
  /** The lowest note of the chords (MIDI). */
  readonly low: number;
  /** The chance of a plucked note on each half beat, where the tune is busy. */
  readonly plucks: number;
  /** Harmonics of the long notes: more sound brighter. */
  readonly bright: number;
}

export const MOODS = {
  calm: {
    label: 'Calm',
    beat: 1,
    beatsPerChord: 8,
    scale: [0, 2, 4, 5, 7, 9, 11],
    chords: [0, 1, 2, 3, 4, 5],
    low: 53,
    plucks: 0.3,
    bright: 5,
  },
  dark: {
    label: 'Dark',
    beat: 1.25,
    beatsPerChord: 8,
    scale: [0, 2, 3, 5, 7, 8, 10],
    chords: [0, 2, 3, 4, 5, 6],
    low: 46,
    plucks: 0.12,
    bright: 7,
  },
  lively: {
    label: 'Lively',
    beat: 0.5,
    beatsPerChord: 8,
    scale: [0, 2, 3, 5, 7, 9, 10],
    chords: [0, 1, 2, 3, 4, 6],
    low: 55,
    plucks: 0.75,
    bright: 5,
  },
} as const satisfies Record<string, Mood>;
export type MoodId = keyof typeof MOODS;

/** Numbers from 0 to 1 that follow from a seed (mulberry32, public domain). */
function randomOf(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const TABLE = 4096;
/** One wave of a sound with `n` harmonics, each weaker than the one before. The first value stands at the end again. */
function waveOf(n: number): Float32Array {
  const wave = new Float32Array(TABLE + 1);
  for (let i = 0; i <= TABLE; i++)
    for (let k = 1; k <= n; k++) wave[i] = (wave[i] ?? 0) + Math.sin((2 * Math.PI * k * i) / TABLE) / k ** 2;
  return wave;
}

/** A note. Times in samples from the start of the tune. */
interface Note {
  readonly wave: Float32Array;
  /** Of the table, for each sample. */
  readonly pace: number;
  readonly left: number;
  readonly right: number;
  readonly from: number;
  readonly to: number;
  /** Samples of the rise and of the fall. A plucked note has no fall of its own: it dies away. */
  readonly rise: number;
  readonly fall: number;
  /** What is left of a plucked note after each sample. */
  readonly keep: number;
  phase: number;
  level: number;
}

/** The shares of the notes, of the bass and of the room in the sound. */
const [DRY, BASS, WET] = [0.62, 0.55, 0.13];

const smooth = (t: number) => (t >= 1 ? 1 : t <= 0 ? 0 : t * t * (3 - 2 * t));
const pitch = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A room: eight echoes that feed each other. Their lengths have no common divisor, so no tone stands out. */
class Room {
  private readonly lines = [1427, 1783, 2131, 2503, 2887, 3271, 3671, 4099].map((n) => new Float32Array(n));
  private readonly at = new Int32Array(8);
  private readonly low = new Float32Array(8);
  /** An echo keeps so much of itself that the sound is gone (-60 dB) after `seconds`. */
  private readonly keeps: Float32Array;
  left = 0;
  right = 0;

  constructor(seconds: number) {
    this.keeps = Float32Array.from(this.lines, (l) => 10 ** ((-3 * l.length) / (seconds * RATE)));
  }

  next(left: number, right: number) {
    const { lines, at, low, keeps } = this;
    let sum = 0;
    this.left = this.right = 0;
    for (let k = 0; k < 8; k++) {
      const heard = lines[k]?.[at[k] ?? 0] ?? 0;
      // High tones go first, as in a real room.
      const soft = (low[k] = (low[k] ?? 0) + 0.45 * (heard - (low[k] ?? 0)));
      sum += soft;
      if (k % 2 === 0) this.left += soft;
      else this.right += soft;
    }
    for (let k = 0; k < 8; k++) {
      const line = lines[k];
      if (!line) continue;
      const i = at[k] ?? 0;
      line[i] = (k % 2 === 0 ? left : right) + ((low[k] ?? 0) - sum / 4) * (keeps[k] ?? 0);
      at[k] = i + 1 === line.length ? 0 : i + 1;
    }
  }
}

/**
 * A tune of the app: long chords, a bass, and plucked notes with an echo. Another `tune` is another piece, and the same one
 * is the same piece in every film. It changes its chord, its key and how busy it is, and never comes to an end.
 */
export class Composer implements Music {
  private readonly mood: Mood;
  private readonly random: () => number;
  private readonly waves: Record<'pad' | 'bass' | 'pluck', Float32Array>;
  private notes: Note[] = [];
  /** Samples and half beats so far. */
  private at = 0;
  private half = 0;
  private readonly halfBeat: number;
  /** The key, in semitones, and the step of the scale of the chord. */
  private key: number;
  private chord = 0;
  private chords = 0;
  private tones: number[] = [];
  private readonly room = new Room(3.5);
  private readonly echo: readonly [Float32Array, Float32Array];

  constructor(mood: MoodId, tune: number) {
    this.mood = MOODS[mood];
    this.random = randomOf(Math.imul(tune, 0x9e3779b1) ^ (Object.keys(MOODS).indexOf(mood) + 1));
    this.waves = { pad: waveOf(this.mood.bright), bass: waveOf(2), pluck: waveOf(3) };
    this.halfBeat = Math.round((this.mood.beat / 2) * RATE);
    this.key = Math.floor(this.random() * 12) - 5;
    const length = 3 * this.halfBeat;
    this.echo = [new Float32Array(length), new Float32Array(length)];
  }

  /** A step of the scale, also beyond one octave, in semitones over the root. */
  private step(n: number) {
    const { scale } = this.mood;
    return (scale[n % scale.length] ?? 0) + 12 * Math.floor(n / scale.length);
  }

  private pick<T>(from: readonly T[]): T | undefined {
    return from[Math.floor(this.random() * from.length)];
  }

  /** `length` in seconds; `keep`: 1 for a note that is held. `side`: from -1 (left) to 1. */
  private play(
    wave: Float32Array,
    midi: number,
    level: number,
    side: number,
    length: number,
    rise: number,
    fall: number,
    die = 0,
  ) {
    this.notes.push({
      wave,
      pace: (pitch(midi) * TABLE) / RATE,
      left: level * Math.cos(((side + 1) * Math.PI) / 4),
      right: level * Math.sin(((side + 1) * Math.PI) / 4),
      from: this.at,
      to: this.at + Math.round(length * RATE),
      rise: rise * RATE,
      fall: fall * RATE,
      keep: die > 0 ? 10 ** (-3 / (die * RATE)) : 1,
      phase: this.random() * TABLE,
      level: 1,
    });
  }

  private startChord() {
    const { mood, waves } = this;
    // The first chord is the root. A key lasts eight chords; the next one shares all notes but one with it.
    if (this.chords > 0) this.chord = this.pick(mood.chords.filter((c) => c !== this.chord)) ?? 0;
    if (this.chords > 0 && this.chords % 8 === 0) {
      this.key += this.random() < 0.5 ? 5 : -5;
      if (this.key > 6) this.key -= 12;
      if (this.key < -5) this.key += 12;
      this.chord = 0;
    }
    this.chords++;
    const seconds = mood.beat * mood.beatsPerChord;
    // Every note lies in the octave over the lowest one: so the chords follow each other in small steps.
    this.tones = [0, 2, 4, 6].map((n) => {
      const over = this.key + this.step(this.chord + n);
      return mood.low + (((over % 12) + 12) % 12);
    });
    for (const [i, tone] of this.tones.entries())
      // Two notes a little apart, one at each side: they swell slowly.
      for (const way of [-1, 1])
        this.play(
          waves.pad,
          tone + 0.05 * way,
          i === 3 ? 0.05 : 0.08,
          0.7 * way,
          1.6 * seconds,
          0.5 * seconds,
          seconds,
        );
    const root = (((this.key + this.step(this.chord)) % 12) + 12) % 12;
    this.play(waves.bass, 36 + root, 0.17, 0, 1.25 * seconds, 0.15 * seconds, 0.6 * seconds);
  }

  private startHalfBeat() {
    const { mood } = this;
    if (this.half % (2 * mood.beatsPerChord) === 0) this.startChord();
    // It gets busy and quiet again within about two minutes, and starts quiet.
    const time = (this.half * mood.beat) / 2;
    const busy = 0.55 - 0.45 * Math.cos((2 * Math.PI * time) / 110);
    const [chance, side, which] = [this.random(), this.random(), this.random()];
    if (chance < mood.plucks * busy) {
      const tone = this.tones[Math.floor(which * this.tones.length)] ?? mood.low;
      const up = this.random() < 0.3 ? 24 : 12;
      this.play(this.waves.pluck, tone + up, up === 24 ? 0.07 : 0.11, 1.4 * side - 0.7, 3, 0.006, 0.3, 2.6);
    }
    this.half++;
  }

  read(n: number): Promise<Stereo> {
    const out: Stereo = [new Float32Array(n), new Float32Array(n)];
    for (let done = 0; done < n;) {
      if (this.at === this.half * this.halfBeat) this.startHalfBeat();
      const count = Math.min(n - done, this.half * this.halfBeat - this.at);
      this.render(out, done, count);
      done += count;
    }
    return Promise.resolve(out);
  }

  private render([left, right]: Stereo, first: number, count: number) {
    const [plucked, held, bass] = [
      [new Float32Array(count), new Float32Array(count)],
      [new Float32Array(count), new Float32Array(count)],
      [new Float32Array(count), new Float32Array(count)],
    ] as const;
    for (const note of this.notes)
      this.add(note, note.keep < 1 ? plucked : note.wave === this.waves.bass ? bass : held, count);
    this.at += count;
    this.notes = this.notes.filter((note) => note.to > this.at);

    const { room, echo } = this;
    const length = echo[0].length;
    for (let i = 0; i < count; i++) {
      const e = (this.at - count + i) % length;
      const [backL, backR] = [echo[0][e] ?? 0, echo[1][e] ?? 0];
      const [pl, pr] = [(plucked[0][i] ?? 0) + backL, (plucked[1][i] ?? 0) + backR];
      // Each echo comes from the other side, and weaker.
      echo[0][e] = 0.42 * pr;
      echo[1][e] = 0.42 * pl;
      const [l, r] = [(held[0][i] ?? 0) + pl, (held[1][i] ?? 0) + pr];
      // Not the bass: a room of a few echoes would answer some of its tones many times louder than others.
      room.next(l, r);
      // It never gets louder than 1, and a loud moment bends softly.
      left[first + i] = Math.tanh(DRY * l + BASS * (bass[0][i] ?? 0) + WET * room.left);
      right[first + i] = Math.tanh(DRY * r + BASS * (bass[1][i] ?? 0) + WET * room.right);
    }
  }

  private add(note: Note, [left, right]: Stereo, count: number) {
    const { wave, pace, rise, fall, from, to, keep } = note;
    const end = Math.min(count, to - this.at);
    for (let i = 0; i < end; i++) {
      const t = this.at + i;
      const k = Math.floor(note.phase);
      const a = wave[k] ?? 0;
      const v = (a + ((wave[k + 1] ?? 0) - a) * (note.phase - k)) * note.level * smooth((t - from) / rise);
      const now = v * smooth((to - t) / fall);
      left[i] = (left[i] ?? 0) + now * note.left;
      right[i] = (right[i] ?? 0) + now * note.right;
      note.phase += pace;
      if (note.phase >= TABLE) note.phase -= TABLE;
      note.level *= keep;
    }
  }
}

/** One file goes over into the next within so many samples: 2 s. */
export const OVERLAP = 2 * RATE;

/**
 * Files one after the other, and again from the first one. Only what sounds now lies in the memory: a file is read when the one
 * before it comes to its end.
 */
export class Playlist implements Music {
  private now: Stereo | undefined;
  private next: Stereo | undefined;
  private at = 0;
  private file = 0;
  /** The samples in which the two files sound together. */
  private both = 0;

  constructor(private readonly files: readonly (() => Promise<Stereo>)[]) {}

  private async load(): Promise<Stereo> {
    const read = this.files[this.file % this.files.length];
    if (!read) throw new Error('No music.');
    // One file alone goes over into itself.
    if (this.files.length === 1 && this.now) return this.now;
    this.file++;
    const sound = await read();
    if (sound[0].length === 0) throw new Error('A file of the music is empty.');
    return sound;
  }

  async read(n: number): Promise<Stereo> {
    const out: Stereo = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) {
      this.now ??= await this.load();
      const left = this.now[0].length - this.at;
      if (left <= OVERLAP && !this.next) {
        this.next = await this.load();
        this.both = Math.min(left, Math.floor(this.next[0].length / 2), Math.floor(this.now[0].length / 2));
      }
      if (left <= 0 && this.next) {
        [this.now, this.next, this.at] = [this.next, undefined, this.both];
        // The next file can be short too.
        i--;
        continue;
      }
      const t = this.next && left <= this.both ? 1 - left / this.both : 0;
      for (const side of [0, 1] as const) {
        const a = this.now[side][this.at] ?? 0;
        const b = t > 0 ? (this.next?.[side][this.both - left] ?? 0) : 0;
        // Both together stay as loud as one alone.
        out[side][i] = t > 0 ? a * Math.cos((t * Math.PI) / 2) + b * Math.sin((t * Math.PI) / 2) : a;
      }
      this.at++;
    }
    return out;
  }
}

/** The sound of a file, at the rate of a film. A file with one side sounds on both. It throws for a file without sound. */
export async function decode(file: Blob): Promise<Stereo> {
  const sound = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer());
  return [sound.getChannelData(0), sound.getChannelData(Math.min(1, sound.numberOfChannels - 1))];
}
