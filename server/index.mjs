import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db.mjs';
import { createApi } from './http.mjs';

const dist = fileURLToPath(new URL('../dist', import.meta.url));
const entry = resolve(dist, 'index.html');
if (!existsSync(entry)) {
  console.error('Build the prototype with npm run build before starting it.');
  process.exit(1);
}

const db = openDatabase();
const api = createApi(db, { allowReset: true });
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
};

const server = createServer((req, res) => {
  if (req.url.startsWith('/api/')) return void api(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  } catch {
    return res.writeHead(400).end();
  }
  const path = pathname === '/' ? entry : resolve(dist, `.${pathname}`);
  if (relative(dist, path).startsWith('..') || !existsSync(path) || !statSync(path).isFile()) return res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': types[extname(path)] ?? 'application/octet-stream',
    'Cache-Control': path === entry ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(path);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
});

const port = Number(process.env.RELIEFFLOW_PORT ?? 4173);
server.listen(port, '127.0.0.1', () => console.log(`ReliefFlow is ready at http://127.0.0.1:${server.address().port}`));
server.once('close', () => db.close());
