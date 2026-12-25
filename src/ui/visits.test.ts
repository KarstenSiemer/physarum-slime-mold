import { afterEach, describe, expect, it, vi } from 'vitest';
import { LateLinks, Visits } from './visits';

describe('the scenes that Back brings back', () => {
  it('keeps the last 10, and a scene that is kept again is the latest one', () => {
    const visits = new Visits<number>();
    for (let i = 0; i < 10; i++) visits.keep(`k${String(i)}`, i);
    visits.keep('k0', 100);
    visits.keep('k10', 10);
    expect(visits.take('k0')).toBe(100);
    expect(visits.take('k1')).toBeUndefined();
    expect(visits.take('k2')).toBe(2);
    expect(visits.take('k10')).toBe(10);
  });

  it('goes back ten steps, and forward again', () => {
    const visits = new Visits<number>();
    for (let i = 0; i < 10; i++) visits.keep(`k${String(i)}`, i);
    // The scene that goes takes the place of the one that comes.
    const walk = (from: number, to: number) => {
      const visit = visits.take(`k${String(to)}`);
      visits.keep(`k${String(from)}`, from);
      return visit;
    };
    for (let i = 10; i > 0; i--) expect(walk(i, i - 1)).toBe(i - 1);
    for (let i = 0; i < 10; i++) expect(walk(i, i + 1)).toBe(i + 1);
  });

  it('knows nothing of an entry without a key, such as one of an address typed by hand', () => {
    expect(new Visits<number>().take(undefined)).toBeUndefined();
  });
});

describe('the link of a scene that went before its address was written', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stays until the address of its entry is right', () => {
    const held = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => held.get(k) ?? null,
      setItem: (k: string, v: string) => held.set(k, v),
      removeItem: (k: string) => held.delete(k),
    });
    new LateLinks().set('a', '#s=1');
    const reloaded = new LateLinks();
    expect([reloaded.get('a'), reloaded.get('b')]).toEqual(['#s=1', undefined]);
    reloaded.drop('a');
    expect(held.size).toBe(0);
  });

  it('is missing, without an error, where the browser refuses its storage', () => {
    const no = () => {
      throw new DOMException('no', 'SecurityError');
    };
    vi.stubGlobal('sessionStorage', { getItem: no, setItem: no, removeItem: no });
    const links = new LateLinks();
    links.set('a', '#s=1');
    links.drop('a');
    expect(links.get('a')).toBeUndefined();
  });
});
