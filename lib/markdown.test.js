import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from './markdown.js';

test('writes paragraphs the way Astro wrote them', () => {
  assert.equal(String(renderMarkdown('[Placeholder]\n\n[Placeholder]\n')), '<p>[Placeholder]</p>\n<p>[Placeholder]</p>\n');
});

test('gives each heading an id made the way GitHub makes them, unique within the text', () => {
  assert.equal(
    String(renderMarkdown('### Graduate Students\n\n### Graduate Students\n')),
    '<h3 id="graduate-students">Graduate Students</h3>\n<h3 id="graduate-students-1">Graduate Students</h3>\n',
  );
});

test('each text has its own heading ids', () => {
  renderMarkdown('### Postdocs');
  assert.match(String(renderMarkdown('### Postdocs')), /id="postdocs"/);
});

test('uses smart punctuation, as Astro did', () => {
  assert.equal(String(renderMarkdown(`The lab's "best" work -- in 2024...`)), '<p>The lab’s “best” work – in 2024…</p>\n');
});

test('links and emphasis work as in GitHub Markdown', () => {
  assert.equal(
    String(renderMarkdown('See *the* [IGP](https://example.edu) or https://vanderbilt.edu')),
    '<p>See <em>the</em> <a href="https://example.edu">IGP</a> or <a href="https://vanderbilt.edu">https://vanderbilt.edu</a></p>\n',
  );
});

test("a heading's id is made from its text as it reads, without markup", () => {
  assert.match(String(renderMarkdown("### *Joining* the lab's team & more")), /<h3 id="joining-the-labs-team--more">/);
});
