/**
 * The scenes that this page can bring back, by the key that the entry of the browser's history holds (ADR 0125). Only the
 * last ones stay: a drawing can be large.
 */
export class Visits<T> {
  private readonly kept = new Map<string, T>();

  constructor(readonly most = 10) {}

  /** Keeps a scene as the latest one. The oldest one goes when there are more than `most`. */
  keep(key: string, visit: T) {
    this.kept.delete(key);
    this.kept.set(key, visit);
    for (const [oldest] of this.kept) {
      if (this.kept.size <= this.most) return;
      this.kept.delete(oldest);
    }
  }

  get(key: string | undefined): T | undefined {
    return key === undefined ? undefined : this.kept.get(key);
  }
}
