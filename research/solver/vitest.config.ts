// The runner of this folder: the one of research/, with a command that adds base64 text to a file. The output lies in out/, outside the repository.
import { appendFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../vitest.config.ts';

const append = (_: unknown, path: string, text: string, fresh: boolean) => {
  mkdirSync(dirname(path), { recursive: true });
  if (fresh) rmSync(path, { force: true });
  appendFileSync(path, Buffer.from(text, 'base64'));
};

export default mergeConfig(base, defineConfig({ test: { browser: { commands: { append } } } }));
