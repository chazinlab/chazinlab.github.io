// The Editor's Worker (worker/index.js), answering as it does on Cloudflare, against a stand-in GitHub holding a copy
// of the site's real content: signing in, the Draft, pictures, Publish, Undo publish and Discard, and what it refuses.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { handle } from '../worker/index.js';
import { seal } from '../worker/session.js';
import { join } from 'node:path';
import { standInGitHub, tempRepo, USERS } from './editor/github-stand-in.js';
import { fixtureSite } from './fixture-site.js';

const ORIGIN = 'https://editor.example.workers.dev';
const KEY = 'a test key';

// the fixture site (test/fixtures/site), not the real content, which lab members change with every Publish
const site = await fixtureSite();
process.on('exit', site.remove);

/** The site's content and publication list, as the repository holds them, with a photo and a figure. */
function siteFiles() {
  const files = { 'data/publications.json': readFileSync(join(site.root, 'data/publications.json')) };
  for (const entry of readdirSync(join(site.root, 'content'), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const path = `${entry.parentPath.slice(entry.parentPath.indexOf('content'))}/${entry.name}`;
    if (/\.(jpe?g|png)$/.test(entry.name) && !/(joshua-huang|NER-figure)\.jpg$/.test(path)) continue;
    files[path] = readFileSync(join(site.root, path));
  }
  return files;
}

const github = await standInGitHub(tempRepo(siteFiles()));
after(() => github.close());
const env = {
  ...github.env,
  GITHUB_CLIENT_ID: 'id',
  GITHUB_CLIENT_SECRET: 'secret',
  SESSION_KEY: KEY,
  ASSETS: { fetch: async () => new Response('<!doctype html>the Editor', { headers: { 'content-type': 'text/html' } }) },
};
const deps = {};

async function cookieFor(token) {
  const { login, name } = USERS[token];
  return `editor_session=${await seal({ access: token, accessUntil: null, login, name }, KEY)}`;
}
const member = await cookieFor('member-token');

/** A request to the Worker as the Editor's page sends it; resolves to { status, data, response }. */
async function call(method, path, body, { cookie = member, headers = {} } = {}) {
  const init = { method, headers: { cookie, origin: ORIGIN, 'x-editor': '1', ...headers } };
  if (body instanceof Uint8Array || typeof body === 'string') {
    init.body = body;
    // a browser always says how long what it sends is
    init.headers['content-length'] = String(Buffer.byteLength(body));
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
  }
  const response = await handle(new Request(`${ORIGIN}${path}`, init), env, deps);
  const type = response.headers.get('content-type') ?? '';
  return { status: response.status, data: type.includes('json') ? await response.json() : await response.text(), response };
}
const draft = async () => (await call('GET', '/api/draft')).data;

test('without a sign-in, the Editor sends you to GitHub and the API refuses', async () => {
  const page = await call('GET', '/edit/people/', undefined, { cookie: '' });
  assert.equal(page.status, 302);
  assert.match(
    page.response.headers.get('location'),
    /^https:\/\/github\.com\/login\/oauth\/authorize\?client_id=id&redirect_uri=https%3A%2F%2Feditor\.example\.workers\.dev%2Fauth%2Fcallback/,
  );
  assert.match(page.response.headers.get('set-cookie'), /editor_next=%2Fedit%2Fpeople%2F; Path=\/auth/);
  assert.equal((await call('GET', '/api/draft', undefined, { cookie: '' })).status, 401);
  assert.equal((await call('GET', '/api/draft', undefined, { cookie: 'editor_session=forged' })).status, 401);
});

test('GitHub asking to wait while signing someone in says so, and asks them to try again in a moment', async () => {
  const logged = [];
  const quiet = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const signIn = await handle(
      new Request(`${ORIGIN}/auth/callback?code=c&state=s`, { headers: { cookie: 'editor_state=s' } }),
      env,
      {
        // GitHub's token endpoint, rate limiting this address (as it did once after a burst of sign-ins)
        fetch: async () => new Response('Too many requests', { status: 429, headers: { 'retry-after': '60' } }),
      },
    );
    const text = await signIn.text();
    assert.equal(signIn.status, 503);
    assert.match(text, /GitHub asked the Editor to wait/);
    assert.match(text, /Sign in again/);
    // what GitHub said is kept in the Worker's log, to tell a limit from a refusal
    assert.match(logged.join('\n'), /429.*retry-after: 60/);
  } finally {
    console.error = quiet;
  }
});

test('signed in, any address under /edit/ is the Editor, sent with a policy that runs none of the content’s scripts', async () => {
  const page = await call('GET', '/edit/people/');
  assert.equal(page.status, 200);
  assert.equal(page.data, '<!doctype html>the Editor');
  assert.match(page.response.headers.get('content-security-policy'), /script-src 'self' 'wasm-unsafe-eval'/);
  assert.equal(page.response.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('the Draft holds the content as text, pictures as blobs, and the publication list', async () => {
  const { files, head, changed, editor, publishing } = await draft();
  assert.equal(head, github.head('main'));
  assert.deepEqual(changed, []);
  assert.equal(publishing, null);
  assert.deepEqual(editor, { login: 'lab-member', name: 'Lab Member' });
  assert.match(files['content/people/current/joshua-huang.md'], /^---\nname: 'Joshua Huang'/);
  assert.match(files['content/people/current/photos/joshua-huang.jpg'].sha, /^[0-9a-f]{40}$/);
  assert.equal(
    JSON.parse(files['data/publications.json']).length,
    JSON.parse(readFileSync(join(site.root, 'data/publications.json'))).length,
  );
});

test('a save goes onto the Draft branch as the person signed in; the site is untouched', async () => {
  const before = await draft();
  const main = github.head('main');
  const saved = await call('PUT', '/api/draft', {
    head: before.head,
    files: { 'content/pages/home.md': '---\ncaption: x\n---\n\nNew mission.\n' },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(github.head('draft'), saved.data.head);
  assert.equal(github.head('main'), main);
  assert.equal(github.read('draft', 'content/pages/home.md'), '---\ncaption: x\n---\n\nNew mission.\n');
  assert.match(
    github.git(['log', '-1', '--format=%an|%B', 'draft']),
    /^Lab Member\|Edit content\/pages\/home\.md\n\nEdited-with: the Editor\nEditor-action: save/,
  );
  const after = await draft();
  assert.deepEqual(after.changed, ['content/pages/home.md']);
  // the next save to an outdated Draft is turned away, so the other person's save is never lost
  const stale = await call('PUT', '/api/draft', { head: before.head, files: { 'content/pages/home.md': 'x' } });
  assert.deepEqual([stale.status, stale.data.error], [409, 'moved']);
  await call('POST', '/api/discard', { head: after.head });
});

test('the Editor changes only content files, and a picture only by removing it', async () => {
  const { head } = await draft();
  for (const [path, text] of [
    ['data/publications.json', '[]'],
    ['lib/content.js', 'x'],
    ['.github/workflows/deploy.yml', 'x'],
    ['content/people/current/photos/joshua-huang.jpg', 'not a picture'],
    ['content/people/current/../../../package.json', '{}'],
    ['content/people/current/photos/../../../../public/favicon.png', null],
    ['public/favicon.png', null],
  ]) {
    const saved = await call('PUT', '/api/draft', { head, files: { [path]: text } });
    assert.deepEqual([saved.status, saved.data.error], [400, 'path'], path);
  }
  // a picture put there by hand, not named as the Editor names its own, is removed as surely
  const removed = await call('PUT', '/api/draft', {
    head,
    files: { 'content/people/current/photos/joshua-huang.jpg': null, 'content/research/figures/NER-figure.jpg': null },
  });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  await call('POST', '/api/discard', { head: removed.data.head });
});

test('the Editor’s page is never passed on as a redirect, which would send the browser round for ever', async () => {
  const tidying = {
    ...env,
    ASSETS: { fetch: async () => new Response(null, { status: 307, headers: { location: '/edit/' } }) },
  };
  const response = await handle(new Request(`${ORIGIN}/edit/`, { headers: { cookie: member } }), tidying, deps);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('location'), null);
});

test('every address under /edit is the Editor’s one page, asked of the site’s files as its folder', async () => {
  const asked = [];
  const recording = {
    ...env,
    ASSETS: { fetch: async (request) => (asked.push(new URL(request.url).pathname), env.ASSETS.fetch(request)) },
  };
  for (const path of ['/edit', '/edit/', '/edit/people/']) {
    const response = await handle(new Request(`${ORIGIN}${path}`, { headers: { cookie: member } }), recording, deps);
    assert.equal(response.status, 200, path);
  }
  assert.deepEqual(asked, ['/edit/', '/edit/', '/edit/']);
});

test('signing out forgets the sign-in and goes back to the site, on the same address', async () => {
  const response = await handle(new Request(`${ORIGIN}/auth/signout`, { headers: { cookie: member } }), env, deps);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/');
  assert.match(response.headers.get('set-cookie'), /^editor_session=;.*Max-Age=0/i);
});

test('a change comes only from the Editor’s own page', async () => {
  const { head } = await draft();
  for (const headers of [{ origin: 'https://elsewhere.example' }, { 'x-editor': '' }]) {
    const saved = await call('PUT', '/api/draft', { head, files: {} }, { headers });
    assert.deepEqual([saved.status, saved.data.error], [403, 'elsewhere']);
  }
});

test('a picture goes into the Draft under its folder, numbered when the name is taken, and is served by its blob', async () => {
  const bytes = readFileSync(join(site.root, 'content/people/current/photos/joshua-huang.jpg'));
  const base64 = bytes.toString('base64');
  const first = await call('POST', '/api/upload?path=content/people/current/photos/jane-doe.jpg', base64, {
    headers: { 'content-type': 'text/plain' },
  });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.path, 'content/people/current/photos/jane-doe.jpg');
  const second = await call('POST', '/api/upload?path=content/people/current/photos/jane-doe.jpg', base64, {
    headers: { 'content-type': 'text/plain' },
  });
  assert.equal(second.data.path, 'content/people/current/photos/jane-doe-2.jpg');
  assert.equal(second.data.parent, first.data.head);

  const media = await call('GET', `/api/media?sha=${first.data.sha}&type=jpg`);
  assert.equal(media.response.headers.get('content-type'), 'image/jpeg');
  const served = Buffer.from(
    await (
      await handle(
        new Request(`${ORIGIN}/api/media?sha=${first.data.sha}&type=jpg`, { headers: { cookie: member } }),
        env,
        deps,
      )
    ).arrayBuffer(),
  );
  assert.ok(served.equals(bytes));

  for (const path of ['content/people/current/photos/jane.heic', 'public/favicon.png', 'content/people/current/jane.jpg']) {
    const refused = await call('POST', `/api/upload?path=${path}`, base64, { headers: { 'content-type': 'text/plain' } });
    assert.equal(refused.status, 415, path);
  }
  const garbled = await call('POST', '/api/upload?path=content/research/figures/x.png', '{"not": "base64"}', {
    headers: { 'content-type': 'text/plain' },
  });
  assert.deepEqual([garbled.status, garbled.data.error], [400, 'not-base64']);
  await call('POST', '/api/discard', { head: (await draft()).head });
});

test('Publish puts the Draft on the site in one commit; the Editor holds still until it is live; Undo publish takes it back', async () => {
  const { head } = await draft();
  const before = github.read('main', 'content/pages/contact.md');
  const saved = await call('PUT', '/api/draft', {
    head,
    files: { 'content/pages/contact.md': before.replace('Walter Chazin', 'Walter J. Chazin') },
  });
  const published = await call('POST', '/api/publish', { head: saved.data.head });
  assert.equal(published.status, 200, JSON.stringify(published.data));
  assert.equal(github.head('main'), published.data.commit);
  assert.match(github.read('main', 'content/pages/contact.md'), /name: Walter J\. Chazin/);
  assert.deepEqual(github.git(['log', '-1', '--format=%P', 'main']).trim().split(' '), [head, saved.data.head]);

  // going live: nothing changes until the site says it was built from the new commit
  const live = await call('GET', '/api/status');
  assert.ok(live.data.publishing);
  const meanwhile = await call('PUT', '/api/draft', { head: (await draft()).head, files: { 'content/pages/home.md': 'x' } });
  assert.deepEqual([meanwhile.status, meanwhile.data.error], [423, 'publishing']);
  github.finishRuns();
  const status = (await call('GET', '/api/status')).data;
  assert.equal(status.publishing, null);
  assert.deepEqual(
    [status.lastPublish.sha, status.lastPublish.by, status.lastPublish.undoable],
    [published.data.commit, 'Lab Member', true],
  );
  assert.deepEqual((await draft()).changed, []);

  const undone = await call('POST', '/api/undo', { sha: published.data.commit });
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  assert.equal(github.read('main', 'content/pages/contact.md'), before);
  github.finishRuns();
  const again = await call('POST', '/api/undo', { sha: published.data.commit });
  assert.deepEqual([again.status, again.data.error], [409, 'too-late']);
});

test('a file also changed on the site meanwhile is not overwritten by a Publish', async () => {
  const { head } = await draft();
  const saved = await call('PUT', '/api/draft', {
    head,
    files: { 'content/themes/innate-immunity.md': '---\nname: Innate Immunity\norder: 2\n---\n\nFrom the Editor.\n' },
  });
  github.push({ 'content/themes/innate-immunity.md': '---\nname: Innate Immunity\norder: 2\n---\n\nFrom GitHub.\n' });
  const published = await call('POST', '/api/publish', { head: saved.data.head });
  assert.deepEqual(
    [published.status, published.data.error, published.data.paths],
    [409, 'clash', ['content/themes/innate-immunity.md']],
  );
  assert.match(github.read('main', 'content/themes/innate-immunity.md'), /From GitHub/);
  await call('POST', '/api/discard', { head: saved.data.head });
  assert.deepEqual((await draft()).changed, []);
});

test('a change made on the site meanwhile to another file is kept when the Draft is published', async () => {
  const { head } = await draft();
  const saved = await call('PUT', '/api/draft', {
    head,
    files: {
      'content/site.yaml': readFileSync(join(site.root, 'content/site.yaml'), 'utf8').replace(
        'Chazin Lab',
        'The Chazin Lab',
      ),
    },
  });
  github.push({ 'README.md': 'Changed by hand.\n' });
  const published = await call('POST', '/api/publish', { head: saved.data.head });
  assert.equal(published.status, 200, JSON.stringify(published.data));
  assert.equal(github.read('main', 'README.md'), 'Changed by hand.\n');
  assert.match(github.read('main', 'content/site.yaml'), /name: The Chazin Lab/);
  github.finishRuns();
});

test('a deploy that fails stops holding the Editor still at once, and says so', async () => {
  const { head } = await draft();
  const saved = await call('PUT', '/api/draft', {
    head,
    files: { 'content/pages/home.md': github.read('main', 'content/pages/home.md') + '\nFailing.\n' },
  });
  await call('POST', '/api/publish', { head: saved.data.head });
  assert.ok((await call('GET', '/api/status')).data.publishing);
  github.finishRuns({ conclusion: 'failure' });
  const status = (await call('GET', '/api/status')).data;
  assert.equal(status.publishing, null);
  assert.ok(status.failed);
  // the Editor takes changes again, so the problem can be fixed and published
  const fixed = await call('PUT', '/api/draft', {
    head: (await draft()).head,
    files: { 'content/pages/home.md': github.read('main', 'content/pages/home.md').replace('\nFailing.\n', '') },
  });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.data));
  await call('POST', '/api/publish', { head: fixed.data.head });
  github.finishRuns();
});

test('a Publish whose deploy never starts stops holding the Editor still after a while, and says so', async () => {
  const now = Date.now();
  const late = { ...deps, now: () => now + 16 * 60 * 1000 };
  const { head } = await draft();
  const saved = await call('PUT', '/api/draft', {
    head,
    files: { 'content/pages/home.md': github.read('main', 'content/pages/home.md') + '\nMore.\n' },
  });
  await call('POST', '/api/publish', { head: saved.data.head });
  const status = await (
    await handle(new Request(`${ORIGIN}/api/status`, { headers: { cookie: member } }), env, late)
  ).json();
  assert.equal(status.publishing, null);
  assert.ok(status.failed);
  github.finishRuns();
});

test('a push to the site that is not a Publish never holds the Editor still, nor is said to have failed', async () => {
  github.push({ 'README.md': 'Pushed by hand, not yet live.\n' }, { live: false });
  const status = (await call('GET', '/api/status')).data;
  assert.deepEqual([status.publishing, status.failed], [null, null]);
  const { head } = await draft();
  const saved = await call('PUT', '/api/draft', {
    head,
    files: { 'content/pages/home.md': github.read('main', 'content/pages/home.md') + '\nWhile it deploys.\n' },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  // a deploy of it that fails is not the Editor's
  github.finishRuns({ conclusion: 'failure' });
  assert.equal((await call('GET', '/api/status')).data.failed, null);
  await call('POST', '/api/discard', { head: saved.data.head });
});

test('the Draft holds content however deep it is, and the site’s text of what it changes', async () => {
  const deep = 'content/research/figures/sources/2025/notes/readme.md';
  github.push({ [deep]: 'Deep.\n' });
  const { files, head } = await draft();
  assert.equal(files[deep], 'Deep.\n');
  const member = 'content/people/current/joshua-huang.md';
  const removed = await call('PUT', '/api/draft', { head, files: { [member]: null } });
  assert.equal(removed.status, 200, JSON.stringify(removed.data));
  const after = await draft();
  assert.equal(after.files[member], undefined);
  assert.equal(after.site[member], github.read('main', member));
  await call('POST', '/api/discard', { head: after.head });
});
