// The runner of run.gpu.test.ts: it can write files, and it has a module cache and a port of its own.
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../worlds/joined/vitest.config.ts';

const own = { api: { port: 4291 } };
export default mergeConfig(
  base,
  defineConfig({ cacheDir: 'research/worlds/out/switches/vite-cache', test: { browser: own as object } }),
);
