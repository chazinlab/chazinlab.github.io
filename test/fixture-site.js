// A copy of the site for tests that need to know what is on it: the content in test/fixtures/site/, which only a change
// to the tests changes, with the real code (pages, styles, the Editor) around it. Tests never read the real content/:
// lab members change that with every Publish, and a test that expected it to stay as it was would stop their deploy.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const real = fileURLToPath(new URL('..', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/site/', import.meta.url));

/** What the build and the Editor read from the site's own folders: this code, as it is (and its dependencies, linked). */
const CODE = ['assets', 'browser', 'edit', 'lib', 'public', 'scripts', 'styles', 'worker'];
const CODE_FILES = ['package.json', 'wrangler.jsonc'];

/** The pictures the fixture's content shows, and the shape of each (the content is text: the pictures are made here). */
const PICTURES = {
  'content/pages/radx-structure.jpg': [1600, 1000],
  'content/pages/xpa-rpa-structure.jpg': [1600, 1000],
  'content/research/figures/NER-figure.jpg': [1600, 900],
  'content/research/figures/RADX-figure.jpg': [1600, 900],
  'content/research/figures/genome-maintenance-project-3-figure-2.jpg': [1600, 900],
  ...Object.fromEntries(
    [
      'anthony-ornelas',
      'areetha-dsouza',
      'elwood-mullins',
      'indu-bhatia',
      'joshua-huang',
      'nick-kaley',
      'patrick-ginther',
      'rachel-service',
      'suhas-kharat',
      'walter-chazin',
      'zoey-hao',
    ].map((id) => [`content/people/current/photos/${id}.jpg`, [600, 600]]),
  ),
};

/**
 * The fixture site as a folder of its own under `parent` (the build's and the Editor's root), and a git repository
 * holding its content (which is what copyOfRepository in ./editor/local-editor.js copies). Gone when `remove()` is called.
 * @param {string} [parent]
 */
export async function fixtureSite(parent = tmpdir()) {
  const root = mkdtempSync(join(parent, 'lab-fixture-site-'));
  for (const name of CODE) cpSync(join(real, name), join(root, name), { recursive: true });
  symlinkSync(join(real, 'node_modules'), join(root, 'node_modules'));
  for (const name of CODE_FILES) cpSync(join(real, name), join(root, name));
  cpSync(join(fixture, 'content'), join(root, 'content'), { recursive: true });
  cpSync(join(fixture, 'data'), join(root, 'data'), { recursive: true });
  let shade = 40;
  for (const [path, [width, height]] of Object.entries(PICTURES)) {
    shade = (shade + 37) % 220;
    const background = { r: shade + 20, g: 255 - shade, b: 120 };
    mkdirSync(dirname(join(root, path)), { recursive: true });
    await sharp({ create: { width, height, channels: 3, background } })
      .jpeg()
      .toFile(join(root, path));
  }
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Maintainer',
    GIT_AUTHOR_EMAIL: 'maintainer@example.edu',
    GIT_COMMITTER_NAME: 'Maintainer',
    GIT_COMMITTER_EMAIL: 'maintainer@example.edu',
  };
  const git = (...args) => execFileSync('git', args, { cwd: root, env, stdio: 'pipe' });
  git('init', '--quiet', '--initial-branch=main');
  git('add', 'content', 'data');
  git('commit', '--quiet', '-m', 'The fixture site');
  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}
