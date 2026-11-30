// Builds the real site into a temporary folder and checks what a visitor gets: every page, and every address a page
// points to on the site itself resolves to a file that was built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NAV } from '../lib/render/layout.js';
import { SITE_URL } from '../lib/site-url.js';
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
    assert.ok(text.includes(`<link rel="canonical" href="${SITE_URL}${page.path}">`), page.file);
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
    NAV.map(({ href }) => `${SITE_URL}${href}`).toSorted(),
  );
  assert.ok(html('sitemap-index.xml').includes(`<loc>${SITE_URL}/sitemap-0.xml</loc>`));
  const robots = html('robots.txt');
  assert.ok(robots.includes(`Sitemap: ${SITE_URL}/sitemap-index.xml`));
  // the Editor shares the address: its sign-in and pages are kept out of search engines
  for (const path of ['/edit', '/api/', '/auth/']) assert.ok(robots.includes(`Disallow: ${path}\n`), path);
});

test('the Publications page lists every publication, with its search', () => {
  const count = JSON.parse(readFileSync(new URL('../data/publications.json', import.meta.url), 'utf8')).length;
  const text = html('publications/index.html');
  assert.equal(text.match(/<li data-search=/g).length, count);
  assert.match(text, new RegExp(`<p class="lede">${count} publications, updated automatically from PubMed\\.</p>`));
  assert.match(text, /<script type="module">[^<]*#pub-search/);
});

test('site icons keep their names, with a fingerprint of their contents so browsers fetch a new one', () => {
  const home = html('index.html');
  for (const icon of ['/favicon.ico', '/favicon.png', '/apple-touch-icon.png']) {
    assert.match(home, new RegExp(`href="${icon.replace('.', '\\.')}\\?v=[0-9a-f]{10}"`), icon);
    assert.ok(existsSync(join(outDir, icon)), icon);
  }
});

test("the Editor is built beside the site, asking for the site's own fonts and icons", () => {
  assert.ok(existsSync(join(outDir, 'edit/app.js')));
  assert.ok(!existsSync(join(outDir, 'edit/assets')) && !existsSync(join(outDir, 'edit/public')));
  const missing = [];
  for (const file of ['edit/index.html', 'edit/edit.css']) {
    for (const [, address] of html(file).matchAll(/(?:href="|url\(')(\/[^"'?]+)/g)) {
      if (!address.startsWith('/edit/') && !existsSync(join(outDir, address))) missing.push(`${file} → ${address}`);
    }
  }
  assert.deepEqual(missing, []);
});
