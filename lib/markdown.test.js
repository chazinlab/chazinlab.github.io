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

test('HTML written in the text is shown as text, never run', () => {
  const html = String(renderMarkdown('<script>alert(1)</script>\n\nHi <img src=x onerror=alert(1)> there'));
  assert.doesNotMatch(html, /<script|<img/);
  assert.match(html, /&lt;script&gt;/);
});

test('a link or picture is kept only to a web, mail, phone, relative or in-page address', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'vbscript:x'])
    assert.doesNotMatch(String(renderMarkdown(`[x](<${bad}>) ![y](<${bad}>)`)), /href=|src=/, bad);
  for (const good of [
    'https://a.edu/x',
    'http://a.edu',
    'mailto:a@b.edu',
    'tel:+16155551212',
    '/people/',
    '../x.png',
    '#top',
  ])
    assert.match(String(renderMarkdown(`[x](${good})`)), /<a href=/, good);
});

test('a heading never takes the id of the page’s own main, and one with no letters still has an id', () => {
  assert.match(String(renderMarkdown('### Main')), /<h3 id="main-1">/);
  assert.match(String(renderMarkdown('### !!!')), /<h3 id="section">/);
});
