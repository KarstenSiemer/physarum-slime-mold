import { describe, expect, it } from 'vitest';
import { Visits } from './visits';

describe('the scenes that Back brings back', () => {
  it('keeps the last 10, and a scene that is kept again is the latest one', () => {
    const visits = new Visits<number>();
    for (let i = 0; i < 10; i++) visits.keep(`k${String(i)}`, i);
    visits.keep('k0', 100);
    visits.keep('k10', 10);
    expect(visits.get('k0')).toBe(100);
    expect(visits.get('k1')).toBeUndefined();
    expect(visits.get('k2')).toBe(2);
    expect(visits.get('k10')).toBe(10);
  });

  it('knows nothing of an entry without a key, such as one of an address typed by hand', () => {
    expect(new Visits<number>().get(undefined)).toBeUndefined();
  });
});
