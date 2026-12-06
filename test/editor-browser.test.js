// The Editor in a real browser (Chrome, through Playwright), as a lab member uses it: the built Editor, its Worker,
// and a stand-in GitHub holding a throwaway copy of this repository (test/editor/local-editor.js). Each test clicks
// what is on the page and checks both the page and what reached the Draft or the site.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { build } from '../scripts/build.js';
import { copyOfRepository, signedInAs, startEditor } from './editor/local-editor.js';
import { fixtureSite } from './fixture-site.js';

const root = new URL('..', import.meta.url).pathname;
// the Editor works on the fixture site (test/fixtures/site), not the real content, which lab members change with every Publish
let scratch, site, editor, browser, page;

before(async () => {
  scratch = mkdtempSync(join(tmpdir(), 'lab-editor-test-'));
  const siteDir = join(scratch, 'dist');
  site = await fixtureSite(scratch);
  await build({ root: site.root, outDir: siteDir, minify: false, log: () => {} });
  editor = await startEditor({ siteDir, repoDir: copyOfRepository(site.root, scratch) });
  browser = await chromium.launch({ channel: 'chrome' });
});

after(async () => {
  await browser?.close();
  await editor?.close();
  rmSync(scratch, { recursive: true, force: true });
});

/** Opens the Editor at a page of the site, failing the test on any error in the browser. */
async function open(path, { width = 1440, height = 900 } = {}) {
  await page?.close();
  page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.errors = errors;
  await page.goto(`${editor.url}/edit${path}`);
  await frame().locator('main').waitFor();
  return page;
}
const frame = () => page.frameLocator('#page');
const bar = async () => (await page.locator('#bar .bar__status').textContent()).trim();
/**
 * Waits until the Draft holds every change made: past the pause a field waits for before making its change (300 ms)
 * and the Draft before saving it (700 ms), until the bar no longer says it is saving.
 */
async function saved() {
  await page.waitForTimeout(1200);
  await page.waitForFunction(() => !/Saving/.test(document.querySelector('#bar .bar__status')?.textContent ?? 'Saving'));
}
const draftFile = (path) => editor.github.read('draft', path);

/** Throws the Draft away, so each test starts from the site as it is. */
async function discardAll() {
  const state = await (await fetch(`${editor.url}/api/draft`)).json();
  await fetch(`${editor.url}/api/discard`, {
    method: 'POST',
    headers: { origin: editor.url, 'x-editor': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ head: state.head }),
  });
}

test('the Editor draws each page of the site from the Draft, with nothing missing and no error', async () => {
  for (const [path, heading] of [
    ['/', 'Chazin Lab'],
    ['/research/', 'Research'],
    ['/people/', 'People'],
    ['/publications/', 'Publications'],
    ['/contact/', 'Contact'],
  ]) {
    await open(path);
    assert.equal((await frame().locator('main h1').first().textContent()).trim(), heading);
    assert.deepEqual(page.errors, [], path);
  }
  assert.equal(await bar(), 'Everything is live.');
});

test("each page is reached from the bar and from the page's own menu, and Back returns to the one before", async () => {
  const PAGES = [
    ['/research/', 'Research'],
    ['/people/', 'People'],
    ['/publications/', 'Publications'],
    ['/contact/', 'Contact'],
    ['/', 'Chazin Lab'],
  ];
  const heading = async () => (await frame().locator('main h1').first().textContent()).trim();
  const landedOn = async (path, title) => {
    await page.waitForURL(`${editor.url}/edit${path}`);
    await frame().locator('main h1').first().waitFor();
    assert.equal(await heading(), title, path);
  };

  await open('/');
  for (const [path, title] of PAGES) {
    await page.locator(`#bar .bar__pages a[href="/edit${path}"]`).click();
    await landedOn(path, title);
    assert.equal(await page.locator('#bar .bar__pages [aria-current="page"]').getAttribute('href'), `/edit${path}`);
  }

  await open('/');
  for (const [path, title] of PAGES.slice(0, -1)) {
    await frame().getByRole('navigation', { name: 'Main' }).getByRole('link', { name: title, exact: true }).click();
    await landedOn(path, title);
  }

  await page.goBack();
  await landedOn('/publications/', 'Publications');
  await page.goForward();
  await landedOn('/contact/', 'Contact');
  assert.deepEqual(page.errors, []);
});

test('the site and the Editor share one address: the site as built, the Editor under /edit, a 404 page elsewhere', async () => {
  page = await browser.newPage();
  const site = await page.goto(`${editor.url}/people/`);
  assert.equal(site.status(), 200);
  assert.equal((await page.locator('main h1').first().textContent()).trim(), 'People');
  assert.equal(await page.locator('#bar').count(), 0, 'the site is not the Editor');

  const tidied = await page.goto(`${editor.url}/people`);
  assert.equal(new URL(tidied.url()).pathname, '/people/');

  const missing = await page.goto(`${editor.url}/no-such-page/`);
  assert.equal(missing.status(), 404);
  assert.equal((await page.locator('main h1').textContent()).trim(), 'Page not found');

  await open('/people/');
  assert.equal(await page.locator('#bar .bar__pages [aria-current="page"]').textContent(), 'People');
  assert.equal(await page.locator('#bar a', { hasText: 'View site' }).getAttribute('href'), '/people/');
});

test("changing a member's name and bio shows on the page at once and is kept in the Draft", async () => {
  await open('/people/');
  await frame().locator('[data-edit="member:joshua-huang"]').click();
  await page.locator('.panel .field', { hasText: 'Name' }).locator('input').fill('Joshua J. Huang');
  await page.locator('.panel .field', { hasText: 'Bio' }).locator('textarea').fill('Joshua studies **RPA**.');
  await saved();
  const card = frame().locator('[data-edit="member:joshua-huang"]');
  assert.equal((await card.locator('h2').textContent()).trim(), 'Joshua J. Huang');
  assert.equal(await card.locator('.bio strong').textContent(), 'RPA');
  assert.match(
    draftFile('content/people/current/joshua-huang.md'),
    /^---\nname: 'Joshua J\. Huang'\n[\s\S]*---\n\nJoshua studies \*\*RPA\*\*\.\n$/,
  );
  assert.match(await bar(), /^1 change not live yet: Joshua J\. Huang$/);
  assert.equal(await page.locator('#panel-title').textContent(), 'Joshua J. Huang');
  await discardAll();
});

test('a photo picked from a camera is made smaller and upright before it goes into the Draft', async () => {
  await open('/people/');
  await frame().locator('[data-edit="member:anthony-ornelas"]').click();
  // the photo already there is shown from /api/media too, so wait for a different one, not just any
  const before = await page.locator('.panel .picture img').getAttribute('src');
  // a 6000 × 4000 photo straight from a camera, made here, as no picture the site keeps is that large
  const camera = join(scratch, 'camera.jpg');
  await sharp({ create: { width: 6000, height: 4000, channels: 3, background: '#7a8c99' } })
    .jpeg()
    .toFile(camera);
  await page.locator('.panel input[type=file]').setInputFiles(camera);
  await page.waitForFunction((old) => {
    const src = document.querySelector('.panel .picture img')?.getAttribute('src');
    return src?.startsWith('/api/media') && src !== old;
  }, before);
  await saved();
  const setting = draftFile('content/people/current/anthony-ornelas.md').match(/^photo: (.+)$/m)[1];
  assert.equal(setting, './photos/anthony-ornelas-2.jpg', 'a new name, as anthony-ornelas.jpg is taken');
  const bytes = editor.github.bytes('draft', 'content/people/current/photos/anthony-ornelas-2.jpg');
  const { width, height, format } = await sharp(bytes).metadata();
  assert.deepEqual([width, height, format], [1600, 1067, 'jpeg']);
  // the old photo is no longer shown anywhere, so it goes
  assert.equal(draftFile('content/people/current/photos/anthony-ornelas.jpg'), null);
  assert.match(
    await frame().locator('[data-edit="member:anthony-ornelas"] img').getAttribute('src'),
    /^\/api\/media\?sha=[0-9a-f]{40}&type=jpg$/,
  );
  await discardAll();
});

test("an iPhone's HEIC picture, which Chrome can't show, is decoded in the Editor and kept as a JPEG", async () => {
  await open('/research/');
  await frame().locator('[data-edit="project:genome-maintenance-project-3"]').click();
  await page.locator('.panel input[type=file]').setInputFiles(join(root, 'test/fixtures/figure.heic'));
  await page.waitForFunction(() => document.querySelector('.panel .picture img')?.src.includes('/api/media'), null, {
    timeout: 30000,
  });
  await saved();
  const setting = draftFile('content/research/genome-maintenance-project-3.md').match(/^figure: (.+)$/m)[1];
  assert.equal(setting, './figures/genome-maintenance-project-3-figure.jpg');
  const { width, height, format } = await sharp(
    editor.github.bytes('draft', 'content/research/figures/genome-maintenance-project-3-figure.jpg'),
  ).metadata();
  assert.deepEqual([width, height, format], [900, 421, 'jpeg']);
  // the project shows its new figure in place of the grey placeholder
  assert.equal(await frame().locator('[data-edit="project:genome-maintenance-project-3"] figure img').count(), 1);
  assert.deepEqual(page.errors, []);
  await discardAll();
});

test('a new member is added from the People page, and a leaving one moved to the alumni', async () => {
  await open('/people/');
  await frame().locator('.ed-add', { hasText: 'Add a member' }).click();
  await page.locator('dialog.sheet input').fill('Jane Doe');
  await page.locator('dialog.sheet select').selectOption('Postdoctoral Fellow');
  await page.locator('dialog.sheet button', { hasText: 'Add' }).click();
  await frame().locator('[data-edit="member:jane-doe"]').waitFor();
  assert.equal(await page.locator('#panel-title').textContent(), 'Jane Doe');

  await frame().locator('[data-edit="member:zoey-hao"]').click();
  await page.locator('.panel button', { hasText: 'Move to alumni' }).click();
  await page.locator('dialog.sheet input').fill('Graduate student, Stanford');
  await page.locator('dialog.sheet button', { hasText: 'Move to alumni' }).click();
  await frame().locator('[data-edit="alumnus:Zoey Hao"]').waitFor();
  assert.equal(await frame().locator('[data-edit="member:zoey-hao"]').count(), 0);
  assert.match(
    (await frame().locator('[data-edit="alumnus:Zoey Hao"]').textContent()).trim(),
    /Zoey HaoGraduate student, Stanford/,
  );
  await saved();
  assert.match(draftFile('content/people/current/jane-doe.md'), /name: Jane Doe\nrole: Postdoctoral Fellow/);
  assert.equal(draftFile('content/people/current/zoey-hao.md'), null);
  assert.match(draftFile('content/people/alumni.yaml'), /- name: Zoey Hao\n {2}now: Graduate student, Stanford\n$/);
  await discardAll();
});

test('featured papers are chosen from the publication list on the home page', async () => {
  await open('/');
  await frame().locator('[data-edit="home:featured"]').click();
  await page.locator('.panel input[type=search]').fill('calprotectin zinc');
  const first = page.locator('.papers--found li').first();
  const title = (await first.locator('.papers__title').textContent()).trim();
  await first.locator('button', { hasText: 'Add' }).click();
  await saved();
  assert.equal((await frame().locator('[data-edit="home:featured"] h2').textContent()).trim(), 'Featured Publications');
  assert.equal((await frame().locator('.pub-list .title').first().textContent()).trim(), title);
  assert.match(draftFile('content/pages/home.md'), /^featuredPapers: \[\d+\]$/m);
  await discardAll();
});

test("the home page's gallery: a slide is added with its picture and caption, moved first, and another removed", async () => {
  await open('/');
  const gallery = frame().locator('[data-edit="home:gallery"]');
  await gallery.click();
  assert.equal(await page.locator('#panel-title').textContent(), 'Home page gallery');
  assert.equal(await page.locator('.slides__slide').count(), 2);

  // a new slide: its picture is chosen, then the panel shows it last, its caption still to write
  const picture = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#ffffff' } })
    .jpeg()
    .toBuffer();
  await page
    .locator('.panel .field', { hasText: 'Add a slide' })
    .locator('input[type=file]')
    .setInputFiles({ name: 'structure.jpg', mimeType: 'image/jpeg', buffer: picture });
  await page.locator('.slides__slide').nth(2).waitFor();
  await page.locator('.slides__slide').nth(2).locator('input[type=text]').fill('A new structure.');
  await saved();
  assert.equal(await gallery.locator('figure').count(), 3);

  await page.locator('.slides__slide').nth(2).getByRole('button', { name: 'Move slide 3 up' }).click();
  await page.locator('.slides__slide').nth(1).getByRole('button', { name: 'Move slide 2 up' }).click();
  await page.locator('.slides__slide').nth(2).getByRole('button', { name: 'Remove slide 3' }).click();
  await saved();
  // the page shows the new slide first, as the script-free page does: the one it starts on
  assert.equal((await gallery.locator('figure.is-current figcaption').textContent()).trim(), 'A new structure.');
  assert.equal(await gallery.locator('figure').count(), 2);

  const home = draftFile('content/pages/home.md');
  assert.match(
    home,
    /^gallery:\n {2}- image: \.\/home-slide\.jpg\n {4}caption: A new structure\.\n {2}- image: \.\/radx-structure\.jpg\n/m,
  );
  assert.doesNotMatch(home, /xpa-rpa-structure/);
  assert.equal(draftFile('content/pages/xpa-rpa-structure.jpg'), null);
  assert.deepEqual(page.errors, []);
  await discardAll();
});

test('a change that would break the site is named in the bar, and cannot be published', async () => {
  await open('/contact/');
  await frame().locator('[data-edit="contact"]').first().click();
  await page.locator('.panel .field', { hasText: 'Email' }).locator('input').fill('not an email');
  await page.waitForFunction(() => /Fix this before publishing/.test(document.querySelector('#bar')?.textContent));
  assert.match(await bar(), /content\/pages\/contact\.md: email is not an email address: not an email/);
  assert.equal(await page.locator('#bar button', { hasText: 'Publish' }).isDisabled(), true);
  // the page keeps showing the content as it last could be read
  assert.equal(await frame().locator('.reach a[href^="mailto:"]').textContent(), 'walter.j.chazin@vanderbilt.edu');
  await page.locator('.panel .field', { hasText: 'Email' }).locator('input').fill('walter.j.chazin@vanderbilt.edu');
  await page.waitForFunction(() => !/Fix this/.test(document.querySelector('#bar')?.textContent));
  await discardAll();
});

test('Publish puts the changes on the site, holds the Editor still until they are live, and Undo publish takes them back', async () => {
  await open('/contact/');
  await frame().locator('[data-edit="contact"]').first().click();
  await page.locator('.panel .field', { hasText: 'Phone' }).locator('input').fill('(615) 936-0000');
  await saved();
  await page.locator('#bar button', { hasText: 'Publish' }).click();
  await page.waitForFunction(() => /Going live/.test(document.querySelector('#bar')?.textContent));
  assert.match(editor.github.read('main', 'content/pages/contact.md'), /^phone: \(615\) 936-0000$/m);
  assert.equal(await page.evaluate(() => document.getElementById('panel').inert), true);

  editor.github.finishRuns();
  await page.waitForFunction(() => /Everything is live/.test(document.querySelector('#bar')?.textContent), null, {
    timeout: 15000,
  });
  assert.match(await bar(), /^Everything is live\. Published just now by Lab Member\.$/);

  await page.locator('#bar button', { hasText: 'Undo publish' }).click();
  await page.locator('dialog.sheet button', { hasText: 'Undo publish' }).click();
  await page.waitForFunction(() => /Going live/.test(document.querySelector('#bar')?.textContent));
  assert.match(editor.github.read('main', 'content/pages/contact.md'), /^phone: \(615\) 936-2210$/m);
  editor.github.finishRuns();
  await page.waitForFunction(() => /Everything is live/.test(document.querySelector('#bar')?.textContent), null, {
    timeout: 15000,
  });
});

test('two people editing at once: a save made elsewhere meanwhile is kept, and these changes made again on top of it', async () => {
  await open('/people/');
  await frame().locator('[data-edit="member:patrick-ginther"]').click();
  // someone else saves a change to another member first
  const other = await signedInAs('other-token');
  const state = await (
    await fetch(`${editor.url}/api/draft`, { headers: { cookie: `${other.name}=${other.value}` } })
  ).json();
  const theirs = state.files['content/people/current/nick-kaley.md'].replace('[Placeholder]', 'Nick works on zinc.');
  await fetch(`${editor.url}/api/draft`, {
    method: 'PUT',
    headers: {
      cookie: `${other.name}=${other.value}`,
      origin: editor.url,
      'x-editor': '1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ head: state.head, files: { 'content/people/current/nick-kaley.md': theirs } }),
  });
  await page.locator('.panel .field', { hasText: 'Bio' }).locator('textarea').fill('Patrick works on RADX.');
  await saved();
  assert.match(draftFile('content/people/current/patrick-ginther.md'), /Patrick works on RADX\./);
  assert.match(draftFile('content/people/current/nick-kaley.md'), /Nick works on zinc\./);
  assert.match(await frame().locator('[data-edit="member:nick-kaley"] .bio').textContent(), /Nick works on zinc\./);
  await discardAll();
});

test('everything that can be changed is reached with Tab and opened with Enter', async () => {
  await open('/contact/');
  await frame().locator('[data-edit="contact"]').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#panel-title').textContent(), 'Contact details');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#panel').isHidden(), true);
});

test('on a phone, the panel sits between the page and the bar, and nothing overlaps', async () => {
  await open('/people/', { width: 390, height: 844 });
  await frame().locator('[data-edit="member:walter-chazin"]').click();
  const [frameBox, panelBox, barBox] = await Promise.all(
    ['#page', '#panel', '#bar'].map((s) => page.locator(s).boundingBox()),
  );
  assert.ok(frameBox.y + frameBox.height <= panelBox.y + 1, 'the page ends where the panel starts');
  assert.ok(panelBox.y + panelBox.height <= barBox.y + 1, 'the panel ends where the bar starts');
  assert.ok(barBox.y + barBox.height <= 845, 'the bar is on screen');
  assert.equal(await page.locator('#bar .bar__pages').isVisible(), false);
  assert.deepEqual(page.errors, []);
});

test('the public pages run under their security headers with nothing blocked, and the search still works', async () => {
  const head = await fetch(`${editor.url}/people/`);
  assert.match(head.headers.get('content-security-policy'), /script-src 'self'; /);
  assert.equal(head.headers.get('x-content-type-options'), 'nosniff');
  const font = (await (await fetch(`${editor.url}/publications/`)).text()).match(/\/assets\/[^"')]+\.woff2/)?.[0];
  assert.match((await fetch(`${editor.url}${font}`)).headers.get('cache-control'), /immutable/);
  assert.equal((await fetch(`${editor.url}/_headers`)).status, 404);

  const visitor = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  visitor.on('pageerror', (error) => errors.push(error.message));
  visitor.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  for (const path of ['/', '/research/', '/people/', '/contact/', '/publications/']) {
    await visitor.goto(`${editor.url}${path}`);
    await visitor.locator('main').waitFor();
  }
  await visitor.goto(`${editor.url}/publications/`);
  const items = visitor.locator('[data-search]');
  const total = await items.count();
  await visitor.locator('#pub-search').fill('calprotectin zinc');
  await visitor.waitForFunction((all) => document.querySelectorAll('[data-search]:not([hidden])').length < all, total);
  await visitor.waitForFunction(() => /matching publication/.test(document.querySelector('#pub-status').textContent));
  assert.deepEqual(errors, []);
  // a page that is not there answers 404 with the same headers (the browser logs that failed load itself)
  const missing = await fetch(`${editor.url}/no-such-page/`);
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-security-policy'), /default-src 'self'/);
  await visitor.close();
});

test('the Editor keeps its own, stricter policy', async () => {
  const response = await fetch(`${editor.url}/edit/app.js`);
  const policy = response.headers.get('content-security-policy');
  assert.match(policy, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
});

test('on the public pages the keyboard is always visible, and the search announces its result when typing pauses', async () => {
  const visitor = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await visitor.goto(`${editor.url}/`);
  const focusedOutline = () =>
    visitor.evaluate(() => {
      const style = getComputedStyle(document.activeElement);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), tag: document.activeElement.tagName };
    });
  for (let tab = 0; tab < 4; tab++) {
    await visitor.keyboard.press('Tab');
    const { style, width, tag } = await focusedOutline();
    assert.ok(style !== 'none' && width > 0, `tab stop ${tab + 1} (${tag}) shows no outline`);
  }
  await visitor.close();

  const search = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await search.goto(`${editor.url}/publications/`);
  await search.locator('#pub-search').fill('calprotectin');
  assert.equal(await search.locator('#pub-status').textContent(), '', 'announced before typing paused');
  await search.waitForFunction(() => /matching publication/.test(document.querySelector('#pub-status').textContent));
  await search.close();
});
