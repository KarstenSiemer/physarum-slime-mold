// The sums of the card Video (ADR 0123).
import { expect, it } from 'vitest';
import type { Engine } from '../../engine/engine';
import {
  bytesOf,
  bytesText,
  encoderConfig,
  engineSource,
  FADE_PICTURES,
  filmPage,
  fitBox,
  lengthText,
  lightOf,
  loudOf,
  sizeText,
  SIZES,
  stepsOf,
  timeText,
} from './film';

it('counts the steps: a new run has its first steps before the first picture', () => {
  expect(stepsOf(1800, 2, true)).toBe(3600);
  expect(stepsOf(1800, 2, false)).toBe(3598);
  expect(stepsOf(1, 8, false)).toBe(0);
});

it('fades in and out of black in 2.5 s each, without a jump, also over the start of the next round', () => {
  const of = 1800;
  const light = Array.from({ length: of }, (_, i) => lightOf(i, of, 'both'));
  expect([light[0], light.at(-1)]).toEqual([0, 0]);
  expect(light.indexOf(1)).toBe(FADE_PICTURES);
  expect(light.lastIndexOf(1)).toBe(of - 1 - FADE_PICTURES);
  expect(light.filter((v) => v === 1)).toHaveLength(of - 2 * FADE_PICTURES);
  for (const [i, v] of light.entries()) expect(Math.abs(v - (light[(i + 1) % of] ?? 1))).toBeLessThan(0.0101);
  // It starts and ends at rest: a linear fade would begin with 0.0067.
  expect(light[1]).toBeLessThan(0.0005);
  expect(1 - (light[FADE_PICTURES - 1] ?? 0)).toBeLessThan(0.0005);
  // A film shorter than two fades has shorter ones, and without the choice nothing changes.
  expect(Array.from({ length: 5 }, (_, i) => lightOf(i, 5, 'both'))).toEqual([0, 0.5, 1, 0.5, 0]);
  expect(lightOf(0, 1, 'both')).toBe(1);
  expect(lightOf(0, of, 'none')).toBe(1);
  // Only into black: the first picture is whole, and the end is the same.
  const end = Array.from({ length: of }, (_, i) => lightOf(i, of, 'end'));
  expect(end.slice(0, of / 2).every((v) => v === 1)).toBe(true);
  expect(end.slice(of / 2)).toEqual(light.slice(of / 2));
});

it('guesses the size of the file from the rate', () => {
  // The film of the proof had 900.7 MB: 60 s in 4K (2026-12-24).
  expect(bytesText(bytesOf(3600, SIZES.uhd))).toBe('900 MB');
  expect(bytesText(bytesOf(10_800, SIZES.uhd))).toBe('2.7 GB');
  expect(bytesText(1500)).toBe('2 KB');
});

it('says the time that is left without false exactness', () => {
  expect([3, 14, 54, 58, 100, 600, 89 * 60, 5400, 7200].map(timeText)).toEqual([
    'a few seconds',
    'about 10 seconds',
    'about 50 seconds',
    'about a minute',
    'about 2 minutes',
    'about 10 minutes',
    'about 89 minutes',
    'about 1.5 hours',
    'about 2 hours',
  ]);
});

it('fits the frame of a film into its room', () => {
  expect(fitBox(1600, 1000, SIZES.uhd)).toEqual([1600, 900]);
  expect(fitBox(1600, 800, SIZES.shorts)).toEqual([450, 800]);
  expect(fitBox(1600, 800, SIZES.square)).toEqual([800, 800]);
  expect(fitBox(0, 0, SIZES.hd)).toEqual([1, 1]);
});

it('lays the layers out on a page of one size, so that they have the same share of the film in every window', () => {
  expect(filmPage(SIZES.uhd)).toEqual([1280, 720]);
  expect(filmPage(SIZES.shorts)).toEqual([720, 1280]);
  expect(filmPage({ width: 320, height: 180 })).toEqual([1280, 720]);
});

it('offers sizes that H.264 can hold: even sides, and no more than level 5.2 allows', () => {
  for (const size of Object.values(SIZES)) {
    expect([size.width % 2, size.height % 2], size.label).toEqual([0, 0]);
    expect(Math.ceil(size.width / 16) * Math.ceil(size.height / 16) * 60, size.label).toBeLessThanOrEqual(2_073_600);
    expect(encoderConfig(size)).toMatchObject({ codec: 'avc1.640034', framerate: 60, avc: { format: 'avc' } });
  }
  expect(sizeText(SIZES.square)).toBe('Square, 2160 × 2160');
});

it('waits for the levels of a picture before the next one: else a slow graphics card changes the film', async () => {
  let measured = (): void => undefined;
  const measurement = new Promise<void>((done) => (measured = done));
  const engine = { sim: { finish: () => Promise.resolve() }, backend: { measurement } } as unknown as Engine;
  const order: string[] = [];
  const done = engineSource(engine, 1, false)
    .done()
    .then(() => order.push('done'));
  await new Promise((later) => setTimeout(later, 5));
  order.push('measured');
  measured();
  await done;
  expect(order).toEqual(['measured', 'done']);
});

it('says the length of a film exactly', () => {
  expect([0.2, 30, 59.98, 60, 90, 3600, 3661.5, 43_200].map(lengthText)).toEqual([
    '0.2 s',
    '30 s',
    '60 s',
    '1 min',
    '1 min 30 s',
    '1 h',
    '1 h 1 min 1 s',
    '12 h',
  ]);
});

it('lets the music go out at the end of every film, and come in only where the picture does', () => {
  const of = 1800;
  for (const fade of ['none', 'end', 'both'] as const) {
    expect(loudOf(of - 1, of, fade)).toBe(0);
    expect(loudOf(of, of, fade)).toBe(0);
    expect(loudOf(of / 2, of, fade)).toBe(1);
  }
  expect([loudOf(0, of, 'none'), loudOf(0, of, 'end'), loudOf(0, of, 'both')]).toEqual([1, 1, 0]);
});
