// Counts the code lines that hold a fixed four for the strains. Reads only.
// Usage: node --import ./research/flow/register.mjs research/strains/four-places.ts [list]
// It searches for patterns, so it can miss a place or count a line that needs no change. It skips comment lines.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const PATTERNS = [
  /MAX_STRAINS/,
  /(bits(Of\([a-z]+\))?|\)) & 3u?\b/, // the two bits of the strain
  /&= 3\b|& 7\b/, // the same on the CPU: strain and alive
  /\battraction\b/,
  /\bstrainEnds?\b|\bstartEnds?\b/,
  /flowMemory[123]|flowPressure[123]|\brates[123]|pressure[123]\b/, // one sampler per strain on WebGL2
  /counts\[|\bcounts\b.*vec4/, // four counts per cell
  /\btally\b/,
  /strainBins|strainLocal|strainWhites/,
  /\.x \+ \w+\.y \+ \w+\.z \+ \w+\.w/, // the sum over the strains
  /colors: array|colors\[/,
  /P\.\w+\[s\]|P\.\w+\[int\(/, // a setting of a strain, one lane of a vec4
  /array<vec4f, 8>|array<atomic<u32>, 40>/,
  /textureNumLayers\(memory\), 4u/,
  /1u? << s\b|1u << \(/, // a bit per strain in the territory
];

const group = (p: string) => {
  if (/\.(test|spec)\.ts$/.test(p)) return 'tests';
  if (p.endsWith('.wgsl')) return 'WGSL';
  if (p.includes('/glsl/')) return 'GLSL';
  if (p.endsWith('-reference.ts') || p.endsWith('cpu-backend.ts')) return 'CPU references';
  if (p.includes('src/engine/')) return 'engine TypeScript';
  if (p.includes('src/model/')) return 'model';
  return 'UI';
};

type Hit = [line: number, text: string];
const groups: Record<string, [file: string, hits: Hit[]][]> = {};
for (const path of [...walk(join(root, 'src')), ...walk(join(root, 'tests'))]) {
  if (!/\.(ts|svelte|wgsl|glsl|frag|vert)$/.test(path)) continue;
  const p = relative(root, path);
  const lines = readFileSync(path, 'utf8').split('\n');
  const hits = lines
    .map((line, i): Hit => [i + 1, line.trim()])
    .filter(([, l]) => !/^(\/\/|\*|\/\*)/.test(l) && PATTERNS.some((re) => re.test(l)));
  if (hits.length) (groups[group(p)] ??= []).push([p, hits]);
}
for (const [name, files] of Object.entries(groups)) {
  const sum = files.reduce((n, [, hits]) => n + hits.length, 0);
  console.log(`${name}: ${files.length} files, ${sum} lines`);
  for (const [p, hits] of files) {
    console.log(`  ${hits.length}\t${p}`);
    if (process.argv[2] === 'list') for (const [n, l] of hits) console.log(`      ${n}: ${l.slice(0, 120)}`);
  }
}
