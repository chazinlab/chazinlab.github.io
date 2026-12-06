// The site's real content (content/ and data/), which lab members change with every Publish: whatever it holds, it
// must be content the build accepts. Nothing here says what the content is, so an ordinary edit never fails these; only
// a broken one does, which a deploy should stop for. (What the Editor and the pages do with content is tested on the
// fixture site, test/fixtures/site, whose content only a change to the tests changes.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readContent } from '../lib/content.js';
import { contentFiles } from '../scripts/build.js';
import { picturesInUse } from '../edit/changes.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = () => readContent(contentFiles(root), { hasFile: (path) => existsSync(join(root, path)) });

test('the content as it is on the site passes every rule the build checks', () => {
  assert.doesNotThrow(read);
});

test('every picture the real content shows is one the Editor counts as in use, so none is removed while shown', () => {
  const files = Object.fromEntries(contentFiles(root));
  const content = read();
  const shown = [
    ...content.home.gallery.map((slide) => slide.image),
    ...content.projects.map((project) => project.figure),
    ...content.members.map((member) => member.photo),
  ].filter(Boolean);
  assert.deepEqual([...picturesInUse(files)].sort(), shown.sort());
});
