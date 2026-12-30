// The runner of run.gpu.test.ts: GATE_JOBS is a list of jobs, GATE_OUT the folder of the results. A module cache of its own.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import vite from '../../../vite.config.ts';
import { browser } from '../../../vitest.config.ts';

const { GATE_OUT: out, GATE_JOBS: list } = process.env;
if (!out || !list) throw new Error('set GATE_JOBS and GATE_OUT');
mkdirSync(out, { recursive: true });
const commands = {
  jobs: () => JSON.parse(readFileSync(list, 'utf8')) as unknown,
  put(_: unknown, name: string, text: string) {
    writeFileSync(join(out, name), Buffer.from(text, 'base64'));
  },
  row(_: unknown, text: string) {
    appendFileSync(join(out, 'results.jsonl'), `${text}\n`);
  },
};
// Apart from the config: the types of the browser options do not know `api`.
const own = { ...browser(), api: { port: Number(process.env.GATE_PORT ?? 4241) }, commands };
export default mergeConfig(
  vite,
  defineConfig({
    cacheDir: join(out, '..', 'vite-cache'),
    test: {
      include: ['research/circuits/app/run.gpu.test.ts'],
      fileParallelism: false,
      browser: own,
    },
  }),
);
