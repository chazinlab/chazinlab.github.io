// The Draft in the browser (edit/draft.js), against a Worker held in memory: saving, someone else saving first, and
// where the Draft stands. What the real Worker does is tested in test/editor-worker.test.js, and the two together in
// a browser in test/editor-browser.test.js; here each turn of the Draft's own rules is tried in a moment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERROR } from '../lib/editor-errors.js';
import { ApiError } from '../edit/api.js';
import { createDraft } from '../edit/draft.js';

/** A Worker in memory: the Draft's files at numbered heads, turning away a save on any head but the newest. */
function worker(files = { 'content/a.md': 'A\n', 'content/b.md': 'B\n' }) {
  const site = { ...files };
  const w = {
    head: 1,
    files: { ...files },
    sent: [],
    /** Makes the next `n` saves find that someone else saved first, changing `path` to `text` each time. */
    othersSave(n, path, text) {
      w.racing = { n, path, text };
    },
    async request(method, path, body) {
      w.sent.push(`${method} ${path}`);
      if (method === 'GET' && path === '/api/draft') {
        const changed = Object.keys({ ...site, ...w.files }).filter((p) => site[p] !== w.files[p]);
        const sitesTexts = Object.fromEntries(changed.filter((p) => p in site).map((p) => [p, site[p]]));
        return { head: `h${w.head}`, files: { ...w.files }, changed, site: sitesTexts, publishing: null, failed: null };
      }
      if (method === 'PUT' && path === '/api/draft') {
        if (w.racing?.n > 0) {
          w.racing.n--;
          w.head++;
          w.files[w.racing.path] = w.racing.text;
        }
        if (body.head !== `h${w.head}`)
          throw new ApiError(409, { error: ERROR.MOVED, message: 'Someone else saved first.' });
        for (const [p, text] of Object.entries(body.files)) {
          if (text === null) delete w.files[p];
          else w.files[p] = text;
        }
        w.head++;
        return { head: `h${w.head}` };
      }
      if (method === 'POST' && path === '/api/publish') {
        if (body.head !== `h${w.head}`) throw new ApiError(409, { error: ERROR.MOVED, message: 'Moved.' });
        Object.assign(site, w.files);
        return { commit: 'published' };
      }
      throw new Error(`not expected: ${method} ${path}`);
    },
  };
  return w;
}

/** A page that is never put away, and never left. */
const page = {
  document: { hidden: false, addEventListener() {} },
  addEventListener() {},
  setInterval() {},
};

async function draftOn(w) {
  const heard = [];
  const draft = createDraft({ onChange: (reason) => heard.push(reason), request: w.request, page });
  await draft.load();
  return { draft, heard };
}

const append = (path, text) => (files) => ({ ...files, [path]: files[path] + text });
const remove = (path) => (files) => {
  const { [path]: _, ...rest } = files;
  return rest;
};

test('a change shows at once, and only what it changed is saved', async () => {
  const w = worker();
  const { draft, heard } = await draftOn(w);
  assert.equal(draft.status().kind, 'live');
  draft.change(append('content/a.md', 'more\n'));
  assert.equal(draft.state.files['content/a.md'], 'A\nmore\n');
  assert.ok(heard.includes('files'));
  assert.equal(draft.status().kind, 'saving');
  await draft.flush();
  assert.deepEqual(w.files, { 'content/a.md': 'A\nmore\n', 'content/b.md': 'B\n' });
  assert.equal(w.sent.filter((s) => s.startsWith('PUT')).length, 1);
  assert.deepEqual(draft.status(), {
    kind: 'changes',
    changes: ['content/a.md'],
    canPublish: true,
    canDiscard: true,
    canUndo: false,
  });
});

test('when someone else saved first, the changes are made again on their files and nothing is lost', async () => {
  const w = worker();
  const { draft } = await draftOn(w);
  draft.change(append('content/a.md', 'mine\n'));
  w.othersSave(1, 'content/b.md', 'B theirs\n');
  await draft.flush();
  assert.deepEqual(w.files, { 'content/a.md': 'A\nmine\n', 'content/b.md': 'B theirs\n' });
  assert.deepEqual(draft.state.files, w.files);
  assert.equal(draft.state.error, null);
});

test('a save turned away again and again says so, and nothing is published without it', async () => {
  const w = worker();
  const { draft } = await draftOn(w);
  draft.change(append('content/a.md', 'mine\n'));
  w.othersSave(99, 'content/b.md', 'B theirs\n');
  await draft.flush();
  assert.equal(draft.status().kind, 'error');
  assert.equal(draft.state.error.data.error, ERROR.BUSY);
  assert.equal(draft.status().canPublish, false);
  await assert.rejects(draft.publish(), (error) => error.data.error === ERROR.BUSY);
  assert.ok(!w.sent.includes('POST /api/publish'));
});

test('a Publish first saves what is not saved yet, and goes from the Draft as saved', async () => {
  const w = worker();
  const { draft } = await draftOn(w);
  draft.change(append('content/a.md', 'published\n'));
  await draft.publish();
  assert.deepEqual(w.sent.slice(-2), ['PUT /api/draft', 'POST /api/publish']);
  assert.equal(draft.status().kind, 'publishing');
  assert.equal(draft.status().canPublish, false);
  // nothing is changed while the site goes live
  const heard = [];
  const held = createDraft({ onChange: (reason) => heard.push(reason), request: w.request, page });
  await held.load();
  held.state.publishing = { started: new Date().toISOString() };
  held.change(append('content/a.md', 'x'));
  assert.deepEqual(heard, ['held']);
});

test('offline, the Draft keeps its changes and can still be published once back', async () => {
  const w = worker();
  const offline = async () => {
    throw new ApiError(0, { error: ERROR.OFFLINE, message: 'No connection.' });
  };
  let connection = w.request;
  const draft = createDraft({ onChange() {}, request: (...args) => connection(...args), page });
  await draft.load();
  draft.change(append('content/a.md', 'later\n'));
  connection = offline;
  await draft.flush();
  assert.equal(draft.status().kind, 'error');
  assert.equal(draft.status().canPublish, true);
  connection = w.request;
  await draft.publish();
  assert.equal(w.files['content/a.md'], 'A\nlater\n');
});

test('something removed keeps its text, so it can still be named', async () => {
  const w = worker();
  const { draft } = await draftOn(w);
  draft.change(remove('content/b.md'));
  await draft.flush();
  assert.equal(draft.state.files['content/b.md'], undefined);
  assert.equal(draft.state.site['content/b.md'], 'B\n');
});
