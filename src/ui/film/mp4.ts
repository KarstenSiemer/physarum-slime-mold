// A writer of MP4 files with one track of H.264 pictures and no sound (ADR 0123). The most pictures are known at the
// start, so the index (moov) gets its place before the pictures: the file is "fast start", as YouTube asks. Every write
// but the last one goes on at the end of the file, and only the sizes of the pictures stay in memory.

/** Where the file goes: the stream of a file that the user picked, or a stand-in of a test. */
export interface Sink {
  write(part: { type: 'write'; position: number; data: Uint8Array<ArrayBuffer> }): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

/** What the writer reads of an EncodedVideoChunk. */
export interface Chunk {
  readonly type: 'key' | 'delta';
  /** In µs. */
  readonly timestamp: number;
  readonly byteLength: number;
  copyTo(to: Uint8Array): void;
}

export interface Track {
  width: number;
  height: number;
  /** Pictures per second. */
  fps: number;
  /** The most pictures that will come. */
  pictures: number;
}

type Bytes = Uint8Array<ArrayBuffer>;

const text = new TextEncoder();
const u8 = (...n: number[]): Bytes => Uint8Array.from(n);
const u16 = (n: number) => u8(n >> 8, n);
const u32 = (n: number) => u8(n >>> 24, n >>> 16, n >>> 8, n);
const u64 = (n: number) => join(u32(Math.floor(n / 2 ** 32)), u32(n >>> 0));
const zero = (n: number): Bytes => new Uint8Array(n);

function join(...parts: Uint8Array[]): Bytes {
  const out = zero(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const box = (type: string, ...parts: Uint8Array[]) => {
  const body = join(...parts);
  return join(u32(body.length + 8), text.encode(type), body);
};
const full = (type: string, version: number, flags: number, ...parts: Uint8Array[]) =>
  box(type, u32((version << 24) | flags), ...parts);
const table = (values: readonly number[], number = u32) => join(...values.map(number));

/** The matrix of a picture that is not turned and not scaled. */
const UPRIGHT = join(u32(0x10000), zero(12), u32(0x10000), zero(12), u32(0x40000000));
/** The time of one picture, in units of the track: `fps` × TICKS units make a second. */
const TICKS = 1000;

/**
 * The record of an H.264 encoder (avcC) with the colors of BT.709, as YouTube asks. The canvas is sRGB, and Chromium
 * writes that into the sequence parameter set: primaries 1, curve 13, matrix 1. These three bytes lie somewhere
 * between the bits. The numbers of the pixels stay; a player that converts colors can show them slightly darker or
 * lighter than the page. A record without them stays as it is.
 */
export function asBt709(record: Uint8Array): Bytes {
  const out = Uint8Array.from(record);
  const [SRGB, CURVE] = [0x010d01, 0x0c00];
  const found: number[] = [];
  let bits = 0;
  for (let i = 0; i < out.length * 8; i++) {
    bits = ((bits << 1) | (((out[i >> 3] ?? 0) >> (7 - (i & 7))) & 1)) & 0xffffff;
    if (i >= 23 && bits === SRGB) found.push(i - 23);
  }
  const [start, other] = found;
  if (start === undefined || other !== undefined) return out;
  // 13 = 1 + 8 + 4: the two bits go.
  for (let k = 0; k < 24; k++)
    if ((CURVE >> (23 - k)) & 1) {
      const i = start + k;
      out[i >> 3] = (out[i >> 3] ?? 0) & ~(1 << (7 - (i & 7)));
    }
  return out;
}

/** The numbers of the colors in the file (ISO 23091-2). An encoder that says nothing gets BT.709. */
const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };

export class Mp4Writer {
  private readonly head = box('ftyp', text.encode('isom'), u32(512), text.encode('isomiso2avc1mp41'));
  /** Room for the index: up to 24 bytes for each picture, and 4 KB for the rest. */
  private readonly room: number;
  /** Where the box of the pictures starts, and where the next picture goes. */
  private readonly start: number;
  private at: number;
  private readonly sizes: number[] = [];
  private readonly offsets: number[] = [];
  /** The pictures that need no other one, counted from 1. */
  private readonly keys: number[] = [];
  /** The number of each picture in the film, in the order of the file: an encoder may turn the order over. */
  private readonly shown: number[] = [];
  private config: VideoDecoderConfig | undefined;

  constructor(
    private readonly sink: Sink,
    private readonly track: Track,
  ) {
    this.room = 4096 + 24 * track.pictures;
    this.start = this.head.length + this.room;
    this.at = this.start + 16; // a box with a size of 64 bits
  }

  /** The pictures in the file so far. */
  get pictures() {
    return this.sizes.length;
  }
  get bytes() {
    return this.at;
  }

  async add(chunk: Chunk, meta?: EncodedVideoChunkMetadata) {
    if (meta?.decoderConfig) this.config ??= meta.decoderConfig;
    const data = zero(chunk.byteLength);
    chunk.copyTo(data);
    await this.sink.write({ type: 'write', position: this.at, data });
    this.sizes.push(data.length);
    this.offsets.push(this.at);
    if (chunk.type === 'key') this.keys.push(this.sizes.length);
    this.shown.push(Math.round((chunk.timestamp * this.track.fps) / 1e6));
    this.at += data.length;
  }

  /** Writes the index and closes the file. Also for a film that ended early. Gives the size in bytes. */
  async finish(): Promise<number> {
    const moov = this.moov();
    const rest = this.room - moov.length;
    if (rest < 8) throw new Error('The index does not fit its room.');
    const mdat = join(u32(1), text.encode('mdat'), u64(this.at - this.start));
    const data = join(this.head, moov, u32(rest), text.encode('free'), zero(rest - 8), mdat);
    await this.sink.write({ type: 'write', position: 0, data });
    await this.sink.close();
    return this.at;
  }

  private moov(): Bytes {
    const { sizes, offsets, keys, shown, config } = this;
    const { width: w, height: h, fps } = this.track;
    if (!config?.description) throw new Error('The encoder did not describe its pictures.');
    const d = config.description;
    const record = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d);
    const c = config.colorSpace;
    const colors = [PRIMARIES[c?.primaries ?? ''] ?? 1, 1, PRIMARIES[c?.matrix ?? ''] ?? 1];
    const n = sizes.length;
    const [scale, time] = [fps * TICKS, n * TICKS];
    // Pictures that are stored after a later one: the track starts so many pictures late, and the edit takes that back.
    const late = shown.reduce((most, p, i) => Math.max(most, i - p), 0);
    const turned = shown.some((p, i) => p !== i);
    const order = turned
      ? [full('ctts', 0, 0, u32(n), ...shown.map((p, i) => join(u32(1), u32((p - i + late) * TICKS))))]
      : [];
    const edit = turned ? [box('edts', full('elst', 0, 0, u32(1), u32(time), u32(late * TICKS), u16(1), u16(0)))] : [];
    const entry = box(
      'avc1',
      join(zero(6), u16(1), zero(16), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32)),
      join(u16(24), u16(0xffff)),
      box('avcC', asBt709(record)),
      box('colr', text.encode('nclx'), ...colors.map(u16), u8(c?.fullRange ? 0x80 : 0)),
    );
    const samples = box(
      'stbl',
      full('stsd', 0, 0, u32(1), entry),
      full('stts', 0, 0, u32(1), u32(n), u32(TICKS)),
      ...order,
      full('stss', 0, 0, u32(keys.length), table(keys)),
      full('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)),
      full('stsz', 0, 0, u32(0), u32(n), table(sizes)),
      full('co64', 0, 0, u32(n), table(offsets, u64)),
    );
    const data = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    const media = box(
      'mdia',
      full('mdhd', 0, 0, zero(8), u32(scale), u32(time), u16(0x55c4), zero(2)), // language: undetermined
      full('hdlr', 0, 0, zero(4), text.encode('vide'), zero(12), text.encode('Video\0')),
      box('minf', full('vmhd', 0, 1, zero(8)), data, samples),
    );
    const size = join(u32(w * 0x10000), u32(h * 0x10000));
    return box(
      'moov',
      full('mvhd', 0, 0, zero(8), u32(scale), u32(time), u32(0x10000), u16(0x100), zero(10), UPRIGHT, zero(24), u32(2)),
      box('trak', full('tkhd', 0, 3, zero(8), u32(1), zero(4), u32(time), zero(16), UPRIGHT, size), ...edit, media),
    );
  }
}
