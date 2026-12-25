/** Time over which the pictures are counted, ms. */
const SPAN = 2000;
/** Fewer pictures per second than this are few. */
const FEW = 50;
/** A picture that takes longer than this on the graphics card, ms, came late because of it. */
const LONG = 25;
/** The same for a part of the show that is heavy for a few seconds and then over. */
const LONG_HEAVY = 50;
/** Pictures that take less than this leave room for a larger one, ms. */
const SHORT = 13;
/** Spans one after the other until the graphics card counts as quick. */
const QUICK_SPANS = 5;
/** No picture for this long, ms: the window was hidden or the view stood still. The count begins anew. */
const PAUSE = 1500;

/** `late`: too slow for this picture. `well`: not late any more. `quick`: also a larger picture would come in time. */
export type Verdict = 'late' | 'well' | 'quick';

/**
 * Says how the graphics card keeps up. It is late when both are true for two spans one after the other: few pictures per
 * second, and pictures that take long. So a slow screen, a short hitch or a hidden window does not count.
 */
export class Lateness {
  private from: number | undefined;
  private last = 0;
  private count = 0;
  private took = 0;
  /** Spans one after the other that were late, that were not, and that were quick. */
  private late = 0;
  private well = 0;
  private quick = 0;

  /** A picture is finished at `now` and took `took` ms. Returns a verdict once for each two spans, or five for `quick`. */
  picture(now: number, took: number, heavy = false): Verdict | undefined {
    if (this.from === undefined || now - this.last > PAUSE) {
      this.reset();
      this.from = this.last = now;
      return undefined;
    }
    this.last = now;
    this.count++;
    this.took += took;
    const time = now - this.from;
    if (time < SPAN) return undefined;
    const mean = this.took / this.count;
    const late = (1000 * this.count) / time < FEW && mean > (heavy ? LONG_HEAVY : LONG);
    this.late = late ? this.late + 1 : 0;
    this.well = late ? 0 : this.well + 1;
    this.quick = mean < SHORT ? this.quick + 1 : 0;
    this.from = now;
    this.count = this.took = 0;
    if (this.late === 2) {
      this.late = 0;
      return 'late';
    }
    if (this.quick === QUICK_SPANS) {
      this.quick = this.well = 0;
      return 'quick';
    }
    if (this.well < 2) return undefined;
    this.well = 0;
    return 'well';
  }

  /** Begins anew, after a change of what is drawn. */
  reset(): void {
    this.from = undefined;
    this.count = this.took = this.late = this.well = this.quick = 0;
  }
}

/** The two sides of the picture get smaller by these factors when pictures come late. */
export const PARTS = [1, 0.8, 0.65] as const;

/**
 * How soft the picture is. It gets softer when pictures come late, and sharp again when the graphics card has room for it.
 * When it got softer again after that, it stays so for this nebula: so nothing goes to and fro.
 */
export class Softness {
  private readonly late = new Lateness();
  private place = 0;
  private tried = false;
  private stays = false;
  /** Never softer: a person asked for a sharp picture. */
  private sharp: boolean;

  constructor(sharp: boolean) {
    this.sharp = sharp;
  }

  get part(): number {
    return PARTS[this.place] ?? 1;
  }

  /**
   * After each picture. Returns `size` when the next one gets another size, `slow` when only less work would help, and
   * `well` when that is over.
   */
  picture(now: number, took: number, heavy: boolean): 'size' | 'slow' | 'well' | undefined {
    const verdict = this.late.picture(now, took, heavy);
    if (verdict === 'late') {
      if (this.sharp || this.place === PARTS.length - 1) return 'slow';
      this.place++;
      this.stays = this.tried;
      return 'size';
    }
    if (verdict === 'quick' && this.place > 0 && !this.stays) {
      this.place--;
      this.tried = true;
      return 'size';
    }
    return verdict && 'well';
  }

  /** Another nebula begins. It may try the sharp picture once more. */
  begin(): void {
    this.late.reset();
    this.tried = this.stays = false;
  }

  /** The work changed: the count begins anew. */
  reset(): void {
    this.late.reset();
  }

  /** Sharp from now on. */
  keepSharp(): void {
    this.place = 0;
    this.sharp = true;
    this.late.reset();
  }
}
