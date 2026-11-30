import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attrs, html, raw } from './html.js';

test('escapes every value, so text from a content file never becomes markup', () => {
  assert.equal(
    String(html`<p>${'<b>D\'Souza & "co"</b>'}</p>`),
    '<p>&lt;b&gt;D&#39;Souza &amp; &quot;co&quot;&lt;/b&gt;</p>',
  );
});

test('places finished HTML, from html`` or raw(), as it is', () => {
  assert.equal(String(html`<div>${html`<i>${'a'}</i>`}${raw('<br>')}</div>`), '<div><i>a</i><br></div>');
});

test('joins lists and leaves nothing for null, undefined and false', () => {
  assert.equal(
    String(
      html`<ul>
        ${['a', 'b'].map((x) => html`<li>${x}</li>`)}${null}${undefined}${false}
      </ul>`,
    ),
    '<ul><li>a</li><li>b</li></ul>',
  );
});

test("drops a template's own line breaks and indentation, but keeps a space written before a line break and never touches values", () => {
  const out = html`
    <p>
      Try the <a href="/">home page</a>,${' '}
      <a href="/people">People</a>
      ${'line one\n  line two'}
    </p>
  `;
  assert.equal(String(out), '<p>Try the <a href="/">home page</a>, <a href="/people">People</a>line one\n  line two</p>');
});

test('writes attributes in order, leaves out empty ones and writes true bare', () => {
  assert.equal(
    String(attrs({ src: '/a.webp', alt: 'A "quote"', srcset: undefined, hidden: true, loading: false })),
    ' src="/a.webp" alt="A &quot;quote&quot;" hidden',
  );
});
