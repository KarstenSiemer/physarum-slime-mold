// The runner of check.gpu.test.ts: CHECK_JOBS is a list of jobs, CHECK_OUT the folder of the results, which must be new.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import vite from '../../../vite.config.ts';
import { browser } from '../../../vitest.config.ts';

const { CHECK_OUT: out, CHECK_JOBS: list } = process.env;
if (!out || !list) throw new Error('set CHECK_JOBS and CHECK_OUT');
/** The circuits that scenes.ts wrote, beside the list of jobs. */
const book = join(dirname(list), 'circuits.json');
mkdirSync(out, { recursive: true });
const commands = {
  jobs: () => JSON.parse(readFileSync(list, 'utf8')) as unknown,
  book: () => JSON.parse(readFileSync(book, 'utf8')) as unknown,
  row(_: unknown, text: string) {
    appendFileSync(join(out, 'rows.jsonl'), `${text}\n`);
  },
  put(_: unknown, name: string, text: string) {
    writeFileSync(join(out, name), Buffer.from(text, 'base64'));
  },
};
if (existsSync(join(out, 'rows.jsonl'))) throw new Error(`${out} holds results already`);
// Apart from the config: the types of the browser options do not know `api`.
const own = { ...browser(), api: { port: 4286 }, commands };
export default mergeConfig(
  vite,
  defineConfig({
    cacheDir: join(out, '..', 'vite-cache-check'),
    test: { include: ['research/light-circuits/check/check.gpu.test.ts'], fileParallelism: false, browser: own },
  }),
);
