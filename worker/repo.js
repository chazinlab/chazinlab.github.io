// The site's repository, as the Editor uses it: its branches, the content/ files at a commit, the pictures among them,
// and commits made without a checkout, through GitHub's Git Data API (worker/github.js), as the person signed in, so
// GitHub names them as each commit's author. A branch only ever moves forward, from the commit it was read at, so two
// people saving at once never lose one another's work: the second is told the branch moved, and saves again on top
// of it.

import { GitHubError } from './github.js';
import { FILES } from '../lib/content.js';

/** The branch the Editor's Draft is kept on. */
export const DRAFT = 'draft';
/** The GitHub environment the "Deploy" workflow publishes the site to (.github/workflows/deploy.yml). */
export const SITE_ENVIRONMENT = 'site';

/** A picture sent as something other than base64 text. */
export class NotBase64 extends Error {}

/** The folder of the repository the Editor reads and changes. */
const CONTENT = 'content/';

/**
 * A GraphQL query for many blobs at once, each picked by `{ oid }` or `{ expression }` (rev:path), as b0, b1, …: its
 * text (null for a picture) and whether that was cut short. The values are written into the query as JSON strings,
 * which GraphQL reads the same way; a blob id is hex, and a path is one the Draft or the site already has.
 */
const blobsQuery = (picks) => `query EditorBlobs($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
${picks
  .map(
    (pick, i) =>
      `    b${i}: object(${pick.oid ? `oid: ${JSON.stringify(pick.oid)}` : `expression: ${JSON.stringify(pick.expression)}`}) { ... on Blob { oid text isBinary isTruncated } }`,
  )
  .join('\n')}
  }
}`;

export function createRepo(github) {
  /** The commit a branch is at, or null when there is no such branch. */
  async function head(branch) {
    try {
      return (await github.rest('GET', `/git/ref/heads/${branch}`)).object.sha;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  /**
   * Moves a branch forward to `sha`, a commit that comes after where it is: false when it has moved on meanwhile
   * (GitHub answers 422: not a fast forward). Never by force, so nothing on the branch is ever lost.
   */
  async function move(branch, sha) {
    try {
      await github.rest('PATCH', `/git/refs/heads/${branch}`, { sha, force: false });
      return true;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) return false;
      throw error;
    }
  }

  /** Makes a branch at `sha`: false when it is there already (GitHub answers 422). */
  async function create(branch, sha) {
    try {
      await github.rest('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha });
      return true;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) return false;
      throw error;
    }
  }

  /** { sha, tree, parents, message, author, committer } of a commit. */
  async function commit(sha) {
    const c = await github.rest('GET', `/git/commits/${sha}`);
    return {
      sha: c.sha,
      tree: c.tree.sha,
      parents: c.parents.map((p) => p.sha),
      message: c.message,
      author: c.author,
      committer: c.committer,
    };
  }

  /**
   * A new commit of `base`'s tree with `changes` made ({ path: text, null to remove, or { sha } for a blob already
   * made }), coming after `parents` (`base` alone unless said). Resolves to the new commit's sha; no branch moves.
   * GitHub makes the signed-in person its author.
   */
  async function commitOnto(base, changes, { message, parents = [base] }) {
    const { tree: baseTree } = await commit(base);
    const tree = Object.entries(changes).map(([path, change]) =>
      change === null
        ? { path, mode: '100644', type: 'blob', sha: null }
        : typeof change === 'string'
          ? { path, mode: '100644', type: 'blob', content: change }
          : { path, mode: '100644', type: 'blob', sha: change.sha },
    );
    const made = tree.length ? (await github.rest('POST', '/git/trees', { base_tree: baseTree, tree })).sha : baseTree;
    return (await github.rest('POST', '/git/commits', { message, tree: made, parents })).sha;
  }

  /** A commit with the very tree of `treeOf` (a commit), coming after `parents`. */
  async function commitTree(parents, treeOf, { message }) {
    const { tree } = await commit(treeOf);
    return (await github.rest('POST', '/git/commits', { message, tree, parents })).sha;
  }

  /**
   * Makes a blob of a picture sent as base64 text (`base64`, a stream: the browser encodes it, so the Worker only
   * passes it on), and resolves to its sha.
   */
  async function blob(base64) {
    const encoder = new TextEncoder();
    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    let refused = false;
    (async () => {
      try {
        await writer.write(encoder.encode('{"encoding":"base64","content":"'));
        const reader = base64.getReader();
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          // base64 holds no character JSON would need escaped; anything else is not base64, and is refused
          const bytes = typeof part.value === 'string' ? encoder.encode(part.value) : part.value;
          if (
            bytes.some(
              (b) => !((b >= 65 && b <= 90) || (b >= 97 && b <= 122) || (b >= 47 && b <= 57) || b === 43 || b === 61),
            )
          ) {
            refused = true;
            throw new NotBase64('not base64');
          }
          await writer.write(bytes);
        }
        await writer.write(encoder.encode('"}'));
        await writer.close();
      } catch (error) {
        await writer.abort(error);
      }
    })();
    try {
      return (await github.rest('POST', '/git/blobs', readable)).sha;
    } catch (error) {
      throw refused ? new NotBase64('not base64') : error;
    }
  }

  /**
   * How `head` differs from `base`: { mergeBase, ahead, files }, `files` the paths changed since the commit both come
   * from, each { path, sha (null when removed) }. A rename is its old path removed and its new one added.
   */
  async function compare(base, headSha) {
    const c = await github.rest('GET', `/compare/${base}...${headSha}`);
    const files = [];
    for (const f of c.files ?? []) {
      if (f.status === 'renamed') files.push({ path: f.previous_filename, sha: null });
      files.push({ path: f.filename, sha: f.status === 'removed' ? null : f.sha });
    }
    return { mergeBase: c.merge_base_commit.sha, ahead: c.ahead_by, files };
  }

  /**
   * The blobs `picks` names ({ oid } or { expression }), in one GraphQL call: for each, its text, { sha } for a
   * picture (anything GitHub calls binary), or null when there is no such file. A text GitHub cuts short (a large
   * one) is read whole on its own, so it is never saved back shorter than it was.
   */
  async function blobs(picks) {
    if (!picks.length) return [];
    const { repository } = await github.graphql(blobsQuery(picks));
    return Promise.all(
      picks.map(async (_, i) => {
        const blob = repository[`b${i}`];
        if (!blob?.oid) return null;
        if (blob.isBinary || (blob.text === null && !blob.isTruncated)) return { sha: blob.oid };
        return blob.isTruncated ? (await blobBytes(blob.oid)).text() : blob.text;
      }),
    );
  }

  /**
   * Every file under content/ at a commit, however deep, by its path: a text file as its text, a picture as { sha }
   * (its blob, which media() serves); and the publication list, which is read on its own as it is large. Files whose
   * names start with a dot (.DS_Store) are left out, as the build leaves them out.
   */
  async function contentFiles(sha) {
    const { tree } = await commit(sha);
    const [listing, publications] = await Promise.all([
      github.rest('GET', `/git/trees/${tree}?recursive=1`),
      file(sha, FILES.publications).then((response) => response.text()),
    ]);
    // GitHub lists at most 100,000 entries in one answer; anything left out would look removed
    if (listing.truncated) throw new Error('The repository has too many files for the Editor to read.');
    const entries = listing.tree.filter(
      (entry) => entry.type === 'blob' && entry.path.startsWith(CONTENT) && !entry.path.split('/').at(-1).startsWith('.'),
    );
    const read = await blobs(entries.map((entry) => ({ oid: entry.sha })));
    const files = Object.fromEntries(entries.map((entry, i) => [entry.path, read[i]]));
    files[FILES.publications] = publications;
    return files;
  }

  /** The texts of the text files among `paths` at a commit, by path; one not there is left out. */
  async function texts(sha, paths) {
    const read = await blobs(paths.map((path) => ({ expression: `${sha}:${path}` })));
    return Object.fromEntries(paths.flatMap((path, i) => (typeof read[i] === 'string' ? [[path, read[i]]] : [])));
  }

  /** A blob's bytes, as a Response. */
  const blobBytes = (sha) => github.raw(`/git/blobs/${sha}`);

  /** The contents API's address of a file at a commit. */
  const contentsPath = (sha, path) => `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`;

  /** A file's bytes at a commit, as a Response. */
  const file = (sha, path) => github.raw(contentsPath(sha, path));

  /** Whether a file is at `path` at a commit. */
  async function exists(sha, path) {
    try {
      await github.rest('GET', contentsPath(sha, path));
      return true;
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return false;
      throw error;
    }
  }

  /**
   * The newest deploy of the site: { commit, state } (state: GitHub's word for its newest status, such as
   * in_progress, success or failure), or null when there has been none. GitHub records one for each commit the
   * "Deploy" workflow publishes, as a deployment to its environment `site` (.github/workflows/deploy.yml).
   */
  async function siteDeployment() {
    const [newest] = await github.rest('GET', `/deployments?environment=${SITE_ENVIRONMENT}&per_page=1`);
    if (!newest) return null;
    const [status] = await github.rest('GET', `/deployments/${newest.id}/statuses?per_page=1`);
    return { commit: newest.sha, state: status?.state ?? 'pending' };
  }

  return {
    head,
    move,
    create,
    commit,
    commitOnto,
    commitTree,
    blob,
    compare,
    contentFiles,
    texts,
    file,
    exists,
    blobBytes,
    siteDeployment,
  };
}
