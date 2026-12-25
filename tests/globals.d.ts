import type { Engine } from '../src/engine/engine';
import type { Running } from '../src/nebula/kinds';

declare global {
  /** Debug handle set by App.svelte. */
  var physarum: Engine | undefined;
  /** Debug handle of the open view, set by src/nebula/Nebula.svelte. */
  var nebula: Running | undefined;
}

export {};
