// The twelve pictures of the dialog Scenes (ADR 0125): one of each kind first. research/look/scene-pictures.mjs makes
// the files again.

/** The view Nebula has a picture too. It is no scene. */
export const NEBULA_ID = 'nebula';

export interface ScenePicture {
  /** Id of the preset, or NEBULA_ID. */
  id: string;
  /** What one sees, in a few words. */
  line: string;
}

export const SCENE_PICTURES: readonly ScenePicture[] = [
  { id: 'three-networks', line: 'Three rivals weave their nets.' },
  { id: 'closed-rim', line: 'A net grows behind its rim.' },
  { id: 'two-of-three', line: 'Slime is the wire, light the switch.' },
  { id: 'maze', line: 'It joins two foods.' },
  { id: 'siege', line: 'Red tubes cut the others apart.' },
  { id: NEBULA_ID, line: 'Fly through a glowing web.' },
  { id: 'wide-weave', line: 'Three nets that never merge.' },
  { id: 'city-paris', line: 'Slime against the real rails.' },
  { id: 'rival-networks', line: 'Two colonies fight for food.' },
  { id: 'cyclones', line: 'Balls spin in a honeycomb.' },
  { id: 'snail-maze', line: 'Round and round to the middle.' },
  { id: 'food-ring', line: 'One colony joins nine foods.' },
];

const files = import.meta.glob<string>('./scene-pictures/*.webp', { eager: true, query: '?url', import: 'default' });

/** The address of the picture of a scene. The browser loads it when an image with it is in the page. */
export const pictureOf = (id: string) => files[`./scene-pictures/${id}.webp`];
