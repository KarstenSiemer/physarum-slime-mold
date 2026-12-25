import { describe, expect, it } from 'vitest';
import { nebulaHash, parseNebula } from './address';
import { KINDS, smaller, type Device } from './kinds';
import { Lateness, Softness, type Verdict } from './late';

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
  /** Runs `seconds` of pictures. Returns the verdicts with their times. */
  function run(late: Lateness, seconds: number, gap: number, took: number, from = 0, heavy = false) {
    const said: [Verdict, number][] = [];
    for (let now = from; now <= from + 1000 * seconds; now += gap) {
      const verdict = late.picture(now, took, heavy);
      if (verdict) said.push([verdict, now]);
    }
    return said;
  }
  const words = (said: [Verdict, number][]) => said.map(([word]) => word);

  it('are few and take long, for four seconds', () => {
    const said = run(new Lateness(), 9, 40, 60);
    expect(words(said)).toEqual(['late', 'late']);
    expect(said[0]?.[1]).toBeGreaterThanOrEqual(4000);
    expect(said[0]?.[1]).toBeLessThan(4200);
    // Also when they are very few.
    expect(words(run(new Lateness(), 9, 900, 900))).toContain('late');
  });

  it('are not those of a slow screen, of a quick one, or of a short hitch', () => {
    expect(words(run(new Lateness(), 20, 1000 / 30, 14))).not.toContain('late');
    expect(words(run(new Lateness(), 20, 1000 / 60, 30))).not.toContain('late');
    const late = new Lateness();
    const said = [run(late, 2.5, 40, 60), run(late, 6, 1000 / 60, 14, 2520), run(late, 2.5, 40, 60, 8540)];
    expect(words(said.flat())).not.toContain('late');
  });

  it('may take longer in a heavy part', () => {
    expect(words(run(new Lateness(), 9, 40, 45, 0, true))).not.toContain('late');
    expect(words(run(new Lateness(), 9, 40, 60, 0, true))).toContain('late');
  });

  it('count anew after a pause', () => {
    const late = new Lateness();
    expect([run(late, 3.5, 40, 60), run(late, 3.5, 40, 60, 60_000)].flat()).toEqual([]);
  });
});

describe('the size of the picture', () => {
  /** A graphics card that takes `took` ms for a full picture, and less for a smaller one. Returns what the view hears. */
  function run(soft: Softness, seconds: number, took: number, clock: { now: number }) {
    const news: string[] = [];
    for (const end = clock.now + 1000 * seconds; clock.now < end;) {
      const mine = took * soft.part ** 2;
      clock.now += Math.max(1000 / 60, mine);
      const said = soft.picture(clock.now, mine, false);
      if (said) news.push(`${said} ${soft.part}`);
    }
    return news;
  }

  it('gets softer twice, then only less work helps, and that line goes away again', () => {
    const [soft, clock] = [new Softness(false), { now: 0 }];
    expect(run(soft, 13, 90, clock)).toEqual(['size 0.8', 'size 0.65', 'slow 0.65']);
    expect(run(soft, 5, 32, clock)[0]).toBe('well 0.65');
  });

  it('gets sharp again when the graphics card is free, but goes to and fro only once for each nebula', () => {
    const [soft, clock] = [new Softness(false), { now: 0 }];
    run(soft, 9, 60, clock);
    expect(soft.part).toBe(0.65);
    run(soft, 25, 12, clock);
    expect(soft.part).toBe(1);
    run(soft, 9, 60, clock);
    expect(soft.part).toBe(0.65);
    run(soft, 60, 12, clock);
    expect(soft.part).toBe(0.65);
    // Another nebula keeps the size and may try once more.
    soft.begin();
    expect(soft.part).toBe(0.65);
    run(soft, 25, 12, clock);
    expect(soft.part).toBe(1);
  });

  it('stays sharp with full power, and when a person asks for it', () => {
    expect(run(new Softness(true), 5, 60, { now: 0 })).toEqual(['slow 1']);
    const [soft, clock] = [new Softness(false), { now: 0 }];
    run(soft, 5, 60, clock);
    expect(soft.part).toBe(0.8);
    soft.keepSharp();
    expect(run(soft, 5, 60, clock)).toEqual(['slow 1']);
  });
});
