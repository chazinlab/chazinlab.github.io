// The Editor's changes (edit/changes.js), made on the site's real content files: each must leave a file valid for the
// build (lib/content.js), and change nothing in it but what was edited.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { contentFiles } from '../scripts/build.js';
import { readContent } from '../lib/content.js';
import * as change from '../edit/changes.js';
import { fixtureSite } from './fixture-site.js';

// the fixture site's content (test/fixtures/site), not the real one: lab members change that with every Publish
const fixture = await fixtureSite();
const root = fixture.root;
process.on('exit', fixture.remove);
/** The site's content as the Editor holds it: texts, and every picture as a blob. */
function site() {
  const files = Object.fromEntries(contentFiles(root));
  for (const entry of readdirSync(join(root, 'content'), { recursive: true })) {
    if (/\.(jpe?g|png|webp)$/i.test(entry)) files[`content/${entry}`] = { sha: `sha-of-${entry}` };
  }
  return files;
}
const read = (files) =>
  readContent(new Map(Object.entries(files).filter(([, v]) => typeof v === 'string')), {
    hasFile: (path) => change.isPicture(files[path]),
  });
const linesChanged = (before, after) => {
  const a = before.split('\n'),
    b = after.split('\n');
  return { removed: a.filter((line) => !b.includes(line)), added: b.filter((line) => !a.includes(line)) };
};

test('every change below leaves content the build accepts', () => {
  const files = [
    change.setSite('affiliation', 'Vanderbilt University'),
    change.addRole('Visiting Scholar'),
    change.addMember('jane-doe', { name: 'Jane Doe', role: 'Visiting Scholar' }),
    change.setMember('jane-doe', 'email', 'jane@vanderbilt.edu'),
    change.setBio('jane-doe', 'Jane studies *RPA*.'),
    change.addPicture('content/people/current/photos/jane-doe.jpg', 'abc'),
    change.setPhoto('jane-doe', 'content/people/current/photos/jane-doe.jpg'),
    change.moveToAlumni('zoey-hao', 'Graduate student, Stanford'),
    change.renameRole('Graduate Student', 'PhD Student'),
    change.moveRole('Lab Manager', -1),
    change.addTheme('metal-homeostasis', 'Metal Homeostasis'),
    change.addProject('zinc', { theme: 'metal-homeostasis', title: 'Zinc' }),
    change.setProject('zinc', 'caption', 'A figure: of zinc.'),
    change.setKeyPapers('zinc', ['42925915']),
    change.moveProject('genome-maintenance-project-2', -1),
    change.setFeatured(['42925915', '42274258']),
    change.setMission('We study **proteins**.'),
    change.addPicture('content/pages/home-slide.jpg', 'def'),
    change.addSlide('content/pages/home-slide.jpg'),
    change.setSlideCaption(2, 'A third structure.'),
    change.moveSlide(2, -1),
    change.setContact('phone', ''),
    change.setContact('address', ['Line one', ' ', 'Line two ']),
  ].reduce((next, make) => make(next), site());

  const content = read(files);
  assert.ok(content.roles.includes('Visiting Scholar') && content.roles.includes('PhD Student'));
  assert.ok(!content.roles.includes('Graduate Student'));
  assert.deepEqual(
    content.members.filter((m) => m.role === 'PhD Student').map((m) => m.id),
    ['joshua-huang', 'patrick-ginther'],
  );
  const jane = content.members.find((m) => m.id === 'jane-doe');
  assert.deepEqual(
    [jane.photo, jane.email, jane.body.trim()],
    ['content/people/current/photos/jane-doe.jpg', 'jane@vanderbilt.edu', 'Jane studies *RPA*.'],
  );
  assert.ok(!content.members.some((m) => m.id === 'zoey-hao'));
  assert.deepEqual(content.alumni.at(-1), { name: 'Zoey Hao', now: 'Graduate student, Stanford', inMemoriam: undefined });
  assert.equal(content.contact.phone, undefined);
  assert.deepEqual(content.contact.address, ['Line one', 'Line two']);
  assert.deepEqual(content.home.featuredPapers, ['42925915', '42274258']);
  assert.equal(content.projects.find((p) => p.id === 'zinc').caption, 'A figure: of zinc.');
  assert.deepEqual(
    content.projects
      .filter((p) => p.theme === 'genome-maintenance')
      .sort((a, b) => a.order - b.order)
      .map((p) => p.id),
    [
      'genome-maintenance-project-2',
      'genome-maintenance-project-1',
      'genome-maintenance-project-3',
      'genome-maintenance-project-4',
    ],
  );
});

test('a change touches only what was edited: comments, quotes and other settings stay as they were written', () => {
  const files = site();
  const after = change.setFeatured(['42925915'])(files);
  assert.deepEqual(linesChanged(files['content/pages/home.md'], after['content/pages/home.md']), {
    removed: ['featuredPapers: []'],
    added: ['featuredPapers: [42925915]'],
  });
  const renamed = change.setMember('joshua-huang', 'name', 'Josh Huang')(files);
  assert.deepEqual(
    linesChanged(files['content/people/current/joshua-huang.md'], renamed['content/people/current/joshua-huang.md']),
    {
      removed: ["name: 'Joshua Huang'"],
      added: ["name: 'Josh Huang'"],
    },
  );
});

test('moving a member to the alumni keeps the notes at the top of alumni.yaml and adds them at the end', () => {
  const files = change.moveToAlumni('zoey-hao', 'Postdoc: Stanford')(site());
  const text = files['content/people/alumni.yaml'];
  assert.ok(text.startsWith(readFileSync(join(root, 'content/people/alumni.yaml'), 'utf8').trimEnd()));
  assert.ok(text.endsWith("- name: Zoey Hao\n  now: 'Postdoc: Stanford'\n"));
  assert.equal(files['content/people/current/zoey-hao.md'], undefined);
  assert.equal(files['content/people/current/photos/zoey-hao.jpg'], undefined);
});

test('removing a member removes their photo; changing it removes the old one, unless something else shows it', () => {
  const files = site();
  assert.equal(change.removeMember('joshua-huang')(files)['content/people/current/photos/joshua-huang.jpg'], undefined);
  const swapped = change.setPhoto('joshua-huang', null)(files);
  assert.equal(swapped['content/people/current/photos/joshua-huang.jpg'], undefined);
  assert.doesNotMatch(swapped['content/people/current/joshua-huang.md'], /photo:/);
  const shared = change.setSlidePicture(0, 'content/people/current/photos/joshua-huang.jpg')(files);
  assert.ok(
    change.isPicture(change.setPhoto('joshua-huang', null)(shared)['content/people/current/photos/joshua-huang.jpg']),
  );
  assert.match(shared['content/pages/home.md'], /^ {2}- image: \.\.\/people\/current\/photos\/joshua-huang\.jpg$/m);
  assert.equal(read(shared).home.gallery[0].image, 'content/people/current/photos/joshua-huang.jpg');
});

test('a role in use is not removed; an unused one is', () => {
  const files = site();
  assert.equal(change.removeRole('Graduate Student')(files), files);
  assert.ok(
    !change
      .rolesOf(change.removeRole('Staff Scientist')(change.removeMember('suhas-kharat')(files)))
      .includes('Staff Scientist'),
  );
});

test('a theme with projects is not removed; removing a project changes only its own files', () => {
  const files = site();
  assert.equal(change.removeTheme('genome-maintenance')(files), files);
  const removed = change.removeProject('genome-maintenance-project-1')(files);
  const changed = Object.keys({ ...files, ...removed }).filter((path) => files[path] !== removed[path]);
  assert.deepEqual(changed.sort(), [
    'content/research/figures/NER-figure.jpg',
    'content/research/genome-maintenance-project-1.md',
  ]);
  // the numbers left with a gap still put the theme's projects in order, and one added goes after them all
  const added = change.addProject('genome-maintenance-new', { theme: 'genome-maintenance', title: 'New' })(removed);
  const order = (files) =>
    read(files)
      .projects.filter((p) => p.theme === 'genome-maintenance')
      .toSorted((a, b) => a.order - b.order)
      .map((p) => p.id);
  assert.deepEqual(order(added), [
    'genome-maintenance-project-2',
    'genome-maintenance-project-3',
    'genome-maintenance-project-4',
    'genome-maintenance-new',
  ]);
  // moving one trades places with its neighbour: two files change
  const moved = change.moveProject('genome-maintenance-new', -1)(added);
  assert.deepEqual(order(moved).slice(-2), ['genome-maintenance-new', 'genome-maintenance-project-4']);
  assert.equal(Object.keys(moved).filter((path) => moved[path] !== added[path]).length, 2);
});

test('a change to something no longer there changes nothing, so it can be made again on newer files', () => {
  const files = site();
  for (const make of [
    change.setMember('nobody', 'name', 'X'),
    change.setBio('nobody', 'x'),
    change.moveToAlumni('nobody', ''),
    change.setAlumnus('Nobody', { now: 'x' }),
    change.moveProject('nothing', 1),
  ]) {
    assert.deepEqual(make(files), files);
  }
});

test('a new item gets a file name from its name that is not taken', () => {
  const files = site();
  assert.equal(change.newId(files, 'content/people/current/', "Areetha D'Souza, Ph.D."), 'areetha-dsouza-phd');
  assert.equal(change.newId(files, 'content/people/current/', 'Zoey Hao'), 'zoey-hao-2');
  assert.equal(change.newId(files, 'content/people/current/', 'Lena Mäler'), 'lena-maler');
});

test('alumni can be renamed, given where they are now, or marked in memoriam', () => {
  let files = site();
  files = change.setAlumnus('Mikael Akke', { now: '' })(files);
  files = change.setAlumnus('Amit Aggarwal', { inMemoriam: true, now: '' })(files);
  files = change.setAlumnus('Ileana Alers', { name: 'Ileana M. Alers' })(files);
  const alumni = read(files).alumni;
  assert.deepEqual(
    alumni.find((a) => a.name === 'Mikael Akke'),
    { name: 'Mikael Akke', now: undefined, inMemoriam: undefined },
  );
  assert.equal(alumni.find((a) => a.name === 'Amit Aggarwal').inMemoriam, true);
  assert.ok(alumni.some((a) => a.name === 'Ileana M. Alers'));
  // a name already listed is never given to a second person, so each stays reachable by name
  const before = files['content/people/alumni.yaml'];
  files = change.addAlumnus({ name: 'Mikael Akke', now: 'Elsewhere' })(files);
  files = change.setAlumnus('Amit Aggarwal', { name: 'Mikael Akke' })(files);
  assert.equal(files['content/people/alumni.yaml'], before);
});

test('a picture setting points from the file that names it', () => {
  assert.equal(
    change.pictureSetting('content/people/current/a.md', 'content/people/current/photos/a.jpg'),
    './photos/a.jpg',
  );
  assert.equal(change.pictureSetting('content/pages/home.md', 'content/pages/lab.jpg'), './lab.jpg');
  assert.equal(
    change.pictureSetting('content/pages/home.md', 'content/research/figures/x.png'),
    '../research/figures/x.png',
  );
});

test('describes what changed in words', () => {
  const files = site();
  assert.deepEqual(
    change.describeChanges(
      [
        'content/people/current/joshua-huang.md',
        'content/people/current/photos/joshua-huang.jpg',
        'content/pages/home.md',
        'content/people/alumni.yaml',
      ],
      files,
    ),
    ['Joshua Huang', 'the home page', 'alumni'],
  );
  // something removed is named as the site has it
  const removed = change.removeProject('genome-maintenance-project-1')(files);
  assert.deepEqual(change.describeChanges(['content/research/genome-maintenance-project-1.md'], removed, files), [
    `${change.settingsOf(files, 'content/research/genome-maintenance-project-1.md').title} (removed)`,
  ]);
});

test('every picture the content shows is one the Editor counts as in use, so none is removed while shown', () => {
  const files = site();
  const content = read(files);
  const shown = [
    ...content.home.gallery.map((slide) => slide.image),
    ...content.projects.map((p) => p.figure),
    ...content.members.map((m) => m.photo),
  ];
  assert.deepEqual([...change.picturesInUse(files)].sort(), shown.filter(Boolean).sort());
});

test("the gallery's slides are added, captioned, moved and removed, and a picture no slide shows any more goes", () => {
  const radx = 'content/pages/radx-structure.jpg';
  const xpa = 'content/pages/xpa-rpa-structure.jpg';
  const added = 'content/pages/home-slide.jpg';
  const before = site();
  assert.deepEqual(
    read(before).home.gallery.map((slide) => slide.image),
    [radx, xpa],
  );

  let files = change.addSlide(added)(change.addPicture(added, 'abc')(before));
  files = change.setSlideCaption(2, 'Something: new.')(files);
  assert.deepEqual(read(files).home.gallery[2], { image: added, caption: 'Something: new.' });

  files = change.moveSlide(2, -2)(files);
  assert.deepEqual(
    read(files).home.gallery.map((slide) => slide.image),
    [added, radx, xpa],
  );
  // nothing past either end
  assert.deepEqual(change.slidesOf(change.moveSlide(0, -1)(files)), change.slidesOf(files));

  files = change.removeSlide(1)(files);
  assert.deepEqual(
    read(files).home.gallery.map((slide) => slide.image),
    [added, xpa],
  );
  assert.equal(files[radx], undefined);

  files = change.setSlidePicture(1, radx)(change.addPicture(radx, 'again')(files));
  assert.equal(files[xpa], undefined);
  assert.ok(change.isPicture(files[radx]));

  // the rest of the file, its notes included, stays as it was
  const { removed } = linesChanged(before['content/pages/home.md'], files['content/pages/home.md']);
  assert.ok(
    removed.every((line) => line.startsWith('  ')),
    removed.join('\n'),
  );
});
