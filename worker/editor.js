// What the Editor does with the repository (worker/repo.js): the Draft, kept on its own branch, one commit per save;
// Publish, which puts the Draft's changes on `main` in one commit, for the "Deploy" workflow to build and publish;
// Discard; and Undo publish. Nothing here knows what the content means: it moves files.
//
// While a Publish goes live, the Draft holds still, so nothing is changed on files about to change under it. Whether
// it is live is told by GitHub: each deploy of the "Deploy" workflow is recorded as a deployment of a commit to the
// environment `site`, with a status (worker/repo.js siteDeployment), which says at once whether it went live or
// failed, with no cache between. An empty Draft (one that changes nothing) shows `main` as it is.
//
// The Draft branch only ever moves forward. Every save, picture, publish and discard is a commit that comes after the
// Draft as it was read, and the branch is moved onto it only from there (worker/repo.js `move`), so nothing anyone
// saved is ever moved out from under them: a publish is a commit after both `main` and the Draft, a discard one with
// `main`'s files after both, and a save on an empty Draft one on `main` that also comes after the Draft. `main`
// therefore holds the Draft's saves as the second parents of its publishes; its own story is its first parents.

import { DRAFT, NotBase64 } from './repo.js';
import { ERROR } from '../lib/editor-errors.js';
import { PICTURE_TYPES, isEditableText, isPictureFile, isPicturePath } from '../lib/content.js';

/** Something the Editor cannot do now: an HTTP status, a code the browser reads, and words for the person editing. */
export class EditorError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** Refuses a request the Editor's page would never send: 400. */
function expect(ok, what) {
  if (!ok)
    throw new EditorError(400, ERROR.BODY, `The Editor was sent ${what} it does not take. Reload the page and try again.`);
}
const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;

// Marks a commit the Editor made, and what it was, as git trailers.
const TRAILER = 'Edited-with: the Editor';
const action = (message) => message.match(/^Editor-action: (\w+)/m)?.[1] ?? null;

// A publish not live within this long has gone wrong: it is no longer waited on.
const GRACE = 15 * 60 * 1000;

// The largest picture the Editor takes, as the base64 text the browser sends (a third larger than the picture). The
// browser makes every picture smaller than this first (edit/pictures.js); this is only the Worker's own limit.
const MAX_UPLOAD = 20 * 1024 * 1024;

/** A commit message's first line, naming at most a few files. */
function summary(verb, paths) {
  const named = paths.slice(0, 3).join(', ');
  return `${verb} ${named}${paths.length > 3 ? ` and ${paths.length - 3} more` : ''}`;
}

/**
 * The Editor on `repo`. `main` is the branch the site is published from; `deployed()` resolves to the newest deploy of
 * the site, { commit, state } (repo.siteDeployment), or null; `grace` is how long a publish may take to go live.
 */
export function createEditor(repo, { main: MAIN = 'main', deployed, grace = GRACE, now = () => Date.now() } = {}) {
  /**
   * Where the Draft is: { main, tip, head, parents, changed }. `tip` is the branch's own commit (made from `main` the
   * first time). `head` is the commit its files are read from and changed on: `tip` while the Draft changes anything,
   * else `main`, so an empty Draft is the site as it is without the branch being moved there. A commit saved on `head`
   * comes after `parents`, which always lead back to `tip`, so the branch moves onto it forward. `changed`: the files
   * the Draft changes, as repo.compare lists them.
   */
  async function where() {
    const [main, found] = await Promise.all([repo.head(MAIN), repo.head(DRAFT)]);
    // made the first time; someone else making it at the same moment does as well
    const tip = found ?? ((await repo.create(DRAFT, main)) ? main : await repo.head(DRAFT));
    if (tip === main) return { main, tip, head: main, parents: [main], changed: [] };
    const { files, ahead } = await repo.compare(main, tip);
    if (files.length) return { main, tip, head: tip, parents: [tip], changed: files };
    // nothing of its own: behind `main` (a commit on `main` comes after it), or holding only commits that change nothing
    return { main, tip, head: main, parents: ahead ? [main, tip] : [main], changed: [] };
  }

  /**
   * Whether a Publish (or Undo publish) is live: { publishing, failed }. Only one the Editor made counts: `main`'s newest
   * commit when the Editor made it, live once the newest deployment is of it and went through; `failed` as soon as
   * that deployment failed, or when none went through within `grace` of the commit (the workflow failed before
   * deploying). Until then, `publishing` ({ started, until }). A push to `main` from anywhere else (a change to the
   * code, the monthly publication refresh) never holds the Editor still, nor is said to be a publish that failed.
   */
  async function liveness() {
    const [mainHead, live] = await Promise.all([repo.head(MAIN), deployed()]);
    if (live?.commit === mainHead && live.state === 'success') return { publishing: null, failed: null };
    const tip = await repo.commit(mainHead);
    if (!['publish', 'undo'].includes(action(tip.message))) return { publishing: null, failed: null };
    const made = Date.parse(tip.committer?.date ?? tip.author?.date ?? 0);
    const gaveUp = live?.commit === mainHead && ['failure', 'error', 'inactive'].includes(live.state);
    if (gaveUp || now() - made >= grace) return { publishing: null, failed: { since: new Date(made).toISOString() } };
    return {
      publishing: { started: new Date(made).toISOString(), until: new Date(made + grace).toISOString() },
      failed: null,
    };
  }
  const publishing = async () => (await liveness()).publishing;

  /**
   * The Draft as the browser draws it: { head, files (content/ by path, pictures as { sha }), changed (paths that
   * differ from `main`), site (the texts on `main` of the changed files, so something removed can still be named),
   * publishing, failed, lastPublish }. Reading it changes nothing.
   */
  async function state() {
    const [draft, { publishing: busy, failed }, last] = await Promise.all([where(), liveness(), lastPublish()]);
    const changed = draft.changed.map((f) => f.path);
    const [files, site] = await Promise.all([repo.contentFiles(draft.head), repo.texts(draft.main, changed)]);
    return { head: draft.head, files, changed, site, publishing: busy, failed, lastPublish: last };
  }

  async function notWhilePublishing() {
    const busy = await publishing();
    if (busy)
      throw new EditorError(423, ERROR.PUBLISHING, 'Your last changes are still going live. Edit again in a moment.', {
        publishing: busy,
      });
  }

  const moved = (head) => new EditorError(409, ERROR.MOVED, 'Someone else saved changes first.', { head });

  /** The Draft (where()), when it is still the one the browser last read (`head`); else 409. */
  async function expectHead(head) {
    const draft = await where();
    if (draft.head !== head) throw moved(draft.head);
    return draft;
  }

  /**
   * The Draft as expectHead gives it, while the site is not going live: both asked of GitHub at once, and going live
   * said first when both refuse, so the browser holds still rather than reading the Draft again for nothing.
   */
  async function readyToChange(head) {
    const [live, draft] = await Promise.allSettled([notWhilePublishing(), expectHead(head)]);
    for (const answer of [live, draft]) if (answer.status === 'rejected') throw answer.reason;
    return draft.value;
  }

  /**
   * Saves files into the Draft (`files`: content files' paths to their text, or null to remove one; a picture can only
   * be removed, wherever it is under content/ and however it is named), on top of `head`, the Draft the browser last
   * read: one commit. Moved since (someone else saved), nothing is saved, and 409.
   */
  async function save({ head, files }) {
    expect(typeof head === 'string', 'a Draft');
    expect(isPlainObject(files) && Object.values(files).every((text) => typeof text === 'string' || text === null), 'files');
    for (const [path, text] of Object.entries(files)) {
      const allowed = isEditableText(path) || (text === null && isPictureFile(path));
      if (!allowed) throw new EditorError(400, ERROR.PATH, `The Editor does not change ${path}.`);
    }
    const draft = await readyToChange(head);
    if (!Object.keys(files).length) return { head };
    const sha = await repo.commitOnto(draft.head, files, {
      message: `${summary('Edit', Object.keys(files))}\n\n${TRAILER}\nEditor-action: save`,
      parents: draft.parents,
    });
    if (!(await repo.move(DRAFT, sha))) throw moved((await where()).head);
    return { head: sha };
  }

  /**
   * Adds a picture to the Draft at `path` (one of the picture folders, lib/content.js), or, when that is taken, at the
   * same name numbered (jane-doe-2.jpg): its own commit, on whatever the Draft is at. Resolves to { path, sha, head,
   * parent }: `sha` the picture's blob, `parent` the commit it went on top of, so the browser knows whether it missed
   * anyone else's save. The picture comes as its base64 text (`base64`, a stream `length` long), which the browser
   * makes, so the Worker passes it on without reading it.
   */
  async function upload({ base64, length, path }) {
    if (typeof path !== 'string' || !isPicturePath(path)) {
      throw new EditorError(
        415,
        ERROR.TYPE,
        `The Editor keeps pictures as ${Object.keys(PICTURE_TYPES).join(', ')} in the content's picture folders.`,
      );
    }
    if (!(length > 0) || !base64) throw new EditorError(400, ERROR.EMPTY, 'The picture is empty.');
    if (length > MAX_UPLOAD) throw new EditorError(413, ERROR.LARGE, 'The picture is too large.');
    await notWhilePublishing();
    let sha;
    try {
      sha = await repo.blob(base64);
    } catch (error) {
      if (error instanceof NotBase64)
        throw new EditorError(400, ERROR.NOT_BASE64, 'The picture did not arrive whole. Try again.');
      throw error;
    }
    const dot = path.lastIndexOf('.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const draft = await where();
      let at = path;
      for (let n = 2; await repo.exists(draft.head, at); n++) at = `${path.slice(0, dot)}-${n}${path.slice(dot)}`;
      const head = await repo.commitOnto(
        draft.head,
        { [at]: { sha } },
        { message: `Add ${at}\n\n${TRAILER}\nEditor-action: upload`, parents: draft.parents },
      );
      if (await repo.move(DRAFT, head)) return { path: at, sha, head, parent: draft.head };
    }
    throw new EditorError(409, ERROR.BUSY, 'Too many saves at once. Try again.');
  }

  /** A picture's bytes, by its blob's sha (as the Draft's files name it). */
  async function media(sha) {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new EditorError(400, ERROR.PATH, 'Not a picture.');
    return repo.blobBytes(sha);
  }

  /**
   * Publishes the Draft, as the browser last read it (`head`): its changes on `main` in one commit, whatever else
   * reached `main` since the Draft began (a change to the code, the monthly publication refresh) kept. A file changed
   * both ways is not overwritten: 409, naming it. The commit comes after both `main` and the Draft, so each moves
   * forward onto it, and the Draft starts again from what was published; a save made meanwhile stays in the Draft, on
   * top of it.
   */
  async function publish({ head }) {
    expect(typeof head === 'string', 'a Draft');
    await readyToChange(head);
    for (let attempt = 0; attempt < 3; attempt++) {
      const main = await repo.head(MAIN);
      const draft = await repo.compare(main, head);
      if (!draft.files.length) throw new EditorError(400, ERROR.EMPTY, 'There is nothing to publish.');
      let commit;
      const message = `${summary(
        'Publish',
        draft.files.map((f) => f.path),
      )}\n\n${TRAILER}\nEditor-action: publish`;
      const parents = [main, head];
      if (draft.mergeBase === main) {
        commit = await repo.commitTree(parents, head, { message });
      } else {
        const since = await repo.compare(draft.mergeBase, main);
        const both = new Map(since.files.map((f) => [f.path, f.sha]));
        const clashes = draft.files.filter((f) => both.has(f.path) && both.get(f.path) !== f.sha).map((f) => f.path);
        if (clashes.length)
          throw new EditorError(409, ERROR.CLASH, 'Some of what you changed was also changed on the site meanwhile.', {
            paths: clashes,
          });
        const changes = Object.fromEntries(draft.files.map((f) => [f.path, f.sha === null ? null : { sha: f.sha }]));
        commit = await repo.commitOnto(main, changes, { message, parents });
      }
      if (await repo.move(MAIN, commit)) {
        // false when someone saved meanwhile: their save comes after `head`, so the Draft is theirs on what was published
        await repo.move(DRAFT, commit);
        return { commit };
      }
    }
    throw new EditorError(409, ERROR.BUSY, 'The site changed while publishing. Try again.');
  }

  /**
   * Throws the Draft away: it is the site as it is again. The branch moves forward onto a commit of `main`'s files that
   * comes after both it and `main`, so a save made meanwhile is never thrown away with it: 409 instead.
   */
  async function discard({ head }) {
    expect(typeof head === 'string', 'a Draft');
    const draft = await expectHead(head);
    if (draft.head === draft.main) return { head: draft.main };
    const commit = await repo.commitTree([draft.tip, draft.main], draft.main, {
      message: `Discard the Draft\n\n${TRAILER}\nEditor-action: discard`,
    });
    if (!(await repo.move(DRAFT, commit))) throw moved((await where()).head);
    return { head: draft.main };
  }

  // how far back along `main` a publish is looked for, to say who published last
  const LOOK_BACK = 3;

  /**
   * The newest publish on `main`'s own story (its first parents), and whether Undo publish can take it back: only
   * while nothing came after it. { last: { sha, by, at, undoable } or null, tip }: `tip` the commit of `main` this was
   * read at.
   */
  async function newestPublish() {
    const tip = await repo.head(MAIN);
    const story = [await repo.commit(tip)];
    while (story.length < LOOK_BACK && story.at(-1).parents[0]) story.push(await repo.commit(story.at(-1).parents[0]));
    const said = (c, undoable) => ({ sha: c.sha, by: c.author.name, at: c.author.date, undoable });
    if (action(story[0].message) === 'publish') return { last: said(story[0], true), tip };
    const any = story.find((c) => action(c.message) === 'publish');
    return { last: any ? said(any, false) : null, tip };
  }
  const lastPublish = async () => (await newestPublish()).last;

  /**
   * Takes the newest publish back: `main` as it was before it, in a new commit (and the site is built again), made on
   * the very commit of `main` it was checked at, so nothing that reached `main` since is taken back with it.
   */
  async function undo({ sha }) {
    expect(typeof sha === 'string', 'a publish');
    await notWhilePublishing();
    const { last, tip } = await newestPublish();
    if (!last?.undoable || last.sha !== sha)
      throw new EditorError(409, ERROR.TOO_LATE, 'That publish can no longer be undone from here.');
    const before = (await repo.commit(sha)).parents[0];
    const commit = await repo.commitTree([tip], before, {
      message: `Undo publish ${sha.slice(0, 7)}\n\n${TRAILER}\nEditor-action: undo`,
    });
    if (await repo.move(MAIN, commit)) return { commit };
    throw new EditorError(
      409,
      ERROR.TOO_LATE,
      'The site changed meanwhile, so that publish can no longer be undone from here.',
    );
  }

  /** Whether the site is going live, and the newest publish. */
  async function status() {
    const [{ publishing: busy, failed }, last] = await Promise.all([liveness(), lastPublish()]);
    return { publishing: busy, failed, lastPublish: last };
  }

  return { state, save, upload, media, publish, discard, undo, status };
}
