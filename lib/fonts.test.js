// The fallback faces keep the page from shifting while Montserrat loads (styles/fonts.css). A browser takes the first
// family in the stack that has any face at all, and the closest weight within it, so every weight Montserrat comes in
// needs a fallback face of its own in that one family.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../styles/fonts.css', import.meta.url), 'utf8');
const faces = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, body]) => ({
  family: body.match(/font-family:\s*'?([^;']+)'?;/)[1],
  weight: body.match(/font-weight:\s*(\d+)/)[1],
  style: body.match(/font-style:\s*(\w+)/)?.[1] ?? 'normal',
}));
const key = ({ weight, style }) => `${weight} ${style}`;

test('every weight and style Montserrat comes in has a fallback face of the same weight, in the one fallback family', () => {
  const stack = css
    .match(/--font-sans:\s*([^;]+);/)[1]
    .split(',')
    .map((family) => family.trim().replace(/^'|'$/g, ''));
  const fallbacks = stack.filter((family) => family.startsWith('Montserrat fallback'));
  assert.equal(fallbacks.length, 1, `the stack names ${fallbacks.length} fallback families`);
  const real = faces.filter((face) => face.family === 'Montserrat').map(key);
  const fallback = faces.filter((face) => face.family === fallbacks[0]).map(key);
  for (const face of real) assert.ok(fallback.includes(face), `no fallback face for Montserrat ${face}`);
});
