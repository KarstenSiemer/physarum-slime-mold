// Turns the pictures of lattice.gpu.test.ts (base64 text) into PNG files beside them, or into a folder given as the
// first argument: node research/start-scene/pictures.mjs [folder]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const from = 'research/start-scene/out';
const to = process.argv[2] ?? from;
mkdirSync(to, { recursive: true });
for (const file of readdirSync(from).filter((f) => f.endsWith('.png.b64'))) {
  writeFileSync(join(to, file.replace(/\.b64$/, '')), Buffer.from(readFileSync(join(from, file), 'utf8'), 'base64'));
}
