import { existsSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { presetById } from '../model/presets';
import { NEBULA_ID, pictureOf, SCENE_PICTURES } from './scene-pictures';

const FOLDER = 'src/ui/scene-pictures';

describe('the twelve pictures of the dialog Scenes', () => {
  it('are of scenes that exist, one each, and of the view Nebula', () => {
    expect(SCENE_PICTURES).toHaveLength(12);
    expect(new Set(SCENE_PICTURES.map((p) => p.id)).size).toBe(12);
    for (const { id } of SCENE_PICTURES) if (id !== NEBULA_ID) expect(presetById(id), id).toBeDefined();
  });

  it('have a file each, no file is left over, and together they stay below 500 kB', () => {
    for (const { id } of SCENE_PICTURES) {
      expect(existsSync(`${FOLDER}/${id}.webp`), id).toBe(true);
      expect(pictureOf(id), id).toBeTruthy();
    }
    const files = readdirSync(FOLDER);
    expect(files).toHaveLength(12);
    expect(files.reduce((sum, f) => sum + statSync(`${FOLDER}/${f}`).size, 0)).toBeLessThan(500_000);
  });
});
