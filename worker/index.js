// The site's Worker (wrangler.jsonc; docs/adr/0002). Cloudflare serves the site's own pages (dist/) without it; only
// the Editor's addresses come here (assets.run_worker_first). It serves the Editor's page and files (built into
// dist/edit/ by scripts/build.js), signs lab members in with GitHub, and changes the site as the person signed
// in:
//
//   /edit/…             the Editor: its page for any address under /edit/ (/edit/people/ edits the People page), its
//                       own files by name; on to GitHub to sign in first
//   /api/…              what the Editor asks of the repository, as the person signed in (worker/editor.js)
//   /auth/signin        starts a sign-in: on to GitHub, which comes back to /auth/callback (the callback the GitHub
//                       App is set up with)
//   /auth/callback      GitHub's answer: checks they can change the site, then keeps them signed in (worker/session.js)
//   /auth/signout       forgets the sign-in, and goes back to the site
//
// Needs the secrets GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and SESSION_KEY, and the vars GITHUB_REPO and GITHUB_BRANCH
// (README, "The Editor"). Until they are set, the Editor says so and nothing else happens.

import { GitHubError, createGitHub, signInAddress, tokens, whoCanPush } from './github.js';
import { cookie, open, randomState, readCookie, seal } from './session.js';
import { createEditor, EditorError } from './editor.js';
import { createRepo } from './repo.js';
import { PICTURE_TYPES } from '../lib/content.js';
import { ERROR } from '../lib/editor-errors.js';
import { escape } from '../lib/html.js';

const SESSION = 'editor_session';
const STATE = 'editor_state';
const NEXT = 'editor_next';
/** How long a sign-in started may take to come back from GitHub. */
const STATE_AGE = 10 * 60;
/** How long the session cookie lasts where the app's tokens never expire. */
const SESSION_AGE = 180 * 24 * 60 * 60;
/** A token this close to running out is renewed first, so it does not run out during a call. */
const MARGIN = 60 * 1000;

/** Every answer from here: never kept by a cache, never listed by a search engine. */
const PRIVATE = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

/**
 * What the Editor's page may load and run. It draws the site's pages from the Draft in a frame of its own origin, and
 * the content is Markdown that may hold HTML: a script in it would run as the person signed in, and could save as
 * them. So nothing runs but the Editor's own files (and the HEIC decoder's WebAssembly); no inline script, no handler
 * written into an element. Styles may be inline: the site's pages carry theirs in <style>.
 */
const EDITOR_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/** The header the Editor's page sends with every request (edit/draft.js); a page elsewhere cannot, unasked. */
const EDITOR_HEADER = 'x-editor';

function answer(body, { status = 200, type = 'application/json', headers = {}, cookies = [] } = {}) {
  const response = new Response(typeof body === 'string' || body instanceof ReadableStream ? body : JSON.stringify(body), {
    status,
    headers: { ...PRIVATE, 'content-type': type, ...headers },
  });
  for (const set of cookies) response.headers.append('set-cookie', set);
  return response;
}
const json = (body, status = 200, cookies = []) => answer(body, { status, cookies });
const redirect = (location, cookies = []) => answer('', { status: 302, type: 'text/plain', headers: { location }, cookies });

/**
 * A short page for what happens on the way in: a sign-in refused, the Editor not set up. `lines` are HTML, a
 * paragraph each; with `signInAgain`, a link to start the sign-in again follows them.
 */
function notice(title, lines, status, { signInAgain = false, cookies = [] } = {}) {
  const body = [
    ...lines.map((line) => `<p>${line}</p>`),
    ...(signInAgain ? ['<p><a class="button button--primary" href="/auth/signin">Sign in again</a></p>'] : []),
  ].join('\n    ');
  return answer(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)} · Editor</title>
<link rel="stylesheet" href="/edit/edit.css">
</head>
<body class="notice">
<main class="notice__card">
  <h1>${escape(title)}</h1>
    ${body}
</main>
</body>
</html>
`,
    { status, type: 'text/html; charset=utf-8', cookies },
  );
}

/**
 * The signed-in session from the request's cookie, renewed with GitHub first when its token has run out: { session,
 * cookies }, `cookies` the Set-Cookie headers that keep the renewed one. null when no one is signed in, or the
 * sign-in can no longer be renewed; { renewing: true } when GitHub would not renew it now. A refresh token works
 * once, and renewing it ends the token before it too, so of two requests renewing the same sign-in at once, one
 * renews it and the other is turned down: asked again with the cookie the first one set, it gets through.
 */
async function currentSession(request, env, deps) {
  const session = await open(readCookie(request, SESSION), env.SESSION_KEY);
  if (!session?.access) return null;
  if (!session.accessUntil || session.accessUntil - MARGIN > deps.now()) return { session, cookies: [] };
  if (!session.refresh || (session.refreshUntil && session.refreshUntil - MARGIN <= deps.now())) return null;
  try {
    const renewed = {
      ...(await tokens(env, { grant_type: 'refresh_token', refresh_token: session.refresh }, deps)),
      login: session.login,
      name: session.name,
    };
    return { session: renewed, cookies: [await sessionCookie(renewed, env, deps)] };
  } catch (error) {
    if (!(error instanceof GitHubError)) throw error;
    console.error(`A sign-in by ${session.login} was not renewed: ${error.message}`);
    return { renewing: true };
  }
}

async function sessionCookie(session, env, { now }) {
  const age = session.refreshUntil ? Math.floor((session.refreshUntil - now()) / 1000) : SESSION_AGE;
  return cookie(SESSION, await seal(session, env.SESSION_KEY), age, '/');
}

/** Where to go once signed in: a page of the Editor, never anywhere else. */
const safeNext = (path) =>
  typeof path === 'string' && /^\/edit\/[^\\]*$/.test(path) && !path.startsWith('//') ? path : '/edit/';

function startSignIn(url, env, next = '/edit/') {
  const state = randomState();
  return redirect(signInAddress(env.GITHUB_CLIENT_ID, `${url.origin}/auth/callback`, state), [
    cookie(STATE, state, STATE_AGE),
    cookie(NEXT, encodeURIComponent(safeNext(next)), STATE_AGE),
  ]);
}

async function finishSignIn(request, url, env, deps) {
  // the sign-in started is used up whatever GitHub answered: its state and where to go next are forgotten either way
  const forget = [cookie(STATE, '', 0), cookie(NEXT, '', 0)];
  const refused = (title, lines, status) => notice(title, lines, status, { signInAgain: true, cookies: forget });
  const error = url.searchParams.get('error');
  if (error) {
    const said = url.searchParams.get('error_description') || error;
    console.error(`GitHub refused a sign-in: ${error}: ${said}`);
    return refused(
      'Not signed in',
      ['GitHub did not sign you in, so nothing changed.', `GitHub said: ${escape(said)}`],
      401,
    );
  }
  const state = readCookie(request, STATE);
  if (!state || state !== url.searchParams.get('state')) {
    return refused('That sign-in had run out', ['Sign-in links last ten minutes. Start again and it will work.'], 400);
  }
  let session;
  let who;
  try {
    session = await tokens(
      env,
      { code: url.searchParams.get('code') ?? '', redirect_uri: `${url.origin}/auth/callback` },
      deps,
    );
    who = await whoCanPush(env, session.access, deps);
  } catch (failure) {
    if (!(failure instanceof GitHubError)) throw failure;
    console.error(`A sign-in did not finish: ${failure.message}`);
    if (failure.limited)
      return refused(
        'GitHub asked the Editor to wait',
        ['GitHub is taking fewer sign-ins for a moment. Nothing is wrong with your account: try again in a minute or two.'],
        503,
      );
    return refused('Not signed in', [escape(failure.message)], failure.status === 401 ? 401 : 502);
  }
  if (!who.canPush) {
    console.error(`A sign-in by ${who.login}, who cannot push to ${env.GITHUB_REPO}, was turned away.`);
    return refused(
      'This GitHub account cannot change the site',
      [
        `You are signed in to GitHub as <b>${escape(who.login)}</b>, which cannot change the lab website, so the Editor cannot save for you.`,
        'Sign in to GitHub with your own account and try again. If that is the account above, ask whoever looks after the website to give it access to the repository.',
      ],
      403,
    );
  }
  let next = '/edit/';
  try {
    next = safeNext(decodeURIComponent(readCookie(request, NEXT) ?? ''));
  } catch {}
  return redirect(next, [...forget, await sessionCookie({ ...session, login: who.login, name: who.name }, env, deps)]);
}

/**
 * Answers one request. `deps` stands in for the world in the tests: `fetch` (GitHub) and `now`.
 */
export async function handle(request, env, deps = {}) {
  deps = { fetch: (...args) => fetch(...args), now: () => Date.now(), ...deps };
  const url = new URL(request.url);
  const { pathname } = url;

  // the Editor's own files (its script, styles, fonts): the same for everyone, holding nothing private
  const isFile = pathname.startsWith('/edit/') && /\.[a-z0-9]+$/i.test(pathname);
  if (isFile) return editorFile(request, env, pathname);

  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !env.SESSION_KEY || !env.GITHUB_REPO || !env.GITHUB_BRANCH) {
    if (pathname.startsWith('/api/'))
      return json({ error: ERROR.NOT_SET_UP, message: 'The Editor is not set up yet.' }, 503);
    return notice(
      'The Editor is not set up yet',
      ['Its GitHub sign-in still needs setting up. The steps are in the README, under "The Editor".'],
      503,
    );
  }

  switch (pathname) {
    case '/auth/signin':
      return startSignIn(url, env, url.searchParams.get('next'));
    case '/auth/callback':
      return finishSignIn(request, url, env, deps);
    case '/auth/signout':
      return answer('', {
        status: 302,
        type: 'text/plain',
        headers: { location: '/' },
        cookies: [cookie(SESSION, '', 0, '/')],
      });
  }

  const signedIn = await currentSession(request, env, deps);

  if (pathname === '/edit' || pathname.startsWith('/edit/')) {
    if (!signedIn?.session) return startSignIn(url, env, pathname === '/edit' ? '/edit/' : pathname + url.search);
    // any address under /edit is a page of the site, drawn by the Editor's one page: asked for as its folder, which
    // Cloudflare answers with the page itself (asked for by name, it would answer with a redirect to the folder)
    const page = await editorFile(request, env, '/edit/');
    // never passed on as anything but the page: a redirect would send the browser back where it came from, for ever
    if (page.status !== 200) {
      console.error(`The Editor's page answered ${page.status}: is it built into dist/edit/ (npm run build)?`);
      return notice(
        'The Editor could not load',
        ['Its page is missing from this deploy. Run "Deploy" again from the Actions tab on GitHub.'],
        502,
      );
    }
    for (const set of signedIn.cookies) page.headers.append('set-cookie', set);
    return page;
  }

  if (pathname.startsWith('/api/')) {
    if (!signedIn)
      return json(
        {
          error: ERROR.SIGNED_OUT,
          message: 'You were signed out. Reload the page to sign in again; your changes are kept.',
        },
        401,
      );
    // the Editor asks again a moment later (edit/draft.js), and says they were signed out if it is turned down again
    if (signedIn.renewing)
      return json({ error: ERROR.RENEWING, message: 'Your sign-in is being renewed. Try again in a moment.' }, 401);
    const { session, cookies } = signedIn;
    // a change comes only from the Editor's own page: a browser always says where a change comes from, the session
    // cookie is not sent with another site's request either (SameSite=Lax), and only a page of this origin may send
    // the Editor's header without the browser asking first, which it never allows
    if (
      request.method !== 'GET' &&
      (request.headers.get('origin') !== url.origin || request.headers.get(EDITOR_HEADER) !== '1')
    )
      return json({ error: ERROR.ELSEWHERE, message: 'Changes come only from the Editor.' }, 403, cookies);
    const repo = createRepo(createGitHub(env, session.access, deps));
    const editing = createEditor(repo, {
      main: env.GITHUB_BRANCH,
      deployed: repo.siteDeployment,
      ...(env.PUBLISH_GRACE_SECONDS !== undefined ? { grace: Number(env.PUBLISH_GRACE_SECONDS) * 1000 } : {}),
      now: deps.now,
    });
    const editor = { login: session.login, name: session.name || session.login };
    try {
      const response = await api(request, url, editing, editor);
      for (const set of cookies) response.headers.append('set-cookie', set);
      return response;
    } catch (error) {
      if (error instanceof EditorError)
        return json({ error: error.code, message: error.message, ...error.extra }, error.status, cookies);
      if (error instanceof GitHubError && error.limited) {
        console.error(error);
        return json(
          {
            error: ERROR.SLOW_DOWN,
            message: 'GitHub asked the Editor to wait a little. Your changes are safe; try again in a minute.',
          },
          503,
          cookies,
        );
      }
      if (error instanceof GitHubError && [401, 403].includes(error.status))
        return json(
          {
            error: ERROR.SIGNED_OUT,
            message: 'GitHub no longer lets you change the site. Reload the page to sign in again; your changes are kept.',
          },
          401,
          cookies,
        );
      console.error(error);
      return json(
        { error: ERROR.FAILED, message: 'Something went wrong. Your changes are safe; try again in a moment.' },
        502,
        cookies,
      );
    }
  }

  return json({ error: ERROR.MISSING, message: 'No such thing.' }, 404);
}

/** One of the Editor's own files, with the headers the Editor's pages need. */
async function editorFile(request, env, pathname) {
  const asset = await env.ASSETS.fetch(new Request(new URL(pathname, request.url), request));
  const file = new Response(asset.body, asset);
  for (const [name, value] of Object.entries(PRIVATE)) file.headers.set(name, value);
  file.headers.set('content-security-policy', EDITOR_POLICY);
  // the bundle's chunks are named for their content; everything else is asked about each time
  file.headers.set(
    'cache-control',
    /\/edit\/[^/]+-[A-Z0-9]{8}\.js$/.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  return file;
}

async function api(request, url, editing, editor) {
  const route = `${request.method} ${url.pathname}`;
  // what the Editor's page sends as JSON; anything else is an empty body, which each request refuses as it needs
  const body = async () => {
    if (!request.headers.get('content-type')?.includes('application/json')) return {};
    try {
      return (await request.json()) ?? {};
    } catch {
      throw new EditorError(
        400,
        ERROR.BODY,
        'The Editor was sent something it could not read. Reload the page and try again.',
      );
    }
  };
  switch (route) {
    case 'GET /api/draft':
      return json({ ...(await editing.state()), editor });
    case 'PUT /api/draft':
      return json(await editing.save(await body()));
    case 'POST /api/upload':
      return json(
        await editing.upload({
          base64: request.body,
          length: Number(request.headers.get('content-length') ?? 0),
          path: url.searchParams.get('path'),
        }),
      );
    case 'GET /api/media': {
      const file = await editing.media(url.searchParams.get('sha') ?? '');
      const extension = (url.searchParams.get('type') ?? '').toLowerCase();
      const type = Object.hasOwn(PICTURE_TYPES, extension) ? PICTURE_TYPES[extension] : 'application/octet-stream';
      // a blob never changes: the same sha is the same picture for good
      return answer(file.body, { type, headers: { 'cache-control': 'private, max-age=31536000, immutable' } });
    }
    case 'POST /api/publish':
      return json(await editing.publish(await body()));
    case 'POST /api/discard':
      return json(await editing.discard(await body()));
    case 'POST /api/undo':
      return json(await editing.undo(await body()));
    case 'GET /api/status':
      return json(await editing.status());
    default:
      return json({ error: ERROR.MISSING, message: 'No such thing.' }, 404);
  }
}

export default { fetch: (request, env) => handle(request, env) };
