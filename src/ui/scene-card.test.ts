// The lines of the strains on the card of a scene, drawn without a browser.
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { RuleSet } from '../model/params';
import { presetById } from '../model/presets';
import { strainNumbers } from '../model/scene';
import SceneCard from './SceneCard.svelte';
import { addStrain, app, loadPreset } from './state.svelte';

const sceneById = (id: string) => {
  const p = presetById(id);
  if (!p) throw new Error(`no scene ${id}`);
  return p;
};

/** The text of a piece of HTML: what stands outside its tags and the marks of Svelte. */
const textOf = (html: string) =>
  `>${html}`
    .split('<')
    .map((part) => part.slice(part.indexOf('>') + 1))
    .join('')
    .trim();

/** The text of each strain on the card, without its letter. */
function lines() {
  const list = /<ul[^>]*aria-label="Strains">(.*?)<\/ul>/s.exec(render(SceneCard).body)?.[1] ?? '';
  return [...list.matchAll(/<\/strong>(.*?)<\/span>/gs)].map((m) => textOf(m[1] ?? ''));
}
const numbers = (i: number) => `${strainNumbers(app.settings, i, sceneById(app.scene).env)}.`;

// The role of a single strain names rules of the scene of today, as "Runs in thick tubes". Another version of the scene has
// not got these rules, so its line has the numbers alone (ADR 0147).
it.each<[string, RuleSet, RuleSet]>([
  ['snail-maze', 'extended', 'jones'],
  ['shortest-path', 'jones', 'extended'],
  ['tokyo-light', 'joined', 'jones'], // today on Extended
])('names the role of the one strain of %s on the scene of today only', (id, ...others) => {
  const [role] = sceneById(id).strainRoles;
  if (!role) throw new Error('no role');
  loadPreset(id);
  expect(lines()).toEqual([`${role}: ${numbers(0)}`]);
  for (const version of others) {
    loadPreset(id, version);
    expect(app.sceneVersion).toBe(version);
    expect(lines(), version).toEqual([numbers(0)]);
  }
  loadPreset(id);
  expect(lines()).toEqual([`${role}: ${numbers(0)}`]);
});

it('names a strain that the user added to another version of a scene', () => {
  loadPreset('snail-maze', 'extended');
  addStrain();
  expect(lines()).toEqual([numbers(0), `Added strain: ${numbers(1)}`]);
});

// The roles of several strains tell them apart, and they are true in every version.
it('keeps the roles of a scene with more strains in another version', () => {
  const roles = sceneById('two-networks').strainRoles;
  expect(roles).toHaveLength(2);
  for (const version of [undefined, 'joined'] as const) {
    loadPreset('two-networks', version);
    expect([app.sceneVersion, app.settings.strains.length]).toEqual([version, 2]);
    expect(lines()).toEqual(roles.map((role, i) => `${role}: ${numbers(i)}`));
  }
});
