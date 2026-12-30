// The runner of run.gpu.test.ts: the one of research/worlds/joined/, which can write files, with a module cache and a port
// of its own.
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../worlds/joined/vitest.config.ts';

const own = { api: { port: Number(process.env.OM_PORT ?? 4311) } };
export default mergeConfig(
  base,
  defineConfig({
    cacheDir: `research/one-model/out/vite-cache-${process.env.OM_PORT ?? '4311'}`,
    test: { browser: own as object },
  }),
);
