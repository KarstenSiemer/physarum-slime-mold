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
  /** The mean time of a picture in the last span, ms. */
  mean = Infinity;
  /** The graphics card counted as quick, and no span since then was slower. */
  room = false;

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
    this.mean = mean;
    if (mean >= SHORT) this.room = false;
    this.from = now;
    this.count = this.took = 0;
    if (this.late === 2) {
      this.late = 0;
      return 'late';
    }
    if (this.quick === QUICK_SPANS) {
      this.quick = this.well = 0;
      this.room = true;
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
    this.mean = Infinity;
    this.room = false;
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

  /** The mean time of a sharp picture, ms, when it leaves room for more work. Undefined: it is soft, or it leaves none. */
  get room(): number | undefined {
    return this.place === 0 && this.late.room ? this.late.mean : undefined;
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
      this.late.room = false; // nobody measured the larger picture yet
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

/** Turns of the net in the show until it tries a larger colony again, after one that came late: about an hour. */
export const REST = 5;

/** What a turn of the net in the show learned about this computer, for the next one (ADR 0130). */
export interface Learned {
  /** The colony: each turn makes the plans anew, so its number of agents names it. */
  agents: number;
  soft: Softness;
  /** Turns before it may try a larger colony. */
  rest: number;
  /** The rest after the next colony that is too large. */
  again: number;
}
export const firstTurn = (agents: number): Learned => ({ agents, soft: new Softness(false), rest: 0, again: REST });

/**
 * The colony of the next turn. `sizes`: all that this computer may have, from the largest. `usual`: the one that the first
 * turn has. `slow`: this turn came late to its end with the softest picture, or the memory was full.
 *
 * A smaller colony is no end: another program can have had the graphics card for a while. So a sharp turn brings the larger
 * one back after a rest, and at worst that turn is soft. The rest doubles each time that this fails. A colony above the usual
 * one needs Full power. The pictures before it must promise that it comes in time, and it must stay sharp.
 */
export function nextTurn(turn: Learned, slow: boolean, sizes: number[], usual: number): Learned {
  const { agents, soft, rest } = turn;
  const at = sizes.indexOf(agents);
  const [larger, smaller] = [sizes[at - 1], at < 0 ? undefined : sizes[at + 1]];
  const again = agents >= usual && !slow ? REST : turn.again;
  // Another colony is another load: it begins sharp.
  if (smaller !== undefined && (slow || (agents > usual && soft.part < 1)))
    return { ...firstTurn(smaller), rest: again, again: 2 * again };
  if (rest === 0 && larger !== undefined && soft.part === 1 && !slow)
    if (larger <= usual || (soft.room !== undefined && (soft.room * larger) / agents < LONG))
      return { ...firstTurn(larger), again };
  return { agents, soft, rest: Math.max(0, rest - 1), again };
}
