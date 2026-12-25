/** Time over which the pictures are counted, ms. */
const SPAN = 2000;
/** Fewer pictures per second than this are few. */
const FEW = 50;
/** A picture that takes longer than this on the graphics card, ms, came late because of it. */
const LONG = 25;
/** No picture for this long: the window was hidden or the view stood still. The count begins anew. */
const PAUSE = 500;

/**
 * Says when the graphics card is too slow for the picture. Both must be true for two spans one after the other: few
 * pictures per second, and pictures that take long. So a slow screen, a short hitch or a hidden window does not count.
 */
export class Lateness {
  private from: number | undefined;
  private last = 0;
  private count = 0;
  private took = 0;
  private spans = 0;

  /** A picture is finished at `now` and took `took` ms. Returns true when the pictures come late, once for each two spans. */
  picture(now: number, took: number): boolean {
    if (this.from === undefined || now - this.last > PAUSE) {
      this.reset();
      this.from = this.last = now;
      return false;
    }
    this.last = now;
    this.count++;
    this.took += took;
    const time = now - this.from;
    if (time < SPAN) return false;
    const late = (1000 * this.count) / time < FEW && this.took / this.count > LONG;
    this.spans = late ? this.spans + 1 : 0;
    this.from = now;
    this.count = this.took = 0;
    if (this.spans < 2) return false;
    this.spans = 0;
    return true;
  }

  /** Begins anew, after a change of what is drawn. */
  reset(): void {
    this.from = undefined;
    this.count = this.took = this.spans = 0;
  }
}
