// The site and its Editor running on this machine, as they run on Cloudflare: the built files (dist/), served as
// wrangler.jsonc says, and the Editor's addresses answered by the very Worker (worker/index.js), which talks to a
// stand-in GitHub (./github-stand-in.js) holding a copy of the repository. Nobody signs in with GitHub here: a browser
// without a sign-in is given a lab member's, sealed as the Worker seals one (signedInAs gives another's). Each deploy is
// the stand-in's too (finishRunsAfter). For the Editor's browser tests, and for trying the Editor without touching the
// real repository (`npm run edit`).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { handle } from '../../worker/index.js';
import { readCookie, seal } from '../../worker/session.js';
import { standInGitHub, USERS } from './github-stand-in.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain',
};

/** The key this machine seals sign-ins with. */
export const SESSION_KEY = 'the key this machine seals sign-ins with';
/** How the Worker's static files are served (wrangler.jsonc `assets`), as Cloudflare reads it. */
export function assetSettings() {
  const text = fs.readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
  // JSON with comments: whole-line comments and trailing commas, which is all wrangler.jsonc has
  const json = text.replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1');
  const {
    html_handling = 'auto-trailing-slash',
    not_found_handling = 'none',
    run_worker_first = false,
  } = JSON.parse(json).assets ?? {};
  return { htmlHandling: html_handling, notFound: not_found_handling, workerFirst: run_worker_first };
}

/** Whether a request for `pathname` goes to the Worker before the static files (run_worker_first: true, or patterns). */
export function goesToWorker(pathname, workerFirst) {
  if (typeof workerFirst === 'boolean') return workerFirst;
  return workerFirst.some((pattern) =>
    pattern.endsWith('*') ? pathname.startsWith(pattern.slice(0, -1)) : pathname === pattern,
  );
}

/**
 * The rules of a _headers file, as Cloudflare reads it: a path (`*` stands for any text) on a line of its own, then the
 * headers for every address that matches it, indented. An address matching several rules gets the headers of each.
 */
export function headerRules(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = line
        .trim()
        .split('*')
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*');
      rules.push({ match: new RegExp(`^${pattern}$`), headers: [] });
    } else {
      const colon = line.indexOf(':');
      rules.at(-1).headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
    }
  }
  return rules;
}

/**
 * The built site and its Editor (dist/), answered the way Cloudflare's static files are. With tidy addresses (any
 * html_handling but "none"), a folder's index.html is answered with a redirect to the folder (/edit/index.html →
 * /edit/), the folder with its index.html, and a folder named without its slash with a redirect to it. With
 * not_found_handling "404-page", an address with nothing there gets the site's 404.html.
 */
function assets(dir, { htmlHandling, notFound }) {
  const tidy = htmlHandling !== 'none';
  const fileAt = (pathname) => {
    const file = path.join(dir, decodeURIComponent(pathname));
    return file.startsWith(dir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
  };
  // _headers is read by Cloudflare, never served
  const rules = fileAt('/_headers') ? headerRules(fs.readFileSync(fileAt('/_headers'), 'utf8')) : [];
  const serve = (file, status = 200, pathname = '') => {
    const headers = new Headers({ 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    for (const rule of rules)
      if (rule.match.test(pathname)) for (const [name, value] of rule.headers) headers.append(name, value);
    return new Response(fs.readFileSync(file), { status, headers });
  };
  return {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === '/_headers') return new Response('Not found', { status: 404 });
      if (tidy && pathname.endsWith('/index.html'))
        return new Response(null, { status: 307, headers: { location: pathname.slice(0, -'index.html'.length) } });
      if (tidy && pathname.endsWith('/') && fileAt(`${pathname}index.html`))
        return serve(fileAt(`${pathname}index.html`), 200, pathname);
      if (tidy && !path.extname(pathname) && fileAt(`${pathname}/index.html`))
        return new Response(null, { status: 307, headers: { location: `${pathname}/` } });
      const file = fileAt(pathname);
      if (file) return serve(file, 200, pathname);
      if (notFound === '404-page' && fileAt('/404.html')) return serve(fileAt('/404.html'), 404, pathname);
      return new Response('Not found', { status: 404 });
    },
  };
}

/**
 * A throwaway copy of the git repository at `root`, made in a new folder under `parent`, its `main` one commit holding
 * the files `root` has checked out and those staged: the Editor is tried on the site as it is on this machine. Returns
 * the copy's folder.
 */
export function copyOfRepository(root, parent, prefix = 'lab-editor-repo-') {
  const copy = fs.mkdtempSync(path.join(parent, prefix));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Maintainer',
    GIT_AUTHOR_EMAIL: 'maintainer@example.edu',
    GIT_COMMITTER_NAME: 'Maintainer',
    GIT_COMMITTER_EMAIL: 'maintainer@example.edu',
  };
  // the index as it stands (commits and staged changes), without touching the real one
  const tree = execFileSync('git', ['write-tree'], { cwd: root }).toString().trim();
  execFileSync('git', ['clone', '--quiet', '--shared', '--no-checkout', root, copy]);
  execFileSync('git', ['fetch', '--quiet', root, 'HEAD'], { cwd: copy });
  execFileSync('git', ['cat-file', '-e', tree], { cwd: root });
  // the staged tree's objects are in the real repository, which the clone shares (--shared)
  const commit = execFileSync('git', ['commit-tree', tree], { cwd: copy, env, input: 'The site' }).toString().trim();
  execFileSync('git', ['update-ref', 'refs/heads/main', commit], { cwd: copy });
  execFileSync('git', ['symbolic-ref', 'HEAD', 'refs/heads/main'], { cwd: copy });
  return copy;
}

/** The cookie a browser signed in with `token` (one of the stand-in's USERS) carries, as { name, value }. */
export async function signedInAs(token = 'member-token') {
  const { login, name } = USERS[token];
  return { name: 'editor_session', value: await seal({ access: token, accessUntil: null, login, name }, SESSION_KEY) };
}

/**
 * Serves the site and its Editor built in `siteDir` (dist/, the Editor in dist/edit/), as Cloudflare does: the Editor's
 * addresses answered by the Worker, the rest by the built files. Its Draft is kept in the git repository at `repoDir`
 * (through a stand-in GitHub). Resolves to { url, github, env, close }. With `finishRunsAfter` (ms), each run of the deploy
 * workflow finishes by itself after that long, as on GitHub.
 */
export async function startEditor({ siteDir, repoDir, port = 0, finishRunsAfter = null, settings = {} }) {
  const github = await standInGitHub(repoDir);
  const served = assetSettings();
  const files = assets(path.resolve(siteDir), served);
  const env = {
    ...github.env,
    GITHUB_CLIENT_ID: 'stand-in',
    GITHUB_CLIENT_SECRET: 'stand-in',
    SESSION_KEY,
    ASSETS: files,
    ...settings,
  };
  const deps = {};
  const member = await signedInAs('member-token');
  let runs = null;
  if (finishRunsAfter !== null) {
    runs = setInterval(() => {
      const due = github.runs.some(
        (r) => r.status !== 'completed' && (r.seen ??= Date.now()) < Date.now() - finishRunsAfter,
      );
      if (due) github.finishRuns();
    }, 250);
  }

  const inFlight = new Set(); // requests still being answered: closing waits for them
  const server = http.createServer((req, res) => {
    const answering = answer(req, res).finally(() => inFlight.delete(answering));
    inFlight.add(answering);
  });
  async function answer(req, res) {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const url = `http://localhost:${server.address().port}${req.url}`;
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers))
        headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      if (!readCookie({ headers }, member.name))
        headers.set('cookie', [headers.get('cookie'), `${member.name}=${member.value}`].filter(Boolean).join('; '));
      const request = new Request(url, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
      });
      const response = goesToWorker(new URL(url).pathname, served.workerFirst)
        ? await handle(request, env, deps)
        : await files.fetch(request);
      const out = {};
      response.headers.forEach((value, name) => {
        if (name !== 'set-cookie') out[name] = value;
      });
      const cookies = response.headers.getSetCookie();
      // the cookies are for https; this machine serves http
      if (cookies.length) out['set-cookie'] = cookies.map((c) => c.replace(/; Secure/, ''));
      res.writeHead(response.status, out);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      // the browser went away mid-request (a test ending): nobody to answer
      if (!res.headersSent) console.error(error);
      res.destroy();
    }
  }
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return {
    url: `http://localhost:${server.address().port}`,
    github,
    env,
    async close() {
      clearInterval(runs);
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await Promise.allSettled(inFlight);
      await github.close();
    },
  };
}
