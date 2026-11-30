import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figureSizing, headshotSizing, logoSizing } from './pictures.js';

const widths = (sizing) => sizing.srcset.map(({ descriptor }) => descriptor);

test('a large figure is offered at every standard width, shown at its own size', () => {
  const sizing = figureSizing({ width: 2376, height: 2224 });
  assert.deepEqual(widths(sizing), ['480w', '800w', '1200w', '1600w']);
  assert.deepEqual(sizing.src, { width: 2376, height: 2224 });
  assert.deepEqual([sizing.width, sizing.height], [2376, 2224]);
});

test('a figure narrower than the widest standard width is also offered at its own width, never enlarged', () => {
  assert.deepEqual(widths(figureSizing({ width: 1542, height: 721 })), ['480w', '800w', '1200w', '1542w']);
  assert.deepEqual(widths(figureSizing({ width: 300, height: 200 })), ['300w']);
});

test("every copy of a figure keeps the figure's shape, its height rounded to a whole pixel", () => {
  assert.deepEqual(
    figureSizing({ width: 2376, height: 2224 }).srcset.map(({ copy }) => copy),
    [
      { width: 480, height: 449 },
      { width: 800, height: 749 },
      { width: 1200, height: 1123 },
      { width: 1600, height: 1498 },
    ],
  );
});

test('a headshot is one 400 × 500 copy cut from the top', () => {
  assert.deepEqual(headshotSizing(), { src: { width: 400, height: 500, top: true }, srcset: [], width: 400, height: 500 });
});

test('a logo has a copy for each screen density, each that many times as wide', () => {
  const sizing = logoSizing({ width: 2139, height: 741 }, 100);
  assert.deepEqual([sizing.width, sizing.height], [289, 100]);
  assert.deepEqual(
    sizing.srcset.map(({ copy, descriptor }) => `${copy.width} ${descriptor}`),
    ['289 1x', '578 2x', '867 3x'],
  );
});
