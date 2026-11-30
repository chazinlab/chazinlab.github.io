// GitHub, as the Editor's Worker meets it, as the person signed in: their sign-in through the lab's GitHub App
// (README, "The Editor"), whether they can change the site, and calls to the repository's API with their token, so
// every commit is theirs and starts the "Deploy" workflow. Every call takes the `fetch` to use, so the tests can
// answer for GitHub.

const API = 'https://api.github.com';
const headers = (token) => ({
  accept: 'application/vnd.github+json',
  authorization: `Bearer ${token}`,
  'user-agent': 'chazin-lab-editor',
  'x-github-api-version': '2022-11-28',
});

/**
 * A call to GitHub that did not go as asked: `status` is GitHub's own answer; `limited`, whether it was GitHub asking
 * for fewer calls (a rate limit, which GitHub answers with 403 or 429), not refusing who asked.
 */
export class GitHubError extends Error {
  constructor(message, status, body = null, { limited = false } = {}) {
    super(message);
    this.status = status;
    this.body = body;
    this.limited = limited;
  }
}

/**
 * Whether GitHub's answer is a rate limit (docs.github.com, "Rate limits for the REST API"): always for 429; for 403,
 * when its headers say so, as 403 is also how GitHub refuses who asked.
 */
const isRateLimit = (response) =>
  response.status === 429 ||
  (response.status === 403 &&
    (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));

/** GitHub's sign-in page for the app, coming back to `redirect` with `state`. */
export function signInAddress(clientId, redirect, state) {
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, state }).toString();
  return url.href;
}

/**
 * The tokens GitHub gives for a sign-in (`grant`: { code, redirect_uri }, or { grant_type: 'refresh_token',
 * refresh_token } to renew one), as a session: { access, accessUntil, refresh, refreshUntil } in ms since 1970
 * (null where the app's tokens do not expire).
 */
export async function tokens(env, grant, { fetch, now }) {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'chazin-lab-editor' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, ...grant }),
  });
  if (!response.ok) {
    // kept in the Worker's log: whether it was GitHub limiting sign-ins, and for how long, or something in between
    const said = ['retry-after', 'x-ratelimit-remaining', 'cf-mitigated']
      .filter((name) => response.headers.has(name))
      .map((name) => `${name}: ${response.headers.get(name)}`);
    console.error(`GitHub's sign-in answered ${response.status}${said.length ? ` (${said.join(', ')})` : ''}.`);
  }
  const answer = response.ok ? await response.json() : {};
  if (!answer.access_token)
    throw new GitHubError(
      `GitHub did not sign you in (${answer.error_description || answer.error || response.status}).`,
      401,
      null,
      { limited: isRateLimit(response) },
    );
  const until = (seconds) => (seconds ? now() + seconds * 1000 : null);
  return {
    access: answer.access_token,
    accessUntil: until(answer.expires_in),
    refresh: answer.refresh_token ?? null,
    refreshUntil: until(answer.refresh_token_expires_in),
  };
}

/** Who the token signs in as, and whether they can change the repository: { login, name, canPush }. */
export async function whoCanPush(env, token, { fetch }) {
  const [user, repo] = await Promise.all([
    fetch(`${API}/user`, { headers: headers(token) }),
    fetch(`${API}/repos/${env.GITHUB_REPO}`, { headers: headers(token) }),
  ]);
  if (!user.ok) throw new GitHubError(`GitHub did not say who you are (${user.status}).`, user.status === 401 ? 401 : 502);
  const { login, name } = await user.json();
  // 404: the repository is not one the app is installed on, or not one they can see; anything else is GitHub failing
  if (!repo.ok && repo.status !== 404)
    throw new GitHubError(
      `GitHub did not say whether you can change the site (${repo.status}). Try again in a moment.`,
      502,
    );
  const canPush = repo.ok && (await repo.json()).permissions?.push === true;
  return { login, name: name || login, canPush };
}

/**
 * The repository's API with `token` (worker/repo.js): REST calls under the repository, a file's bytes, GraphQL.
 * GITHUB_API names another address for the API (a stand-in GitHub, in the tests).
 */
export function createGitHub(env, token, { fetch }) {
  const api = env.GITHUB_API || API;
  const [owner, name] = String(env.GITHUB_REPO ?? '').split('/');
  const repo = `/repos/${owner}/${name}`;

  async function call(method, path, body, { accept, raw = false } = {}) {
    const streamed = body instanceof ReadableStream;
    const response = await fetch(`${api}${path}`, {
      method,
      headers: {
        ...headers(token),
        ...(accept ? { accept } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : streamed ? body : JSON.stringify(body),
      ...(streamed ? { duplex: 'half' } : {}),
    });
    if (raw && response.ok) return response;
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { message: text.slice(0, 200) };
    }
    if (!response.ok)
      throw new GitHubError(`GitHub ${response.status}: ${data?.message ?? response.statusText}`, response.status, data, {
        limited: isRateLimit(response),
      });
    return data;
  }

  return {
    /** A REST call under the repository (`path` from after /repos/owner/name); `body` may be a stream of JSON. */
    rest: (method, path, body) => call(method, `${repo}${path}`, body),
    /** A file's bytes, as a Response. */
    raw: (path) => call('GET', `${repo}${path}`, undefined, { accept: 'application/vnd.github.raw+json', raw: true }),
    /** A GraphQL query's data. */
    async graphql(query, variables) {
      const { data, errors } = await call('POST', '/graphql', { query, variables: { owner, name, ...variables } });
      if (errors?.length) throw new GitHubError(errors.map((e) => e.message).join('; '), 502, errors);
      return data;
    },
  };
}
