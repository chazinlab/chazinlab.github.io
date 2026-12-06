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
import { fixtureSite } from './fixture-site.js';

// the site built from the fixture's content (test/fixtures/site), not the real one: lab members change that with every Publish
const fixture = await fixtureSite();
const outDir = mkdtempSync(join(tmpdir(), 'lab-site-'));
const { pages } = await build({ root: fixture.root, outDir, log: () => {} });
const html = (file) => readFileSync(join(outDir, file), 'utf8');
process.on('exit', () => {
  rmSync(outDir, { recursive: true, force: true });
  fixture.remove();
});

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
  const count = JSON.parse(readFileSync(join(fixture.root, 'data/publications.json'), 'utf8')).length;
  const text = html('publications/index.html');
  assert.equal(text.match(/<li data-search=/g).length, count);
  assert.match(text, new RegExp(`<p class="lede">${count} publications, updated automatically from PubMed\\.</p>`));
  const script = text.match(/<script type="module" src="([^"]+)"/)?.[1];
  assert.match(readFileSync(join(outDir, script), 'utf8'), /#pub-search/);
});

test("the home page's gallery shows its slides in one place, the first loaded at once, with its own script", () => {
  const home = html('index.html');
  const gallery = home.match(/<section class="gallery"[\s\S]*?<\/section>/)?.[0];
  assert.ok(gallery, 'the gallery is on the home page');
  const slides = [...gallery.matchAll(/<figure class="gallery__slide[^"]*"[\s\S]*?<\/figure>/g)].map(([slide]) => slide);
  assert.equal(slides.length, 2);
  // only the first is shown without the script, and only it is fetched before the rest of the page
  assert.match(slides[0], /class="gallery__slide is-current"/);
  assert.match(slides[0], /loading="eager"[^>]*fetchpriority="high"/);
  assert.match(slides[1], /loading="lazy"/);
  for (const slide of slides) {
    // each picture is described by its caption, and keeps its shape (width and height) before it arrives
    const [, alt] = slide.match(/alt="([^"]+)"/);
    assert.match(slide, new RegExp(`<figcaption>${alt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}</figcaption>`));
    assert.match(slide, /width="\d+" height="\d+"/);
  }
  // its buttons are there for the script to show, one per slide and one to pause
  assert.match(gallery, /<div class="gallery__controls" hidden>/);
  assert.equal(gallery.match(/class="gallery__dot"/g).length, 2);
  assert.match(gallery, /class="gallery__pause" aria-label="Pause the slides"/);
  const script = home.match(/<script type="module" src="(\/assets\/gallery\.[0-9a-f]+\.js)"><\/script>/)?.[1];
  assert.ok(script && existsSync(join(outDir, script)), 'the gallery script is a fingerprinted file, built');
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

test('no page runs script written into it, so a CSP can forbid inline script', () => {
  for (const page of pages) {
    const text = html(page.file);
    assert.doesNotMatch(text, /<script(?![^>]*\ssrc=)/i, `${page.file} has an inline script`);
    assert.doesNotMatch(text, /\son[a-z]+=/i, `${page.file} has an event handler`);
  }
  const search = html('publications/index.html').match(
    /<script type="module" src="(\/assets\/publications-search\.[0-9a-f]+\.js)"><\/script>/,
  );
  assert.ok(search, 'the search script is a fingerprinted file');
  assert.ok(existsSync(join(outDir, search[1])), 'and it was built');
});

test('the site is served with security headers, and its fingerprinted files are cached for good', () => {
  const rules = html('_headers');
  for (const header of [
    "Content-Security-Policy: default-src 'self'",
    "script-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    'X-Content-Type-Options: nosniff',
    'Referrer-Policy: strict-origin-when-cross-origin',
    'Strict-Transport-Security: max-age=31536000',
  ])
    assert.ok(rules.includes(header), header);
  assert.match(rules, /\/assets\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/);
});

const textOf = (markup) =>
  markup
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

test('every page has one h1 and no heading skips a level', () => {
  for (const page of pages) {
    const levels = [...html(page.file).matchAll(/<h([1-6])[\s>]/g)].map((match) => Number(match[1]));
    assert.equal(levels.filter((level) => level === 1).length, 1, `${page.file} h1s`);
    levels.forEach((level, i) =>
      assert.ok(level <= (levels[i - 1] ?? 0) + 1, `${page.file}: h${level} follows h${levels[i - 1]}`),
    );
  }
});

test('every picture has an alt, and a headshot beside its name says nothing twice', () => {
  for (const page of pages) {
    for (const [tag] of html(page.file).matchAll(/<img\b[^>]*>/g))
      assert.match(tag, /\salt="/, `${page.file}: ${tag.slice(0, 80)}`);
  }
  const headshots = [...html('people/index.html').matchAll(/<article class="person"[^>]*><img\b[^>]*>/g)];
  assert.ok(headshots.length > 0);
  for (const [tag] of headshots) assert.match(tag, /\salt=""/, tag.slice(0, 120));
});

test('a theme on the home page is one link named for the theme, not for everything in its card', () => {
  const names = [...html('research/index.html').matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map((match) => match[1].trim());
  const links = [...html('index.html').matchAll(/<a\b[^>]*href="\/research\/#[^"]*"[^>]*>(.*?)<\/a>/gs)].map((match) =>
    textOf(match[1]),
  );
  assert.ok(links.length > 0);
  for (const link of links) assert.ok(names.includes(link), `link text is "${link.slice(0, 60)}…"`);
});

test('no link holds another link', () => {
  for (const page of pages) assert.doesNotMatch(html(page.file), /<a\b(?:(?!<\/a>).)*<a\b/s, page.file);
});

test('the site shows where the keyboard is, on the black header as on the page', () => {
  const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8');
  assert.match(css, /:focus-visible\s*{[^}]*outline:\s*2px solid var\(--link\)/);
});
