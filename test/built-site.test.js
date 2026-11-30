// Builds the real site into a temporary folder and checks what a visitor gets: every page, and every address a page
// points to on the site itself resolves to a file that was built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../scripts/build.js';

const outDir = mkdtempSync(join(tmpdir(), 'lab-site-'));
const { pages } = await build({ outDir, log: () => {} });
const html = (file) => readFileSync(join(outDir, file), 'utf8');
process.on('exit', () => rmSync(outDir, { recursive: true, force: true }));

test('builds every page, each with its own title and address', () => {
  assert.deepEqual(
    pages.map((page) => page.file),
    ['index.html', 'research/index.html', 'people/index.html', 'publications/index.html', 'contact/index.html', '404.html'],
  );
  for (const page of pages) {
    const text = html(page.file);
    assert.match(text, /^<!DOCTYPE html><html lang="en"><head>/, page.file);
    assert.match(
      text,
      new RegExp(`<link rel="canonical" href="https://chazinlab\\.github\\.io${page.path.replace('.', '\\.')}">`),
      page.file,
    );
  }
  assert.match(html('people/index.html'), /<title>People · Chazin Lab<\/title>/);
  assert.match(html('index.html'), /<title>Chazin Lab<\/title>/);
});

test('every address a page points to on the site resolves to a built file', () => {
  const missing = [];
  for (const page of pages) {
    const text = html(page.file);
    const addresses = [
      ...[...text.matchAll(/(?:href|src)="(\/[^"#?]*)/g)].map((match) => match[1]),
      ...[...text.matchAll(/srcset="([^"]+)"/g)].flatMap((match) =>
        match[1].split(', ').map((entry) => entry.split(' ')[0]),
      ),
      ...[...text.matchAll(/url\((\/[^)]+)\)/g)].map((match) => match[1]),
    ];
    for (const address of new Set(addresses)) {
      const file = join(outDir, address);
      if (!existsSync(file) && !existsSync(join(file, 'index.html'))) missing.push(`${page.file} → ${address}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the sitemap lists every page but the one for unknown addresses; robots.txt points to it', () => {
  const sitemap = html('sitemap-0.xml');
  assert.deepEqual(
    [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]),
    ['/', '/contact/', '/people/', '/publications/', '/research/'].map((path) => `https://chazinlab.github.io${path}`),
  );
  assert.match(html('sitemap-index.xml'), /<loc>https:\/\/chazinlab\.github\.io\/sitemap-0\.xml<\/loc>/);
  assert.match(html('robots.txt'), /Sitemap: https:\/\/chazinlab\.github\.io\/sitemap-index\.xml/);
});

test('the Publications page lists every publication, with its search', () => {
  const count = JSON.parse(readFileSync(new URL('../data/publications.json', import.meta.url), 'utf8')).length;
  const text = html('publications/index.html');
  assert.equal(text.match(/<li data-search=/g).length, count);
  assert.match(text, new RegExp(`<p class="lede">${count} publications, updated automatically from PubMed\\.</p>`));
  assert.match(text, /<script type="module">[^<]*#pub-search/);
});
