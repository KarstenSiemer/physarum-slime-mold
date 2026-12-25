// The sums of the film of a nebula (ADR 0129).
import { describe, expect, it } from 'vitest';
import { at } from '../engine/at';
import { memoryBudget } from '../engine/sizing';
import { SIZES, type SizeId } from '../ui/film/film';
import {
  filmColonies,
  insideAt,
  nebulaFilmName,
  nebulaYouTube,
  orderOf,
  paceAt,
  samplesOf,
  sizesOf,
  tooYoung,
  weight,
  type FilmChoice,
} from './film';
import { KINDS, type Device } from './kinds';

const desktop: Device = { budget: 2 ** 30, touch: false, fullPower: false, tiny: false };
const net = KINDS.growing.plans(desktop);
const of = (cells: number) => {
  const plan = net.all.find((p) => p.cells === cells);
  if (!plan) throw new Error(`no plan with ${cells} cells`);
  return plan;
};
const choice: FilmChoice = {
  size: 'hd',
  seconds: 40,
  fade: 'end',
  start: 'beginning',
  cells: undefined,
  speed: 1,
  slow: true,
};
const film = (cells: number, more: Partial<FilmChoice> = {}, pictures = 2400) =>
  orderOf({ ...choice, ...more, cells }, net.own, net.all, pictures, { at: 500.5, pace: 45 });

describe('the pace of a film', () => {
  it('starts slowly, has its full speed when the camera is inside, and never more', () => {
    const paces = Array.from({ length: 500 }, (_, step) => paceAt(step, 224, 1, true));
    expect(paces[0]).toBeCloseTo(0.45 * 30);
    expect(paces[100]).toBeCloseTo(0.45 * 30);
    expect(paces.findIndex((p) => p === 30)).toBe(330);
    for (const [i, p] of paces.slice(1).entries()) {
      expect(p).toBeGreaterThanOrEqual(at(paces, i));
      expect(p - at(paces, i)).toBeLessThan(0.12);
    }
    expect(paceAt(0, 224, 2, false)).toBe(60);
    expect(paceAt(400, 128, 1, true)).toBeCloseTo(17.1, 1);
  });

  it('fills every volume in the same time', () => {
    const inside = [128, 224, 384].map((cells) => {
      const seconds = insideAt(film(cells).plan.times, cells);
      if (seconds === undefined) throw new Error('the film is too short');
      return seconds;
    });
    // Every colony is 6 steps old when it first shows, and in a small volume these are a larger part of the way.
    expect(Math.max(...inside) - Math.min(...inside)).toBeLessThan(0.6);
    // As in the film of 2026-12-25: the camera is inside after about 18 s.
    expect(at(inside, 1)).toBeGreaterThan(16);
    expect(at(inside, 1)).toBeLessThan(20);
    // The card says so when a film ends before.
    expect(insideAt(film(384, {}, 480).plan.times, 384)).toBeUndefined();
    expect(insideAt(film(384, { speed: 2, slow: false }, 480).plan.times, 384)).toBeCloseTo(5.4, 1);
  });

  it('from now is that of the page, from its step on and without a slow start, with its own agents', () => {
    const { colony, plan } = film(384, { start: 'now' }, 61);
    expect(colony).toBe(net.own);
    expect(plan.times[0]).toBe(500.5);
    expect(at(plan.times, 60) - 500.5).toBeCloseTo(45);
    const early = orderOf({ ...choice, start: 'now' }, net.own, net.all, 2, { at: 10, pace: 30 });
    expect(early.plan.times).toEqual([10, 10.5]);
    // The first picture of a new colony shows its first step.
    expect([film(384).colony.cells, film(384).plan.times[0]]).toEqual([384, 6]);
  });

  it('of the star web counts seconds: the web takes the speed into its steps', () => {
    const web = KINDS.stars.plans(desktop);
    const { plan } = orderOf({ ...choice, speed: 2 }, web.own, [web.own], 61, { at: 7, pace: 1 });
    expect(plan.times[0]).toBe(0);
    expect(plan.times[60]).toBeCloseTo(1);
  });
});

describe('the work of a film', () => {
  it('grows with every picture, and the first ones cost little', () => {
    const { times, work } = film(384).plan;
    expect([times.length, work.length, work[0]]).toEqual([2400, 2401, 0]);
    for (const [i, w] of work.slice(1).entries()) expect(w).toBeGreaterThan(at(work, i));
    // A mean of the pictures so far would say 1.25 % here.
    expect(at(work, 30) / at(work, 2400)).toBeLessThan(0.006);
  });

  it('takes the weight of a picture between two measured steps, and that of the flight after them', () => {
    expect([0, 25, 100, 200, 600, 5000].map((s) => weight(s, 224))).toEqual([0.04, 0.06, 0.57, 1.53, 1.05, 1.05]);
    expect(weight(62.5, 224)).toBeCloseTo(0.23);
    // A large colony costs more on the way in, at the same share of its way. A small one costs as one of 224 cells.
    expect(weight((200 * 384) / 224, 384)).toBeCloseTo(2.29);
    expect(weight((200 * 304) / 224, 304)).toBeCloseTo((1.53 + 2.29) / 2);
    expect(weight((200 * 128) / 224, 128)).toBeCloseTo(1.53);
  });

  it('is measured on a net that has grown, and at once on the star web', () => {
    const young = (cells: number, clock: number) => tooYoung({ kind: 'growing', clock, cells });
    expect([young(224, 6), young(224, 80), young(224, 100), young(384, 80), young(384, 171)]).toEqual([
      true,
      true,
      false,
      true,
      false,
    ]);
    expect(tooYoung({ kind: 'stars', clock: 0, cells: 128 })).toBe(false);
  });

  it('counts the pixels, the samples and the steps', () => {
    const last = (order: ReturnType<typeof film>) => at(order.plan.work, order.plan.work.length - 1);
    const [hd, uhd] = [last(film(224)), last(film(224, { size: 'uhd' }))];
    expect(hd).toBeGreaterThan(4 * 2400 * 0.7);
    // Four times the pixels and half the samples.
    expect(uhd / hd).toBeGreaterThan(1.9);
    expect(uhd / hd).toBeLessThan(2);
    // In a small picture the steps count most.
    expect(last(film(384, { size: 'tiny' })) / last(film(224, { size: 'tiny' }))).toBeGreaterThan(3);
  });

  it('has more samples where a picture has fewer pixels', () => {
    const samples = (id: SizeId) => samplesOf('growing', SIZES[id]);
    expect((['hd', 'shorts', 'qhd', 'square', 'uhd'] as const).map(samples)).toEqual([4, 4, 3, 2, 2]);
    expect(samplesOf('stars', SIZES.qhd)).toBe(4);
  });
});

describe('the colonies of a film', () => {
  const cells = (page: number, size: SizeId, hint: number) =>
    filmColonies(of(page), net.all, SIZES[size], memoryBudget(hint, true) / 2).map((p) => p.cells);

  it('are that of the page and every larger one that fits, from the largest', () => {
    expect(cells(224, 'uhd', 8)).toEqual([384, 256, 224]);
    expect(cells(128, 'hd', 8)).toEqual([384, 256, 224, 160, 128]);
    // 384 cells take 1.4 GiB in 4K, and a hint of 4 GB gives 1 GiB.
    expect(cells(224, 'uhd', 4)).toEqual([256, 224]);
    expect(cells(384, 'uhd', 4)).toEqual([384]);
    expect(cells(224, 'uhd', 0.5)).toEqual([224]);
  });

  it('give way to the largest one when the choice does not fit any more', () => {
    const two = [of(256), of(224)];
    expect(orderOf({ ...choice, cells: 384 }, of(224), two, 2, { at: 0, pace: 1 }).colony.cells).toBe(256);
    expect(orderOf({ ...choice, cells: 224 }, of(224), two, 2, { at: 0, pace: 1 }).colony.cells).toBe(224);
  });

  it('leave 4K to the net: the star web has too few agents for it', () => {
    const all: SizeId[] = ['uhd', 'qhd', 'hd', 'shorts', 'square'];
    expect(sizesOf('growing', all)).toEqual(all);
    expect(sizesOf('stars', all)).toEqual(['qhd', 'hd', 'shorts']);
  });
});

it('names the file and the text for YouTube after what the film shows, and says that it is art', () => {
  const growing = { kind: 'growing', seed: 9, palette: 'ember', agents: 7_500_000, now: false, speed: 1 } as const;
  expect(nebulaFilmName(growing, SIZES.uhd)).toBe('nebula-growing-seed9-ember-7.5M-2160p60.mp4');
  expect(nebulaYouTube(growing, 'https://example.org/').split('\n')).toEqual([
    'Growing net, a nebula of 7,500,000 small agents',
    'Art, no simulation of a nebula or of a slime mold. No one draws the tubes: the agents build them, by rules inspired by the slime mold Physarum polycephalum.',
    'Seed 9, colors Ember, 60 pictures per second',
    'Fly through a smaller one yourself: https://example.org/#nebula=growing,9',
  ]);
  // The name says what is not as usual.
  const other = { ...growing, palette: 'nebula', agents: 1_500_000, now: true, speed: 0.5 } as const;
  expect(nebulaFilmName(other, SIZES.hd)).toBe('nebula-growing-seed9-1.5M-from-now-0.5x-1080p60.mp4');
  expect(nebulaYouTube(other, 'https://example.org/')).toContain('Fly through one yourself: ');
  // The star web has no colors to choose from.
  const stars = { ...growing, kind: 'stars', agents: 350_000 } as const;
  expect(nebulaFilmName(stars, SIZES.qhd)).toBe('nebula-stars-seed9-350k-1440p60.mp4');
  expect(nebulaYouTube(stars, 'https://example.org/').split('\n').slice(1)).toEqual([
    'Art, no simulation of a real nebula. Agents light up threads between bright points, with clouds of gas.',
    'Seed 9, 60 pictures per second',
    'See one yourself: https://example.org/#nebula=stars,9',
  ]);
});
