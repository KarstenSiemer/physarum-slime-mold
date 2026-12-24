// The sums of the card Video (ADR 0123).
import { expect, it } from 'vitest';
import { bytesOf, bytesText, encoderConfig, filmPage, fitBox, sizeText, SIZES, stepsOf, timeText } from './film';

it('counts the steps: a new run has its first steps before the first picture', () => {
  expect(stepsOf(1800, 2, true)).toBe(3600);
  expect(stepsOf(1800, 2, false)).toBe(3598);
  expect(stepsOf(1, 8, false)).toBe(0);
});

it('guesses the size of the file from the rate', () => {
  // The film of the proof had 900.7 MB: 60 s in 4K (2026-12-24).
  expect(bytesText(bytesOf(3600, SIZES.uhd))).toBe('900 MB');
  expect(bytesText(bytesOf(10_800, SIZES.uhd))).toBe('2.7 GB');
  expect(bytesText(1500)).toBe('2 KB');
});

it('says the time that is left without false exactness', () => {
  expect([3, 14, 54, 58, 100, 600].map(timeText)).toEqual([
    'a few seconds',
    'about 10 seconds',
    'about 50 seconds',
    'about a minute',
    'about 2 minutes',
    'about 10 minutes',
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
