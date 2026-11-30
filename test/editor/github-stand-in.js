// A stand-in for GitHub, for the Editor's tests and for running the Editor on this machine: the few calls of
// GitHub's API the Editor's Worker makes (worker/repo.js), answered from a real git repository on disk with git's
// own plumbing, so branches, trees and commits behave as GitHub's do. A commit made through it is by the person whose
// token made it (`users`), as GitHub makes it. The "Deploy site" workflow's runs are kept here: each push to `main`
// starts one, which the test finishes (finishRuns), as the workflow would, and is a deployment to github-pages whose
// status is the run's.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

/** Serves a stand-in GitHub for the repository at `dir` (a git working copy or bare repository) on a free port. */
export const USERS = {
  'member-token': { login: 'lab-member', name: 'Lab Member', email: 'member@example.edu' },
  'other-token': { login: 'other-member', name: 'Other Member', email: 'other@example.edu' },
};

export async function standInGitHub(dir, { owner = 'chazinlab', name = 'chazinlab.github.io', users = USERS } = {}) {
  const git = (args, { input, env } = {}) =>
    execFileSync('git', args, { cwd: dir, input, env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 }).toString();
  const gitBytes = (args) => execFileSync('git', args, { cwd: dir, maxBuffer: 256 * 1024 * 1024 });
  const tryGit = (args) => {
    try {
      return git(args).trim();
    } catch {
      return null;
    }
  };
  const runs = []; // the Publish workflow's runs, newest last: { id, sha, status, conclusion }
  let failures = 0; // calls to fail on purpose (failNext)
  let failure = null; // how: { status, message, headers }
  const calls = [];

  const resolve = (rev) => tryGit(['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]);

  function commitOf(sha) {
    const raw = git(['cat-file', 'commit', sha]);
    const [head, ...rest] = raw.split('\n\n');
    const lines = head.split('\n');
    const authorLine = lines.find((l) => l.startsWith('author ')).slice('author '.length);
    const [, authorName, authorEmail, seconds] = authorLine.match(/^(.*) <(.*)> (\d+) [+-]\d{4}$/);
    const committerLine = lines.find((l) => l.startsWith('committer ')).slice('committer '.length);
    const [, committerName, committerEmail, committed] = committerLine.match(/^(.*) <(.*)> (\d+) [+-]\d{4}$/);
    return {
      sha,
      tree: { sha: lines.find((l) => l.startsWith('tree ')).slice(5) },
      parents: lines.filter((l) => l.startsWith('parent ')).map((l) => ({ sha: l.slice(7) })),
      message: rest.join('\n\n').replace(/\n$/, ''),
      author: { name: authorName, email: authorEmail, date: new Date(Number(seconds) * 1000).toISOString() },
      committer: { name: committerName, email: committerEmail, date: new Date(Number(committed) * 1000).toISOString() },
    };
  }

  function makeTree(base, entries) {
    const index = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stand-in-index-')), 'index');
    const env = { GIT_INDEX_FILE: index };
    try {
      if (base) git(['read-tree', base], { env });
      for (const entry of entries) {
        if (entry.sha === null) git(['update-index', '--force-remove', entry.path], { env });
        else {
          const sha =
            entry.content !== undefined ? git(['hash-object', '-w', '--stdin'], { input: entry.content }).trim() : entry.sha;
          git(['update-index', '--add', '--cacheinfo', `${entry.mode},${sha},${entry.path}`], { env });
        }
      }
      return git(['write-tree'], { env }).trim();
    } finally {
      fs.rmSync(path.dirname(index), { recursive: true, force: true });
    }
  }

  /** A commit; by `author` when given, else by `by` (the person whose token asks for it), as GitHub makes it. */
  function makeCommit({ message, tree, parents, author }, by) {
    const who = author ?? by;
    const env = {
      GIT_AUTHOR_NAME: who.name,
      GIT_AUTHOR_EMAIL: who.email,
      ...(author?.date ? { GIT_AUTHOR_DATE: author.date } : {}),
    };
    env.GIT_COMMITTER_NAME = 'GitHub';
    env.GIT_COMMITTER_EMAIL = 'noreply@github.com';
    return git(['commit-tree', tree, ...parents.flatMap((p) => ['-p', p])], { input: message, env }).trim();
  }

  /** The contents of many blobs at once, by sha: one `git cat-file --batch` for all of them. */
  function blobs(shas) {
    const unique = [...new Set(shas)];
    const contents = new Map();
    if (!unique.length) return contents;
    const out = execFileSync('git', ['cat-file', '--batch'], {
      cwd: dir,
      input: unique.join('\n') + '\n',
      maxBuffer: 256 * 1024 * 1024,
    });
    let at = 0;
    for (const sha of unique) {
      const header = out.subarray(at, out.indexOf(10, at)).toString();
      const size = Number(header.split(' ')[2]);
      const start = at + header.length + 1;
      contents.set(sha, out.subarray(start, start + size));
      at = start + size + 1;
    }
    return contents;
  }

  /**
   * The entries of a tree at `expression` (rev:path), each { name, type, object }, folders and files' texts included to
   * `depth` folders down, as GitHub's GraphQL answers.
   */
  function treeEntries(expression, depth) {
    const listing = tryGit(['ls-tree', '-r', '-t', '-z', expression]);
    if (listing === null) return null;
    const rows = listing
      .split('\0')
      .filter(Boolean)
      .map((line) => {
        const [meta, path] = line.split('\t');
        const [, type, sha] = meta.split(' ');
        return { path, type, sha };
      });
    const contents = blobs(
      rows.filter((row) => row.type === 'blob' && row.path.split('/').length <= depth).map((row) => row.sha),
    );
    const entriesIn = (folder, level) =>
      rows
        .filter((row) =>
          folder
            ? row.path.startsWith(`${folder}/`) && !row.path.slice(folder.length + 1).includes('/')
            : !row.path.includes('/'),
        )
        .map(({ path, type, sha }) => {
          const name = path.split('/').pop();
          let object = null;
          if (type === 'blob' && level < depth) {
            const bytes = contents.get(sha);
            const isBinary = bytes.includes(0);
            object = { oid: sha, text: isBinary ? null : bytes.toString('utf8'), isBinary };
          } else if (type === 'tree' && level < depth) object = { entries: entriesIn(path, level + 1) };
          return { name, type, object };
        });
    return entriesIn('', 0);
  }

  function moveRef(branch, sha) {
    git(['update-ref', `refs/heads/${branch}`, sha]);
    if (branch === 'main') runs.push({ id: runs.length + 1, sha, status: 'queued', conclusion: null });
  }

  const routes = [
    [
      'GET',
      /^\/git\/ref\/heads\/(.+)$/,
      ([branch]) => {
        const sha = resolve(`refs/heads/${branch}`);
        return sha
          ? [200, { ref: `refs/heads/${branch}`, object: { sha, type: 'commit' } }]
          : [404, { message: 'Not Found' }];
      },
    ],
    [
      'POST',
      /^\/git\/refs$/,
      (_, body) => {
        const branch = body.ref.replace('refs/heads/', '');
        if (resolve(`refs/heads/${branch}`)) return [422, { message: 'Reference already exists' }];
        moveRef(branch, body.sha);
        return [201, { ref: body.ref, object: { sha: body.sha } }];
      },
    ],
    [
      'PATCH',
      /^\/git\/refs\/heads\/(.+)$/,
      ([branch], body) => {
        const current = resolve(`refs/heads/${branch}`);
        if (!current) return [422, { message: 'Reference does not exist' }];
        if (!body.force && tryGit(['merge-base', '--is-ancestor', current, body.sha]) === null)
          return [422, { message: 'Update is not a fast forward' }];
        moveRef(branch, body.sha);
        return [200, { ref: `refs/heads/${branch}`, object: { sha: body.sha } }];
      },
    ],
    ['GET', /^\/git\/commits\/([0-9a-f]+)$/, ([sha]) => [200, commitOf(sha)]],
    ['POST', /^\/git\/trees$/, (_, body) => [201, { sha: makeTree(body.base_tree, body.tree) }]],
    ['POST', /^\/git\/commits$/, (_, body, __, by) => [201, { sha: makeCommit(body, by) }]],
    [
      'POST',
      /^\/git\/blobs$/,
      (_, body) => {
        const bytes = body.encoding === 'base64' ? Buffer.from(body.content, 'base64') : Buffer.from(body.content);
        return [201, { sha: git(['hash-object', '-w', '--stdin'], { input: bytes }).trim() }];
      },
    ],
    [
      'GET',
      /^\/compare\/(.+)\.\.\.(.+)$/,
      ([baseRef, headRef]) => {
        const [base, head] = [resolve(baseRef), resolve(headRef)];
        const mergeBase = git(['merge-base', base, head]).trim();
        const files = git(['diff', '--name-status', '--no-renames', '-z', mergeBase, head])
          .split('\0')
          .filter(Boolean)
          .reduce((list, part, i, parts) => (i % 2 ? list : [...list, [part, parts[i + 1]]]), [])
          .map(([status, filename]) => ({
            filename,
            status: { A: 'added', D: 'removed', M: 'modified' }[status[0]] ?? 'modified',
            sha:
              status[0] === 'D'
                ? '0000000000000000000000000000000000000000'
                : git(['rev-parse', `${head}:${filename}`]).trim(),
          }));
        return [
          200,
          {
            merge_base_commit: { sha: mergeBase },
            ahead_by: Number(git(['rev-list', '--count', `${mergeBase}..${head}`]).trim()),
            files,
          },
        ];
      },
    ],
    [
      'GET',
      /^\/contents\/(.+)$/,
      ([file], _, query, __, raw) => {
        const sha = resolve(query.get('ref'));
        const at = `${sha}:${decodeURIComponent(file)}`;
        if (tryGit(['cat-file', '-e', at]) === null) return [404, { message: 'Not Found' }];
        return raw
          ? [200, gitBytes(['cat-file', 'blob', at]), 'application/octet-stream']
          : [200, { path: decodeURIComponent(file), sha: git(['rev-parse', at]).trim() }];
      },
    ],
    // each run of the deploy workflow is a deployment to github-pages, its status the run's: newest first
    [
      'GET',
      /^\/deployments$/,
      (_, __, query) => [
        200,
        query.get('environment') === 'github-pages'
          ? runs
              .toReversed()
              .slice(0, Number(query.get('per_page') ?? 30))
              .map((run) => ({ id: run.id, sha: run.sha }))
          : [],
      ],
    ],
    [
      'GET',
      /^\/deployments\/(\d+)\/statuses$/,
      ([id]) => {
        const run = runs.find((r) => r.id === Number(id));
        if (!run) return [404, { message: 'Not Found' }];
        const state = run.status !== 'completed' ? 'in_progress' : run.conclusion === 'success' ? 'success' : 'failure';
        return [200, [{ state }]];
      },
    ],
    [
      'GET',
      /^\/git\/blobs\/([0-9a-f]{40})$/,
      ([sha]) =>
        tryGit(['cat-file', '-e', sha]) === null
          ? [404, { message: 'Not Found' }]
          : [200, gitBytes(['cat-file', 'blob', sha]), 'application/octet-stream'],
    ],
  ];

  const server = http.createServer(async (request, response) => {
    const chunks = [];
    try {
      for await (const chunk of request) chunks.push(chunk);
    } catch {
      // the caller stopped sending mid-request (as the Worker does with a picture that is not base64): nobody to answer
      return response.destroy();
    }
    const text = Buffer.concat(chunks).toString();
    const url = new URL(request.url, 'http://localhost');
    calls.push(`${request.method} ${url.pathname}`);
    const send = (status, data, type = 'application/json') => {
      response.writeHead(status, { 'content-type': type });
      response.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return send(400, { message: 'Problems parsing JSON' });
    }
    if (failures > 0) {
      failures--;
      response.writeHead(failure.status, { 'content-type': 'application/json', ...failure.headers });
      return response.end(JSON.stringify({ message: failure.message }));
    }
    const by = users[(request.headers.authorization ?? '').replace(/^Bearer /, '')];
    if (!by) return send(401, { message: 'Bad credentials' });
    try {
      if (request.method === 'POST' && url.pathname === '/graphql') {
        const depth = body.query.includes('query EditorContent') ? 5 : 0;
        const entries = treeEntries(body.variables.expression, depth);
        return send(200, { data: { repository: { object: entries === null ? null : { entries } } } });
      }
      const prefix = `/repos/${owner}/${name}`;
      if (!url.pathname.startsWith(prefix)) return send(404, { message: 'Not Found' });
      const rest = url.pathname.slice(prefix.length);
      for (const [method, pattern, handle] of routes) {
        const match = request.method === method && rest.match(pattern);
        const raw = (request.headers.accept ?? '').includes('raw');
        if (match) return send(...handle(match.slice(1), body, url.searchParams, by, raw));
      }
      send(404, { message: 'Not Found' });
    } catch (error) {
      send(500, { message: String(error.message) });
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  // the site as it is was published by an earlier run
  const published = resolve('refs/heads/main');
  if (published) runs.push({ id: 1, sha: published, status: 'completed', conclusion: 'success' });

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    env: { GITHUB_REPO: `${owner}/${name}`, GITHUB_BRANCH: 'main', GITHUB_API: `http://127.0.0.1:${server.address().port}` },
    calls,
    runs,
    git,
    /** Where a branch is. */
    head: (branch) => resolve(`refs/heads/${branch}`),
    /** The bytes of a file on a branch, or null. */
    bytes: (branch, file) => {
      try {
        return gitBytes(['show', `refs/heads/${branch}:${file}`]);
      } catch {
        return null;
      }
    },
    /** The texts of a file on a branch. */
    read: (branch, file) => {
      try {
        return git(['show', `refs/heads/${branch}:${file}`]);
      } catch {
        return null;
      }
    },
    /**
     * Pushes a commit to `branch` by hand, as someone pushes a change to the code: `files` ({ path: text }) changed on
     * top of where it is. A push to `main` starts a run of the deploy workflow, which the site is built from at once.
     */
    push(files, { branch = 'main', message = 'By hand', live = true } = {}) {
      const at = resolve(`refs/heads/${branch}`);
      const tree = makeTree(
        commitOf(at).tree.sha,
        Object.entries(files).map(([p, content]) => ({ path: p, mode: '100644', content })),
      );
      const sha = makeCommit({
        message,
        tree,
        parents: [at],
        author: { name: 'Maintainer', email: 'maintainer@example.edu' },
      });
      git(['update-ref', `refs/heads/${branch}`, sha]);
      if (branch === 'main')
        runs.push({ id: runs.length + 1, sha, status: live ? 'completed' : 'queued', conclusion: live ? 'success' : null });
      return sha;
    },
    /** Starts every queued run. */
    startRuns: () => runs.forEach((r) => r.status === 'queued' && (r.status = 'in_progress')),
    /** Finishes every run not yet finished, as the workflow would: built and published, or failed. */
    finishRuns({ conclusion = 'success' } = {}) {
      for (const run of runs) {
        if (run.status === 'completed') continue;
        run.status = 'completed';
        run.conclusion = conclusion;
      }
    },
    /**
     * Makes the next `n` calls fail, as GitHub sometimes does: a server error unless said (`status`, `message`,
     * `headers`, as a rate limit answers).
     */
    failNext: (n = 1, { status = 500, message = 'Server Error', headers = {} } = {}) => (
      (failures = n),
      (failure = { status, message, headers })
    ),
    close: () => new Promise((done) => server.close(done)),
  };
}

/** A new git repository in a temp folder holding `files` ({ path: text or bytes }) on `main`; resolves to its folder. */
export function tempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-repo-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Maintainer',
        GIT_AUTHOR_EMAIL: 'maintainer@example.edu',
        GIT_COMMITTER_NAME: 'Maintainer',
        GIT_COMMITTER_EMAIL: 'maintainer@example.edu',
      },
    });
  git('init', '-q', '-b', 'main');
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'The site');
  return dir;
}
