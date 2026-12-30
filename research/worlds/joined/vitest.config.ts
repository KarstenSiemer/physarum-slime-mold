// The runner of run.gpu.test.ts: the one of research/, with a command that writes a file anywhere (the big output lies
// outside the repository). `text` is base64 with `binary`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { defineConfig, mergeConfig } from 'vitest/config';
import base from '../../vitest.config.ts';

const save = (_: unknown, path: string, text: string, binary: boolean) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, binary ? Buffer.from(text, 'base64') : text);
};

export default mergeConfig(base, defineConfig({ test: { browser: { commands: { save } } } }));
