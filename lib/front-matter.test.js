import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFrontMatter } from './front-matter.js';

test('a file saved with a byte-order mark reads as it does without one', () => {
  const text = '---\nname: Jane\n---\n\nBio.\n';
  assert.equal(readFrontMatter(text).data.name, 'Jane');
  assert.deepEqual(readFrontMatter('\uFEFF' + text), readFrontMatter(text));
});
