import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ContentError, readContent } from './content.js';

const PUBLICATION = {
  id: '111',
  title: 'A title.',
  authors: ['Chazin WJ'],
  journal: 'J Biol Chem',
  date: '2024-03-15',
  volume: '1',
  issue: '',
  pages: '',
  doi: null,
  pmcid: null,
};

/** The smallest site that passes every rule; `changes` replaces or (with undefined) removes files. */
function site(changes = {}) {
  const files = new Map(
    Object.entries({
      'content/site.yaml': 'name: Chazin Lab\naffiliation: Vanderbilt\npiPubmedName: Chazin WJ\n',
      'content/people/roles.yaml': '# The order of roles\n- Principal Investigator\n- Graduate Student\n',
      'content/people/alumni.yaml': '- name: Ann Old\n  now: Professor\n- name: Bo Gone\n  inMemoriam: true\n',
      'content/people/current/walter-chazin.md':
        '---\nname: Walter Chazin\nrole: Principal Investigator\nphoto: ./photos/walter.jpg\nemail: w@example.edu\n---\n\nBio.\n',
      'content/themes/genome.md': '---\nname: Genome Maintenance\norder: 1\n---\n\nSummary.\n',
      'content/research/ner.md':
        "---\ntitle: NER\ntheme: genome\norder: 1\nfigure: ./figures/ner.jpg\ncaption: 'A figure.'\nkeyPapers: [111]\n---\n\nAbout.\n",
      'content/pages/home.md':
        "---\ngallery:\n  - image: ./radx.jpg\n    caption: 'RADX.'\nfeaturedPapers: []\n---\n\nMission.\n",
      'content/pages/contact.md': '---\nemail: w@example.edu\naddress:\n  - Vanderbilt\n---\n\nJoin us.\n',
      'data/publications.json': JSON.stringify([PUBLICATION]),
      ...changes,
    }).filter(([, text]) => text !== undefined),
  );
  const pictures = new Set([
    'content/people/current/photos/walter.jpg',
    'content/research/figures/ner.jpg',
    'content/pages/radx.jpg',
    'content/pages/xpa.png',
  ]);
  return () => readContent(files, { hasFile: (path) => pictures.has(path) });
}

/** The problems readContent() reports for a site with `changes`, as "file: setting message" lines. */
function problems(changes) {
  try {
    site(changes)();
  } catch (error) {
    assert.ok(error instanceof ContentError, error);
    return error.problems.map(({ file, field, message }) => `${file}: ${field ? `${field} ` : ''}${message}`);
  }
  assert.fail('expected problems, found none');
}

test('reads every kind of content, with ids from file names and pictures as paths under the site', () => {
  const content = site()();

  assert.deepEqual(content.site, { name: 'Chazin Lab', affiliation: 'Vanderbilt', piPubmedName: 'Chazin WJ' });
  assert.deepEqual(content.roles, ['Principal Investigator', 'Graduate Student']);
  assert.deepEqual(content.members, [
    {
      id: 'walter-chazin',
      name: 'Walter Chazin',
      role: 'Principal Investigator',
      photo: 'content/people/current/photos/walter.jpg',
      email: 'w@example.edu',
      body: '\nBio.\n',
    },
  ]);
  assert.deepEqual(content.alumni, [
    { name: 'Ann Old', now: 'Professor', inMemoriam: undefined },
    { name: 'Bo Gone', now: undefined, inMemoriam: true },
  ]);
  assert.equal(content.projects[0].figure, 'content/research/figures/ner.jpg');
  assert.deepEqual(content.projects[0].keyPapers, ['111']);
  assert.deepEqual(content.home.gallery, [{ image: 'content/pages/radx.jpg', caption: 'RADX.' }]);
  assert.deepEqual(content.contact.address, ['Vanderbilt']);
});

test("a member's role must be one of the roles, written exactly", () => {
  assert.deepEqual(problems({ 'content/people/current/walter-chazin.md': '---\nname: Walter\nrole: PI\n---\n' }), [
    'content/people/current/walter-chazin.md: role must be one of the roles in content/people/roles.yaml (it is "PI")',
  ]);
});

test('a misspelt setting is named, instead of being quietly left out', () => {
  assert.deepEqual(
    problems({
      'content/people/current/walter-chazin.md': '---\nname: Walter\nrole: Graduate Student\nemial: w@x.edu\n---\n',
    }),
    ['content/people/current/walter-chazin.md: emial is not a setting this file has (check the spelling)'],
  );
});

test('a picture must exist next to the file that names it', () => {
  assert.deepEqual(
    problems({
      'content/research/ner.md': "---\ntitle: NER\ntheme: genome\norder: 1\nfigure: ./missing.jpg\ncaption: 'x'\n---\n",
    }),
    ['content/research/ner.md: figure points to ./missing.jpg, but there is no such file next to it'],
  );
});

test("the home page's gallery is its slides in order, each a picture and its caption; none is an empty gallery", () => {
  const home = (yaml) => site({ 'content/pages/home.md': `---\n${yaml}---\n\nMission.\n` })().home.gallery;
  assert.deepEqual(home("gallery:\n  - image: ./xpa.png\n    caption: 'XPA.'\n  - image: ./radx.jpg\n    caption: 7\n"), [
    { image: 'content/pages/xpa.png', caption: 'XPA.' },
    { image: 'content/pages/radx.jpg', caption: '7' },
  ]);
  assert.deepEqual(home('gallery: []\n'), []);
  assert.deepEqual(home(''), []);
});

test('each slide of the gallery is named in its problems: a missing or wrong picture, a missing caption', () => {
  const gallery = (slides) => problems({ 'content/pages/home.md': `---\ngallery:\n${slides}---\n` });
  assert.deepEqual(gallery("  - image: ./radx.jpg\n    caption: 'RADX.'\n  - caption: 'Nothing.'\n"), [
    'content/pages/home.md: gallery, slide 2: image is missing',
  ]);
  assert.deepEqual(gallery('  - image: ./missing.jpg\n  - image: ./notes.txt\n    caption: x\n    alt: y\n'), [
    'content/pages/home.md: gallery, slide 1: image points to ./missing.jpg, but there is no such file next to it',
    'content/pages/home.md: gallery, slide 1: caption is missing',
    'content/pages/home.md: gallery, slide 2: image must be a picture (.jpg, .jpeg, .png, .webp, .avif, .gif): ./notes.txt',
    'content/pages/home.md: gallery, slide 2: alt is not a setting this file has (check the spelling)',
  ]);
  assert.deepEqual(gallery('  - ./radx.jpg\n'), ['content/pages/home.md: gallery, slide 1: must be an image and a caption']);
  assert.deepEqual(problems({ 'content/pages/home.md': '---\ngallery: ./radx.jpg\n---\n' }), [
    'content/pages/home.md: gallery must be a list of slides, each starting with "- image:"',
  ]);
});

test("the home page's single figure of before the gallery is named, so it is not quietly dropped", () => {
  assert.deepEqual(problems({ 'content/pages/home.md': "---\nfigure: ./radx.jpg\ncaption: 'x'\n---\n" }), [
    'content/pages/home.md: figure is not a setting this file has (check the spelling)',
    'content/pages/home.md: caption is not a setting this file has (check the spelling)',
  ]);
});

test("a project's theme must be a theme's file name", () => {
  assert.deepEqual(
    problems({ 'content/research/ner.md': "---\ntitle: NER\ntheme: Genome\norder: 1\ncaption: 'x'\n---\n" }),
    ['content/research/ner.md: theme must be one of the theme file names in content/themes/ (it is "Genome")'],
  );
});

test('a key or featured paper must be in the publication list', () => {
  assert.deepEqual(
    problems({
      'content/pages/home.md': '---\nfeaturedPapers: [111, 999]\n---\n',
      'content/research/ner.md': "---\ntitle: NER\ntheme: genome\norder: 1\ncaption: 'x'\nkeyPapers: [998]\n---\n",
    }),
    [
      'content/research/ner.md: keyPapers lists PMID 998, which is not in the publication list (check for a typo, or run `npm run publications`)',
      'content/pages/home.md: featuredPapers lists PMID 999, which is not in the publication list (check for a typo, or run `npm run publications`)',
    ],
  );
});

test('every problem is reported at once, each with its file', () => {
  assert.deepEqual(
    problems({
      'content/pages/contact.md': '---\nemail: not-an-email\naddress: []\ndirectionsUrl: maps\n---\n',
      'content/themes/genome.md': '---\nname: Genome\norder: first\n---\n',
    }),
    [
      'content/themes/genome.md: order must be a number',
      'content/pages/contact.md: email is not an email address: not-an-email',
      'content/pages/contact.md: address must have at least 1 line',
      'content/pages/contact.md: directionsUrl is not a web address: maps',
    ],
  );
});

test('an alumnus is named by position and name, so a problem can be found in the long list', () => {
  assert.deepEqual(problems({ 'content/people/alumni.yaml': '- name: Ann Old\n  inMemoriam: yes please\n' }), [
    'content/people/alumni.yaml (person 1, Ann Old): inMemoriam must be true, or left out',
  ]);
});

test('settings that are not valid YAML are reported, not thrown as a parser error', () => {
  const [problem] = problems({ 'content/people/alumni.yaml': '- name: Ann\n  now: Scientist: Genentech\n' });
  assert.match(problem, /^content\/people\/alumni\.yaml: can't be read: /);
});

test('a Markdown file whose settings have no closing --- line is reported', () => {
  assert.deepEqual(problems({ 'content/themes/genome.md': '---\nname: Genome\norder: 1\n\nSummary.\n' }), [
    "content/themes/genome.md: has settings that can't be read: the settings at the top have no closing --- line",
  ]);
});

test('a missing single-file page is reported', () => {
  assert.deepEqual(problems({ 'content/pages/contact.md': undefined }), ['content/pages/contact.md: is missing']);
});

test('the roles must be a list, each role once', () => {
  assert.deepEqual(
    problems({ 'content/people/roles.yaml': '- Principal Investigator\n- Graduate Student\n- Graduate Student\n' }),
    ['content/people/roles.yaml: lists "Graduate Student" more than once'],
  );
});

test('each alumnus is listed once, as the Editor tells them apart by name', () => {
  assert.deepEqual(problems({ 'content/people/alumni.yaml': '- name: Jane Doe\n- name: Jane Doe\n  now: Elsewhere\n' }), [
    'content/people/alumni.yaml: lists "Jane Doe" more than once',
  ]);
});

test('the Editor may write the content files and pictures in their folders, and nothing else', async () => {
  const { isEditableText, isPictureFile, isPicturePath } = await import('./content.js');
  for (const path of [
    'content/site.yaml',
    'content/people/alumni.yaml',
    'content/people/current/jane-doe.md',
    'content/research/rpa-2.md',
    'content/pages/home.md',
  ]) {
    assert.ok(isEditableText(path), path);
  }
  for (const path of [
    'data/publications.json',
    'content/people/current/../../../.github/x.md',
    'content/people/current/photos/a.md',
    'lib/content.js',
    'content/pages/other.md',
    'content/research/Jane.md',
  ]) {
    assert.ok(!isEditableText(path), path);
  }
  assert.ok(isPicturePath('content/people/current/photos/jane-doe.jpg'));
  assert.ok(isPicturePath('content/research/figures/rpa-figure.png'));
  assert.ok(!isPicturePath('content/people/current/photos/jane.heic'));
  assert.ok(!isPicturePath('content/people/current/jane.jpg'));
  assert.ok(!isPicturePath('content/pages/../../public/favicon.png'));
  assert.ok(!isPicturePath('content/research/figures/NER-figure.jpg'));
  // what the Editor may remove: any picture the content can show, however it was named by hand
  assert.ok(isPictureFile('content/research/figures/NER-figure.jpg'));
  assert.ok(isPictureFile('content/people/current/Jane.JPG'));
  assert.ok(!isPictureFile('content/pages/../../public/favicon.png'));
  assert.ok(!isPictureFile('public/favicon.png'));
  assert.ok(!isPictureFile('content/pages/home.md'));
});

test('a web address must be http or https: a javascript: link would run on the page', () => {
  for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'ftp://a.edu'])
    assert.deepEqual(
      problems({ 'content/pages/contact.md': `---\ndirectionsUrl: '${bad}'\n---\n` }).filter((p) => /directionsUrl/.test(p)),
      [`content/pages/contact.md: directionsUrl is not a web address: ${bad}`],
      bad,
    );
});

test('an unknown PMID is found even when the publication list is empty', () => {
  const found = problems({ 'data/publications.json': '[]' });
  assert.deepEqual(found, [
    'content/research/ner.md: keyPapers lists PMID 111, which is not in the publication list (check for a typo, or run `npm run publications`)',
  ]);
});

test('a picture must be inside the content folder, not reached by climbing out of it', () => {
  const found = problems({
    'content/people/current/walter-chazin.md':
      '---\nname: Walter Chazin\nrole: Principal Investigator\nphoto: ../../../public/favicon.png\nemail: w@example.edu\n---\n\nBio.\n',
  });
  assert.deepEqual(found, [
    'content/people/current/walter-chazin.md: photo must stay inside the content folder: ../../../public/favicon.png',
  ]);
});
