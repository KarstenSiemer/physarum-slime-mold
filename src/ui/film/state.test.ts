// What the card Video says and does without an engine (ADR 0123).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

async function fresh() {
  vi.resetModules();
  const [card, state] = [await import('./state.svelte'), await import('../state.svelte')];
  return { ...card, ...state };
}
beforeEach(() => {
  vi.stubGlobal('location', { href: 'https://example.org/#s=1', search: '', hash: '', pathname: '/' });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('says why there is no export: no place on the disk, no encoder, or none for this size', async () => {
  const { film, noExport } = await fresh();
  expect(noExport()).toMatch(/^This browser cannot export\. Use Chrome or Edge/);
  vi.stubGlobal('showSaveFilePicker', () => undefined);
  expect(noExport()).toBeUndefined(); // the browser has not answered yet
  film.can = { uhd: false, hd: false, shorts: false, square: false };
  expect(noExport()).toMatch(/^This browser cannot export/);
  film.can = { uhd: false, hd: true, shorts: true, square: false };
  expect(noExport()).toBe('This computer cannot encode this size. Try Full HD.');
  film.size = 'hd';
  expect(noExport()).toBeUndefined();
});

it('names the file after the scene, the seed and the size, and says the length and the size of the film', async () => {
  const { app, film, fileName, loadPreset, planned } = await fresh();
  loadPreset('closed-rim');
  app.settings.seed = 12;
  expect(fileName()).toBe('physarum-closed-rim-seed12-2160p60.mp4');
  film.size = 'square';
  expect(fileName()).toBe('physarum-closed-rim-seed12-square-2160x2160p60.mp4');
  film.size = 'uhd';
  expect(planned()).toEqual({ film: '60 pictures per second, 3,600 steps', file: 'MP4, about 450 MB' });
  film.start = 'now';
  expect(planned().film).toBe('60 pictures per second, 3,598 steps');
});

it('gives a text for YouTube, with the credit of the rails while they show', async () => {
  const { app, loadPreset, youTubeText } = await fresh();
  loadPreset('city-paris');
  expect(youTubeText()).toContain('https://example.org/#s=1');
  expect(youTubeText()).not.toContain('OpenStreetMap');
  app.rails = true;
  expect(youTubeText()).toContain('OpenStreetMap');
});

it('keeps the grid once the card is open, and stays open while a film is made', async () => {
  const { app, closeVideo, openVideo } = await fresh();
  openVideo();
  expect([app.video, app.gridPicked]).toEqual([true, true]);
  app.filming = true;
  closeVideo();
  expect(app.video).toBe(true);
  app.filming = false;
  closeVideo();
  expect(app.video).toBe(false);
});
