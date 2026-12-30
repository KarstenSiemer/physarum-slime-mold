// A small static server for the tools: strips the types of .ts and gives `file?raw` as a module with the text, as Vite
// does. So the modules of src/nebula/rim run without a change. POST /put?file=... takes the bytes of a page.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.ts': 'text/javascript', '.js': 'text/javascript' };
export function serve(root, port, put) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST') {
      const parts = [];
      for await (const p of req) parts.push(p);
      await put(url.searchParams, Buffer.concat(parts));
      return void res.writeHead(200).end();
    }
    if (url.pathname === '/')
      return void res
        .writeHead(200, { 'content-type': 'text/html' })
        .end('<!doctype html><title>rim</title><canvas></canvas>');
    // /v3/src/... is /src/... again: another address makes the browser load a changed module anew.
    let file = join(root, normalize(url.pathname.replace(/^\/v\d+\//, '/')));
    if (!existsSync(file) && existsSync(`${file}.ts`)) file += '.ts';
    if (!file.startsWith(root) || !existsSync(file)) return void res.writeHead(404).end();
    const raw = url.searchParams.has('raw');
    let body = readFileSync(file);
    if (raw) body = `export default ${JSON.stringify(body.toString())}`;
    else if (extname(file) === '.ts') body = stripTypeScriptTypes(body.toString());
    res.writeHead(200, {
      'content-type': raw ? 'text/javascript' : (TYPES[extname(file)] ?? 'text/plain'),
      'cache-control': 'no-store',
    });
    res.end(body);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}
