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

  /** Hands out a scene that goes on screen: its place is free for the one that leaves. */
  take(key: string | undefined): T | undefined {
    if (key === undefined) return undefined;
    const visit = this.kept.get(key);
    this.kept.delete(key);
    return visit;
  }
}

/**
 * The links of scenes that went before the address held their last stroke, by the key of their entry. They outlast a
 * reload: the page then opens such an entry with this link. Without a storage the older link of the entry counts.
 */
export class LateLinks {
  private readonly name = (key: string) => `late-link ${key}`;

  set(key: string, link: string) {
    this.tried(() => {
      sessionStorage.setItem(this.name(key), link);
    });
  }

  get(key: string): string | undefined {
    return this.tried(() => sessionStorage.getItem(this.name(key))) ?? undefined;
  }

  /** The address of the entry holds the newest link again. */
  drop(key: string) {
    this.tried(() => {
      sessionStorage.removeItem(this.name(key));
    });
  }

  /** A browser can forbid the storage, and it can be full. */
  private tried<R>(run: () => R): R | undefined {
    try {
      return run();
    } catch {
      return undefined;
    }
  }
}
