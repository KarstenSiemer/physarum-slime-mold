// The writer of MP4 files (ADR 0123), with made-up pictures: a test reads the boxes of the file again.
import { describe, expect, it } from 'vitest';
import { asBt709, Mp4Writer, type Chunk, type Sink } from './mp4';

/** A file in memory that keeps the order of its writes. */
class Memory implements Sink {
  bytes = new Uint8Array(0);
  readonly positions: number[] = [];
  closed = false;
  write({ position, data }: { position: number; data: Uint8Array }) {
    this.positions.push(position);
    const end = position + data.length;
    if (end > this.bytes.length) {
      const more = new Uint8Array(end);
      more.set(this.bytes);
      this.bytes = more;
    }
    this.bytes.set(data, position);
    return Promise.resolve();
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
}

const RECORD = [1, 0x64, 0, 52, 0xff, 0xe1, 0, 3, 0x67, 0x64, 0, 1, 0, 2, 0x68, 0xee];
const meta = { decoderConfig: { codec: 'avc1.640034', description: Uint8Array.from(RECORD).buffer } };

/** Picture `n` of the film: `size` bytes with the value `n`. */
const chunk = (n: number, size: number, type: Chunk['type'] = 'delta'): Chunk => ({
  type,
  timestamp: Math.round((n * 1e6) / 60),
  byteLength: size,
  copyTo: (to) => to.fill(n),
});

/** The boxes in `bytes`, each with its path, such as `moov/trak/tkhd`. */
function boxes(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = new Map<string, { at: number; body: DataView; bytes: Uint8Array }>();
  const PARENTS = ['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts'];
  const read = (from: number, to: number, path: string) => {
    let at = from;
    while (at < to) {
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      const short = view.getUint32(at);
      const [head, size] = short === 1 ? [16, Number(view.getBigUint64(at + 8))] : [8, short];
      expect(size, `${path}${type}`).toBeGreaterThanOrEqual(head);
      const body = bytes.subarray(at + head, at + size);
      found.set(path + type, { at, body: new DataView(body.buffer, body.byteOffset, body.byteLength), bytes: body });
      if (PARENTS.includes(type)) read(at + head, at + size, `${path}${type}/`);
      at += size;
    }
    expect(at, path).toBe(to);
  };
  read(0, bytes.length, '');
  return found;
}
const numbers = (view: DataView, from: number) =>
  Array.from({ length: (view.byteLength - from) / 4 }, (_, i) => view.getUint32(from + 4 * i));

async function film(order: readonly number[], planned = order.length) {
  const sink = new Memory();
  const writer = new Mp4Writer(sink, { width: 320, height: 180, fps: 60, pictures: planned });
  for (const [i, n] of order.entries())
    await writer.add(chunk(n, 10 + n, i % 30 === 0 ? 'key' : 'delta'), i ? {} : meta);
  const size = await writer.finish();
  return { sink, size, all: boxes(sink.bytes) };
}
const STBL = 'moov/trak/mdia/minf/stbl/';
const at = (all: ReturnType<typeof boxes>, path: string) => {
  const box = all.get(path);
  if (!box) throw new Error(`no box ${path}`);
  return box;
};

describe('the MP4 writer', () => {
  it('writes the index before the pictures, and every offset leads to its picture', async () => {
    const { sink, size, all } = await film(Array.from({ length: 70 }, (_, i) => i));
    expect(size).toBe(sink.bytes.length);
    expect(sink.closed).toBe(true);
    expect([...all.keys()].filter((k) => !k.includes('/'))).toEqual(['ftyp', 'moov', 'free', 'mdat']);
    const sizes = numbers(at(all, `${STBL}stsz`).body, 12);
    expect(sizes).toEqual(Array.from({ length: 70 }, (_, i) => 10 + i));
    const { body } = at(all, `${STBL}co64`);
    expect(body.getUint32(4)).toBe(70);
    for (const [i, length] of sizes.entries()) {
      const from = Number(body.getBigUint64(8 + 8 * i));
      const picture = sink.bytes.subarray(from, from + length);
      expect([...new Set(picture)], `picture ${i}`).toEqual([i]);
    }
    // 60 pictures per second, each as long as the others, and a key picture every half second.
    expect(numbers(at(all, `${STBL}stts`).body, 4)).toEqual([1, 70, 1000]);
    expect(numbers(at(all, `${STBL}stss`).body, 4)).toEqual([3, 1, 31, 61]);
    const media = at(all, 'moov/trak/mdia/mdhd').body;
    expect([media.getUint32(12), media.getUint32(16)]).toEqual([60_000, 70_000]);
    // The order was never turned: no box says so.
    expect(all.has(`${STBL}ctts`)).toBe(false);
  });

  it('goes on at the end of the file, and writes the index last', async () => {
    const { sink } = await film([0, 1, 2]);
    const [a = 0, b, c, last] = sink.positions;
    expect([b, c, last]).toEqual([a + 10, a + 21, 0]);
  });

  it('finds its pictures and closes its box also above 4 GB', async () => {
    const FAR = 5 * 2 ** 32 + 7;
    const parts: { position: number; data: Uint8Array }[] = [];
    const sink: Sink = { write: (p) => Promise.resolve(void parts.push(p)), close: () => Promise.resolve() };
    const writer = new Mp4Writer(sink, { width: 320, height: 180, fps: 60, pictures: 2 });
    await writer.add(chunk(0, 10, 'key'), meta);
    // As if the pictures so far had 20 GB.
    (writer as unknown as { at: number }).at = FAR;
    await writer.add(chunk(1, 11));
    expect(await writer.finish()).toBe(FAR + 11);
    const [first, far, index] = parts;
    if (!first || !far || !index) throw new Error('no parts');
    expect(far.position).toBe(FAR);
    // The box of the pictures starts in the last 16 bytes before the first picture.
    const start = first.position - 16;
    const offsets = at(boxes(index.data.subarray(0, start)), `${STBL}co64`).body;
    expect([offsets.getBigUint64(8), offsets.getBigUint64(16)]).toEqual([BigInt(first.position), BigInt(FAR)]);
    const end = new DataView(index.data.buffer, index.data.byteOffset + start);
    expect([end.getUint32(0), end.getBigUint64(8)]).toEqual([1, BigInt(FAR + 11 - start)]);
  });

  it('makes a whole file of a film that ended early', async () => {
    const { all, sink } = await film([0, 1, 2], 10_800);
    expect(numbers(at(all, `${STBL}stsz`).body, 12)).toEqual([10, 11, 12]);
    expect(at(all, 'moov/mvhd').body.getUint32(16)).toBe(3000);
    // Three minutes at 60 pictures per second keep 0.3 MB free for the index.
    expect(sink.bytes.length).toBeLessThan(300_000);
  });

  it('holds the largest index that it planned for, also with the order turned', async () => {
    const turned = Array.from({ length: 300 }, (_, i) => (i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1));
    const { all } = await film(turned);
    // Shown one picture late, and the edit takes that back.
    expect(numbers(at(all, `${STBL}ctts`).body, 8).slice(0, 6)).toEqual([1, 1000, 1, 2000, 1, 0]);
    expect(numbers(at(all, 'moov/trak/edts/elst').body, 4).slice(0, 3)).toEqual([1, 300_000, 1000]);
  });

  it('says BT.709, and keeps the record of the encoder', async () => {
    const { all } = await film([0]);
    const entry = at(all, `${STBL}stsd`).bytes;
    const text = String.fromCharCode(...entry);
    const colr = text.indexOf('colr');
    expect([...entry.subarray(colr + 4, colr + 15)]).toEqual([0x6e, 0x63, 0x6c, 0x78, 0, 1, 0, 1, 0, 1, 0]);
    const avcc = text.indexOf('avcC');
    expect([...entry.subarray(avcc + 4, avcc + 4 + RECORD.length)]).toEqual(RECORD);
  });

  it('fails when the encoder did not describe its pictures', async () => {
    const writer = new Mp4Writer(new Memory(), { width: 320, height: 180, fps: 60, pictures: 1 });
    await writer.add(chunk(0, 5, 'key'));
    await expect(writer.finish()).rejects.toThrow('did not describe');
  });
});

describe('asBt709()', () => {
  /** The three bytes `code` from bit `shift` on, between ones. */
  const at3 = (code: number, shift: number) => {
    let bits = ''.padEnd(shift, '1') + code.toString(2).padStart(24, '0');
    bits = bits.padEnd(48, '1');
    return Uint8Array.from({ length: 6 }, (_, i) => parseInt(bits.slice(8 * i, 8 * i + 8), 2));
  };

  it('turns the curve of sRGB into that of BT.709 at every place between the bits, and nothing else', () => {
    for (let shift = 0; shift < 8; shift++)
      expect(asBt709(at3(0x010d01, shift)), `${shift}`).toEqual(at3(0x010101, shift));
  });

  it('leaves a record without it, or with two of them, as it is', () => {
    expect([...asBt709(Uint8Array.from(RECORD))]).toEqual(RECORD);
    const two = [1, 13, 1, 255, 1, 13, 1];
    expect([...asBt709(Uint8Array.from(two))]).toEqual(two);
  });
});
