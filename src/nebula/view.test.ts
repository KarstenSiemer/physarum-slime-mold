import { describe, expect, it } from 'vitest';
import { nebulaHash, parseNebula } from './address';
import { KINDS, smaller, type Device } from './kinds';
import { Lateness } from './late';

describe('the address of the Nebula', () => {
  it('holds the kind and the seed', () => {
    expect(parseNebula('#nebula')).toEqual({});
    expect(parseNebula('#nebula=growing')).toEqual({ kind: 'growing' });
    expect(parseNebula('#nebula=stars,7')).toEqual({ kind: 'stars', seed: 7 });
    expect(parseNebula(nebulaHash('growing', 42))).toEqual({ kind: 'growing', seed: 42 });
  });

  it('from before the second kind opens the star web of its seed', () => {
    expect(parseNebula('#nebula=42')).toEqual({ kind: 'stars', seed: 42 });
  });

  it('leaves out a number that is no seed, and says when it is another address', () => {
    for (const hash of ['#nebula=growing,0', '#nebula=growing,99999999999']) {
      expect(parseNebula(hash), hash).toEqual({ kind: 'growing' });
    }
    for (const hash of ['', '#s=abc', '#nebula=', '#nebula=blue,4', '#nebula=growing,', '#nebulae', '#show']) {
      expect(parseNebula(hash), hash).toBeUndefined();
    }
  });
});

describe('the plans of both kinds', () => {
  const desktop: Device = { budget: 2 ** 30, touch: false, fullPower: false, tiny: false };
  const agents = (device: Partial<Device>) =>
    Object.values(KINDS).map((kind) => kind.plans({ ...desktop, ...device }).own.agents);

  it('fit the device', () => {
    expect(agents({})).toEqual([1_500_000, 1_500_000]);
    expect(agents({ touch: true })).toEqual([280_000, 350_000]);
    expect(agents({ budget: 2 ** 32, fullPower: true })).toEqual([7_500_000, 1_500_000]);
    expect(agents({ tiny: true })).toEqual([35_000, 20_000]);
  });

  it('are the same objects in the list, and end with the smallest', () => {
    for (const kind of Object.values(KINDS)) {
      const { own, choices, all } = kind.plans(desktop);
      expect(choices).toContain(own);
      let plan = own;
      for (let next = smaller(plan, all); next; next = smaller(plan, all)) {
        expect(next.agents).toBeLessThan(plan.agents);
        plan = next;
      }
      expect(plan).toBe(all.at(-1));
      // The tiny one of the tests stands in no list: nothing takes its place, least of all the largest.
      expect(smaller(kind.plans({ ...desktop, tiny: true }).own, all)).toBeUndefined();
    }
  });
});

describe('late pictures', () => {
  /** Runs `seconds` of pictures. Returns the times at which it said that they come late. */
  function run(late: Lateness, seconds: number, gap: number, took: number, from = 0) {
    const said: number[] = [];
    for (let now = from; now <= from + 1000 * seconds; now += gap) if (late.picture(now, took)) said.push(now);
    return said;
  }

  it('are few and take long, for four seconds', () => {
    const said = run(new Lateness(), 9, 40, 60);
    expect(said).toHaveLength(2);
    expect(said[0]).toBeGreaterThanOrEqual(4000);
    expect(said[0]).toBeLessThan(4200);
  });

  it('are not those of a slow screen, of a quick one, or of a short hitch', () => {
    expect(run(new Lateness(), 20, 1000 / 30, 14)).toEqual([]);
    expect(run(new Lateness(), 20, 1000 / 60, 30)).toEqual([]);
    const late = new Lateness();
    const said = [run(late, 2.5, 40, 60), run(late, 6, 1000 / 60, 14, 2520), run(late, 2.5, 40, 60, 8540)];
    expect(said.flat()).toEqual([]);
  });

  it('count anew after a pause', () => {
    const late = new Lateness();
    expect([run(late, 3.5, 40, 60), run(late, 3.5, 40, 60, 60_000)].flat()).toEqual([]);
  });
});
