// The runner of run.gpu.test.ts. It reads the jobs from STRAINS_JOBS and writes into STRAINS_OUT, and it has a module
// cache of its own, so that another campaign beside it keeps its modules.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import vite from '../../vite.config.ts';
import { browser } from '../../vitest.config.ts';

const { STRAINS_OUT: out, STRAINS_JOBS: list } = process.env;
if (!out || !list) throw new Error('set STRAINS_JOBS to a list of jobs and STRAINS_OUT to the output folder');
const results = join(out, 'results.jsonl');
for (const dir of ['pics', 'fields']) mkdirSync(join(out, dir), { recursive: true });

const named = (text: string) => (JSON.parse(text) as { name: string }).name;

const commands = {
  /** The jobs that have no result yet: a run that stopped goes on where it was. */
  jobs() {
    const done = new Set(
      existsSync(results) ? readFileSync(results, 'utf8').split('\n').filter(Boolean).map(named) : [],
    );
    const all = JSON.parse(readFileSync(list, 'utf8')) as { name: string }[];
    const names = new Set<string>();
    for (const { name } of all) {
      if (!/^[\w.+-]+$/.test(name)) throw new Error(`a name is a file name: letters, digits and . + - _, not ${name}`);
      if (names.has(name)) throw new Error(`two jobs have the name ${name}`);
      names.add(name);
    }
    return {
      jobs: all.filter((j) => !done.has(j.name)),
      minutes: Number(process.env.STRAINS_MINUTES ?? 600),
      keep: process.env.STRAINS_KEEP === '1',
      side: Number(process.env.STRAINS_SIDE ?? 384),
      flat: process.env.STRAINS_PICS === '0',
    };
  },
  put(_: unknown, name: string, text: string) {
    writeFileSync(join(out, name), Buffer.from(text, 'base64'));
  },
  row(_: unknown, text: string) {
    appendFileSync(results, `${text}\n`);
  },
};

export default mergeConfig(
  vite,
  defineConfig({
    cacheDir: join(out, '..', 'vite-cache'),
    test: {
      include: ['research/strains/run.gpu.test.ts'],
      fileParallelism: false,
      browser: { ...browser(), commands },
    },
  }),
);
