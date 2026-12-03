/**
 * The site on this computer while you work on it: builds it, serves it at http://localhost:4321, and rebuilds and
 * reloads the page whenever a file of the site changes. A content file with a problem shows the problem in the page
 * instead of the site, until it is fixed.
 *
 * Run with: npm run dev
 */
import { watch } from 'node:fs';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escape } from '../lib/html.js';
import { build } from './build.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, '.cache/dev');
const port = Number(process.env.PORT) || 4321;
/** The folders a change in rebuilds the site. */
const WATCHED = ['content', 'data', 'lib', 'styles', 'browser', 'assets', 'public', 'scripts'];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Open pages waiting to be told to reload. */
const listeners = new Set();
/** The last build's problem, shown in place of every page until a build succeeds. */
let failure = null;

const RELOADER = `<script>new EventSource('/__reload').onmessage = () => location.reload();</script>`;

async function rebuild() {
  try {
    await build({ root, outDir, editor: false });
    failure = null;
  } catch (error) {
    failure = error;
    console.error(error.name === 'ContentError' ? `\n${error.message}\n` : error);
  }
  for (const response of listeners) response.write('data: reload\n\n');
}

let pending = null;
let again = false;
/** Rebuilds once for a burst of changes (saving a file can touch it several times). */
function scheduleRebuild() {
  if (pending) return void (again = true);
  pending = new Promise((resolve) => setTimeout(resolve, 80)).then(rebuild).finally(() => {
    pending = null;
    if (again) {
      again = false;
      scheduleRebuild();
    }
  });
}

function fileFor(pathname) {
  let file;
  try {
    file = join(outDir, decodeURIComponent(pathname));
  } catch {
    return null; // not a valid address (/%E0): no such page
  }
  // inside the built site, not beside it (.cache/dev-other starts with .cache/dev)
  if (file !== outDir && !file.startsWith(outDir + sep)) return null;
  if (existsSync(file) && statSync(file).isDirectory()) return join(file, 'index.html');
  if (!existsSync(file) && existsSync(join(file, 'index.html'))) return join(file, 'index.html');
  return existsSync(file) ? file : null;
}

createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (pathname === '/__reload') {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    listeners.add(response);
    request.on('close', () => listeners.delete(response));
    return;
  }
  if (failure) {
    response.writeHead(500, { 'content-type': TYPES['.html'] });
    return response.end(
      `<!DOCTYPE html><title>The site can't be built</title><body style="font:16px/1.5 system-ui;margin:2rem;max-width:60rem">` +
        `<h1>The site can't be built</h1><pre style="white-space:pre-wrap">${escape(failure.message)}</pre>${RELOADER}`,
    );
  }
  const file = fileFor(pathname);
  const status = file ? 200 : 404;
  const served = file ?? join(outDir, '404.html');
  const type = TYPES[extname(served)] ?? 'application/octet-stream';
  response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  const body = readFileSync(served);
  response.end(type.startsWith('text/html') ? body.toString().replace('</body>', `${RELOADER}</body>`) : body);
}).listen(port, async () => {
  await rebuild();
  console.log(`The site is at http://localhost:${port}`);
  for (const folder of WATCHED) watch(join(root, folder), { recursive: true }, scheduleRebuild);
});
