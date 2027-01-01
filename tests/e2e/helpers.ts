import type { Page } from '@playwright/test';
import { defaultSettings, defaultStrain, ruleSet, type Settings } from '../../src/model/params';
import { shapeRevision, type Preset } from '../../src/model/presets';
import { encodeLink, encodeSettings } from '../../src/model/url';

/** Collects console errors and uncaught exceptions; a test fails if any appear. */
export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** A shared link; by default a small scene, so tests also run fast on SwiftShader (a CPU rasteriser) in CI. */
export async function smallScene(patch: Partial<Settings> = {}) {
  const s: Settings = {
    ...defaultSettings(),
    resolution: 512,
    density: 0.5,
    speed: 240,
    strains: [defaultStrain(0), defaultStrain(1)],
    layout: 'bands',
    ...patch,
  };
  return `/#s=${await encodeSettings(s)}`;
}

/**
 * The link of a scene with its food, light and walls, and `patch` on top of its settings. With beforeMove() of
 * src/model/before.ts it opens the version of before the scene moved to another model. `query`: `?backend=webgl2`.
 */
export async function sceneLink(p: Preset, patch: Partial<Settings> = {}, query = '') {
  const s = p.settings();
  const { hash } = await encodeLink(
    { ...s, ...patch },
    {
      scene: p.id,
      revision: shapeRevision(p),
      origins: s.strains.map((_, i) => i),
      shapes: p.env?.map(() => true) ?? [],
      strokes: [],
      ...(p.earlier && { rules: ruleSet(s) }),
    },
  );
  return `/${query}#${hash}`;
}

export async function openSmallScene(page: Page) {
  await page.goto(await smallScene());
  await page.waitForFunction(() => (globalThis.physarum?.sim.step ?? 0) > 5, undefined, { timeout: 120_000 });
}

/**
 * Waits until the engine has painted every stroke made so far. A tool only records its strokes, and the next frame
 * paints them (Engine.frame()). While the GPU is behind, the loop runs no frame (Engine.tick()): a wait for two
 * animation frames read the environment before the end of a drag on a slow runner of CI (2026-12-24).
 */
export const strokesPainted = (page: Page) =>
  page.waitForFunction(() => globalThis.physarum?.allPainted === true, undefined, { timeout: 120_000 });

/** A place on the disk for the film, without the dialog; and with `madeUp` an encoder that gives four bytes per picture. */
export const standIns = (page: Page, madeUp: boolean) =>
  page.addInitScript((madeUp) => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('film.mp4', { create: true });
      Object.assign(g, { filmName: suggestedName, filmHandle: handle });
      return handle;
    };
    if (!madeUp) return;
    const small = new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true });
    const brightest: number[] = [];
    g.filmLight = brightest;
    g.VideoEncoder = class extends EventTarget {
      static isConfigSupported = () => Promise.resolve({ supported: true });
      state = 'unconfigured';
      encodeQueueSize = 0;
      constructor(private readonly init: VideoEncoderInit) {
        super();
      }
      configure() {
        this.state = 'configured';
      }
      encode(picture: VideoFrame, options?: VideoEncoderEncodeOptions) {
        const { timestamp } = picture;
        small?.drawImage(picture, 0, 0, 8, 8);
        brightest.push(Math.max(...(small?.getImageData(0, 0, 8, 8).data.filter((_, i) => i % 4 < 3) ?? [])));
        const chunk = { type: options?.keyFrame ? 'key' : 'delta', timestamp, byteLength: 4, copyTo: () => undefined };
        const description = Uint8Array.of(1, 100, 0, 52).buffer;
        this.init.output(chunk as unknown as EncodedVideoChunk, {
          decoderConfig: { codec: 'avc1.640034', description },
        });
      }
      flush() {
        return Promise.resolve();
      }
      close() {
        this.state = 'closed';
      }
    };
    const sound = { parts: 0, samples: 0, loudest: 0 };
    g.filmSound = sound;
    g.AudioEncoder = class {
      static isConfigSupported = () => Promise.resolve({ supported: true });
      state = 'unconfigured';
      constructor(private readonly init: AudioEncoderInit) {}
      configure() {
        this.state = 'configured';
      }
      encode(part: AudioData) {
        const left = new Float32Array(part.numberOfFrames);
        part.copyTo(left, { planeIndex: 0 });
        sound.parts++;
        sound.samples += left.length;
        sound.loudest = Math.max(sound.loudest, ...left);
        const chunk = { byteLength: 4, copyTo: () => undefined } as unknown as EncodedAudioChunk;
        const description = Uint8Array.of(17, 144);
        this.init.output(chunk, {
          decoderConfig: { codec: 'mp4a.40.2', sampleRate: 48_000, numberOfChannels: 2, description },
        });
      }
      flush() {
        return Promise.resolve();
      }
      close() {
        this.state = 'closed';
      }
    };
  }, madeUp);

/** The film that standIns() took: its name, its size and its first letters. */
export const saved = (page: Page) =>
  page.evaluate(async () => {
    const g = globalThis as unknown as { filmName: string; filmHandle: FileSystemFileHandle };
    const file = await g.filmHandle.getFile();
    const head = String.fromCharCode(...new Uint8Array(await file.slice(4, 8).arrayBuffer()));
    return { name: g.filmName, size: file.size, head };
  });
