// The Draft in the browser: the content's files as the person editing sees them, every change they make
// (edit/changes.js) applied at once and saved to the Draft a moment later (the Worker, worker/editor.js), one save at a
// time. When someone else saved first, the newer files are read and the unsaved changes made again on them, so neither
// loses anything. Pictures go up as they are added. Every so often the Draft is read again, for what someone else did.
// Where the Draft stands (status()) is worked out here; edit/app.js only shows it. Tested in test/edit-draft.test.js.
// Adapted from the Editor of an earlier site.

import { isPicture } from './changes.js';

const SAVE_AFTER = 700; // ms of quiet before a change is saved

/** A file's bytes as base64 text. */
function asBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
const LOOK_EVERY = 20_000; // ms between reading the Draft for someone else's changes

/** An error the Worker answered with: { status, code, message, … }. */
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.message ?? `Error ${status}`);
    this.status = status;
    this.data = data ?? {};
  }
}

// a sign-in renewed by another request at the same moment (worker/index.js): asked again this often, this many times
const RENEWING_WAIT = 1000;
const RENEWING_TRIES = 3;

// the most a request may send and still outlive the page (the browser's limit for keepalive is 64 KiB in all)
const KEEPALIVE_MAX = 48 * 1024;

const SIGNED_OUT = {
  error: 'signed-out',
  message: 'You were signed out. Reload the page to sign in again; your changes are kept.',
};

/**
 * A request to the Worker (worker/index.js); resolves to its answer's JSON. `body` is JSON, or a Blob sent as it is.
 * With `keepalive`, a request small enough goes on even once the page has gone, as a save made just before leaving
 * must.
 */
export async function api(method, path, body, { keepalive = false, tries = RENEWING_TRIES } = {}) {
  // says it comes from the Editor's page (worker/index.js)
  const init = { method, headers: { 'x-editor': '1' } };
  if (body instanceof Blob) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
    if (keepalive && init.body.length <= KEEPALIVE_MAX) init.keepalive = true;
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, {
      error: 'offline',
      message: 'No connection. Your changes are kept here and saved once you are back online.',
    });
  }
  // the Worker always answers in JSON; anything else is Cloudflare's own page, the site not answering for a moment
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new ApiError(response.status, {
      error: 'failed',
      message: 'The site did not answer as it should. Your changes are kept here; try again in a moment.',
    });
  const data = await response.json();
  if (data?.error === 'renewing') {
    if (tries <= 1) throw new ApiError(401, SIGNED_OUT);
    await new Promise((resolve) => setTimeout(resolve, RENEWING_WAIT));
    return api(method, path, body, { keepalive, tries: tries - 1 });
  }
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}

/**
 * The Draft. `onChange(reason)` hears of every change to what it holds: 'files' (draw the page again), 'status'
 * (saving, saved, an error, going live), 'held' (a change not made, as the site is going live). `request` asks the
 * Worker (api, unless a test stands in for it); `page` is the window and document whose comings and goings it follows.
 */
export function createDraft({ onChange, request = api, page = globalThis }) {
  const state = {
    editor: null,
    head: null,
    saved: {}, // the files as the Draft holds them (pictures as { sha })
    files: {}, // as the person editing sees them: saved, and their changes not saved yet
    unsaved: [], // their changes not saved yet, in order, to make again on newer files
    changed: [], // the paths the Draft changes from the site, as the Worker last said
    publishing: null,
    failed: null,
    lastPublish: null,
    saving: false,
    error: null,
  };
  let timer = null;
  let queue = Promise.resolve(); // saves, uploads and the rest, one at a time
  const inTurn = (task) => (queue = queue.then(task, task));

  function adopt(draft) {
    state.head = draft.head;
    state.saved = draft.files;
    state.files = state.unsaved.reduce((files, change) => change(files), draft.files);
    state.changed = draft.changed;
    state.publishing = draft.publishing;
    state.failed = draft.failed ?? null;
    state.lastPublish = draft.lastPublish;
    if (draft.editor) state.editor = draft.editor;
  }

  /**
   * The files as `{ path: text | null }` that differ between what is saved and what is seen. A picture is never sent:
   * it went up on its own (upload), and is only ever removed (null).
   */
  function difference() {
    const changes = {};
    for (const [path, value] of Object.entries(state.files)) {
      if (isPicture(value)) continue;
      if (state.saved[path] !== value) changes[path] = value;
    }
    for (const path of Object.keys(state.saved)) if (!(path in state.files)) changes[path] = null;
    return changes;
  }

  async function saveNow() {
    clearTimeout(timer);
    timer = null;
    if (!state.unsaved.length) return;
    state.saving = true;
    onChange('status');
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const sending = state.unsaved.length;
        const files = { ...state.files };
        const changes = difference();
        try {
          const { head } = await request('PUT', '/api/draft', { head: state.head, files: changes }, { keepalive: true });
          state.head = head;
          state.saved = files;
          // what the Draft now changes from the site, until the Worker next says (a change undone by hand still counts)
          state.changed = [...new Set([...state.changed, ...Object.keys(changes)])];
          state.unsaved = state.unsaved.slice(sending);
          state.error = null;
          break;
        } catch (error) {
          if (!(error instanceof ApiError) || error.data.error !== 'moved') throw error;
          // someone else saved first: their files, with these changes made again on them
          adopt(await request('GET', '/api/draft'));
          onChange('files');
        }
      }
    } catch (error) {
      state.error = error;
      if (error.data?.error === 'publishing') state.publishing = error.data.publishing;
    } finally {
      state.saving = false;
      onChange('status');
      // more changes came while saving
      if (state.unsaved.length && !state.error) schedule();
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => inTurn(saveNow), SAVE_AFTER);
  }

  const flush = () => inTurn(saveNow);

  const changedPaths = () => [...new Set([...state.changed, ...Object.keys(difference())])];

  /**
   * Publish and Discard act on the Draft as last seen (worker/editor.js). When someone else saved since, the Worker
   * refuses, and the newer Draft is shown, so what would be published or thrown away is seen before asking again:
   * never published or thrown away unseen.
   */
  async function onTheDraftSeen(action) {
    try {
      return await action();
    } catch (error) {
      if (!(error instanceof ApiError) || error.data.error !== 'moved') throw error;
      adopt(await request('GET', '/api/draft'));
      onChange('files');
      throw new ApiError(409, {
        ...error.data,
        message: 'Someone else saved changes meanwhile. They are on the page now: look them over, then try again.',
      });
    }
  }

  async function look() {
    if (page.document.hidden || state.saving || timer) return;
    await inTurn(async () => {
      if (state.unsaved.length) return;
      const draft = await request('GET', '/api/draft');
      const moved = draft.head !== state.head;
      adopt(draft);
      onChange(moved ? 'files' : 'status');
    }).catch(() => {});
  }

  return {
    state,

    async load() {
      adopt(await request('GET', '/api/draft'));
      page.setInterval(look, LOOK_EVERY);
      // a change made just before leaving the page is still saved: at once, in turn with any save under way (each
      // outlives the page), as soon as the page is put away, while it can still run, and again as it goes
      const saveBeforeLeaving = () => state.unsaved.length && flush();
      page.document.addEventListener('visibilitychange', () => (page.document.hidden ? saveBeforeLeaving() : look()));
      page.addEventListener('pagehide', saveBeforeLeaving);
      // a save waiting on another cannot start once the page has gone: closing it then asks first
      page.addEventListener('beforeunload', (event) => {
        if (state.unsaved.length || state.saving) event.preventDefault();
      });
    },

    /**
     * Makes a change (edit/changes.js): shown at once, saved a moment later. Not while the site goes live (worker/
     * editor.js): the Editor holds still then, and a change that comes anyway (typed just as it began) is said not made.
     */
    change(change) {
      if (state.publishing) return onChange('held');
      state.files = change(state.files);
      state.unsaved.push(change);
      state.error = null;
      onChange('files');
      schedule();
    },

    /** Saves now, and resolves once everything is saved. */
    flush,

    /**
     * Saves a picture (a Blob, made ready by edit/pictures.js) into the Draft at `path`, or that name numbered when it
     * is taken; resolves to { path, sha }. It goes as base64, which GitHub takes and the browser makes quickly, so the
     * Worker only passes it on. Show it with change(addPicture(path, sha)), and set it where it goes.
     */
    upload(blob, path) {
      return inTurn(async () => {
        const base64 = await asBase64(blob);
        const answer = await request(
          'POST',
          `/api/upload?path=${encodeURIComponent(path)}`,
          new Blob([base64], { type: 'text/plain' }),
        );
        // nobody else saved meanwhile: the Draft is the one held here, plus the picture
        if (answer.parent === state.head) state.head = answer.head;
        state.saved = { ...state.saved, [answer.path]: { sha: answer.sha } };
        state.changed = [...new Set([...state.changed, answer.path])];
        onChange('status');
        return { path: answer.path, sha: answer.sha };
      });
    },

    /** Publishes the Draft, once everything is saved. */
    publish() {
      return inTurn(async () => {
        await saveNow();
        if (state.error) throw state.error;
        const { commit } = await onTheDraftSeen(() => request('POST', '/api/publish', { head: state.head }));
        state.publishing = { started: new Date().toISOString() };
        state.failed = null;
        state.lastPublish = { sha: commit, by: state.editor?.name, at: new Date().toISOString(), undoable: false };
        state.changed = [];
        onChange('status');
      });
    },

    /** Throws away the Draft, changes not yet saved included. */
    discard() {
      return inTurn(async () => {
        clearTimeout(timer);
        timer = null;
        try {
          await onTheDraftSeen(() => request('POST', '/api/discard', { head: state.head }));
        } catch (error) {
          // nothing was thrown away: the changes not yet saved are kept, and saved as ever
          if (state.unsaved.length) schedule();
          throw error;
        }
        state.unsaved = [];
        adopt(await request('GET', '/api/draft'));
        state.error = null;
        onChange('files');
      });
    },

    /** Takes the newest publish back. */
    undo() {
      return inTurn(async () => {
        const { commit } = await request('POST', '/api/undo', { sha: state.lastPublish.sha });
        state.publishing = { started: new Date().toISOString() };
        state.failed = null;
        state.lastPublish = { ...state.lastPublish, undoable: false, undone: commit };
        onChange('status');
      });
    },

    /** Asks whether the site is live yet; once it is, reads the Draft as it now is. Resolves to whether it still goes live. */
    async check() {
      // in turn with the rest, so no two of the Editor's requests ever renew the sign-in at once
      const status = await inTurn(() => request('GET', '/api/status'));
      state.failed = status.failed;
      state.lastPublish = status.lastPublish ?? state.lastPublish;
      if (status.publishing) {
        state.publishing = status.publishing;
        onChange('status');
        return true;
      }
      state.publishing = null;
      await inTurn(async () => adopt(await request('GET', '/api/draft')));
      onChange('files');
      return false;
    },

    /** The paths that differ from the site, saved or not. */
    changedPaths,

    /**
     * Where the Draft stands, for the Editor to show: { kind, changes (changedPaths), canPublish, canDiscard, canUndo }.
     * `kind`, the first that holds: 'publishing' (the site goes live, and nothing can be changed), 'error' (the last
     * save or action did not work: state.error says why), 'saving', 'failed' (the last publish never reached the
     * site), 'changes' (saved, not live yet), 'live' (everything is on the site).
     */
    status() {
      const changes = changedPaths();
      const busy = Boolean(state.publishing);
      const kind = busy
        ? 'publishing'
        : state.error
          ? 'error'
          : state.saving || state.unsaved.length
            ? 'saving'
            : state.failed
              ? 'failed'
              : changes.length
                ? 'changes'
                : 'live';
      // offline, a publish still goes: its changes are saved first, once back online
      const stuck = Boolean(state.error) && state.error.data?.error !== 'offline';
      return {
        kind,
        changes,
        canPublish: !busy && !stuck && changes.length > 0,
        canDiscard: !busy && changes.length > 0,
        canUndo: !busy && !changes.length && Boolean(state.lastPublish?.undoable),
      };
    },
  };
}
