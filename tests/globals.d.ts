import type { Engine } from '../src/engine/engine';
import type { Running } from '../src/nebula/kinds';

declare global {
  /** Debug handle set by App.svelte. */
  var physarum: Engine | undefined;
  /** Debug handle of the nebula that shows, set by src/nebula/Nebula.svelte and by src/nebula/stage.ts for the show. */
  var nebula: Running | undefined;
}

export {};
