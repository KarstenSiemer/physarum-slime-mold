// The runner of check.gpu.test.ts: CHECK_JOBS is a list of jobs, CHECK_OUT the folder of the results.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import vite from '../../../../vite.config.ts';
import { browser } from '../../../../vitest.config.ts';

const { CHECK_OUT: out, CHECK_JOBS: list } = process.env;
if (!out || !list) throw new Error('set CHECK_JOBS and CHECK_OUT');
mkdirSync(out, { recursive: true });
const commands = {
  jobs: () => JSON.parse(readFileSync(list, 'utf8')) as unknown,
  put(_: unknown, name: string, text: string) {
    writeFileSync(join(out, name), Buffer.from(text, 'base64'));
  },
  row(_: unknown, text: string) {
    appendFileSync(join(out, 'rows.jsonl'), `${text}\n`);
  },
};
// Apart from the config: the types of the browser options do not know `api`.
const own = { ...browser(), api: { port: Number(process.env.CHECK_PORT ?? 4243) }, commands };
export default mergeConfig(
  vite,
  defineConfig({
    cacheDir: join(out, '..', `cache-${process.env.CHECK_PORT ?? '4243'}`),
    test: {
      include: ['research/circuits/app/check/check.gpu.test.ts'],
      browser: own,
    },
  }),
);
