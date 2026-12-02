/**
 * Builds everything Cloudflare serves into dist/: the site (every page, the resized pictures, the fonts, the icons, the
 * sitemap and robots.txt) and its Editor, in dist/edit/. A content file that breaks a rule stops the build with a
 * message naming the file and the setting, so the live site keeps its last good version.
 *
 * The Editor is built from the same stylesheets and published files as the site, so it draws every page exactly as it
 * is built (docs/adr/0001) and asks for its fonts, logos and icons at the site's own addresses:
 *   edit/index.html, edit.css              the Editor's page and its own styles
 *   edit/app.js and its chunks             the Editor's script (edit/app.js), bundled with lib/ and with the site's
 *                                          stylesheets, its own marks on the site's pages (edit/inpage.css) and
 *                                          the site's file addresses (the module `editor:site`)
 *
 * Run with: npm run build
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { isPictureName, readContent } from '../lib/content.js';
import { LOGOS } from '../lib/render/layout.js';
import { SCRIPTS, STYLES, renderSite } from '../lib/render/site.js';
import { SITE_URL } from '../lib/site-url.js';
import { OUTPUT, createImages } from './build/images.js';

/** Every file under `dir` (a folder of the site), as paths under the site with / between folders. */
function filesUnder(root, dir) {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split('\\').join('/'));
}

/** The text of every content file, by its path under the site: what lib/content.js reads. */
export function contentFiles(root) {
  const files = new Map();
  for (const path of [...filesUnder(root, 'content'), 'data/publications.json']) {
    if (/\.(md|ya?ml|json)$/.test(path) && existsSync(join(root, path)))
      files.set(path, readFileSync(join(root, path), 'utf8'));
  }
  return files;
}

/**
 * A stylesheet, smaller: without comments and the spaces around its punctuation. Text inside quotes is kept as it is.
 * @param {string} css
 */
export function compactCss(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/('[^']*'|"[^"]*")/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/\s+/g, ' ')
            .replace(/\s*([{}:;,>~])\s*/g, '$1')
            .replace(/;}/g, '}'),
    )
    .join('')
    .trim();
}

/** A short fingerprint of a file's bytes, which changes whenever they do, so browsers fetch a new version. */
const fingerprint = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 10);

/**
 * `text` (a stylesheet in styles/ or a file of the Editor in edit/) with each address of a file in assets/ or
 * public/, written from its folder as ../assets/… or ../public/…, at the address that file is published at.
 */
const linkFiles = (text, { file, publicFile }) =>
  text.replace(/(['"(])\.\.\/(assets|public)\/([^'")]+)/g, (_, before, folder, path) =>
    folder === 'assets' ? `${before}${file(`assets/${path}`)}` : `${before}${publicFile(`/${path}`)}`,
  );

/**
 * Builds the site at `root` into `outDir`, and its Editor into `outDir`/edit/ (unless `editor` is false, as for
 * `npm run dev`). `minify` makes the Editor's script smaller, at the cost of readable errors.
 * @param {{ root?: string, outDir?: string, editor?: boolean, minify?: boolean, log?: (line: string) => void }} [options]
 */
export async function build({
  root = fileURLToPath(new URL('..', import.meta.url)),
  outDir,
  editor = true,
  minify = true,
  log = console.log,
} = {}) {
  outDir ??= join(root, 'dist');
  const started = performance.now();
  const content = readContent(contentFiles(root), { hasFile: (path) => existsSync(join(root, path)) });

  // Everything that can fail on what is in the content is found before dist/ is touched: the last build stays until
  // there is a new one.
  const images = createImages(root);
  await images.load([...filesUnder(root, 'content'), ...filesUnder(root, 'assets')].filter(isPictureName));

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, OUTPUT), { recursive: true });

  // Files in assets/ (fonts, logos) are published under a name that changes whenever their contents do.
  const published = new Map();
  const file = (path) => {
    if (!published.has(path)) {
      const bytes = readFileSync(join(root, path));
      const name = `${basename(path, extname(path))}.${fingerprint(bytes)}${extname(path)}`;
      writeFileSync(join(outDir, OUTPUT, name), bytes);
      published.set(path, `/${OUTPUT}/${name}`);
    }
    return published.get(path);
  };
  // Files in public/ (icons) keep their names, as browsers ask for /favicon.ico by name; a fingerprint after `?v=`
  // still makes each new version a new address, as browsers keep icons in a cache of their own.
  const publicFiles = new Map();
  const publicFile = (path) => {
    if (!publicFiles.has(path)) publicFiles.set(path, `${path}?v=${fingerprint(readFileSync(join(root, 'public', path)))}`);
    return publicFiles.get(path);
  };

  const styles = {};
  for (const name of [...STYLES, 'fonts']) {
    styles[name] = compactCss(linkFiles(readFileSync(join(root, 'styles', `${name}.css`), 'utf8'), { file, publicFile }));
  }
  const scripts = Object.fromEntries(SCRIPTS.map((name) => [name, file(`browser/${name}.js`)]));

  const assets = { picture: images.picture, file, publicFile };

  const pages = renderSite(content, { assets, styles, scripts });
  for (const page of pages) {
    mkdirSync(dirname(join(outDir, page.file)), { recursive: true });
    writeFileSync(join(outDir, page.file), page.html);
  }

  cpSync(join(root, 'public'), outDir, { recursive: true });
  const listed = pages.filter((page) => !page.unlisted).map((page) => new URL(page.path, SITE_URL).href);
  writeFileSync(
    join(outDir, 'sitemap-index.xml'),
    `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${SITE_URL}/sitemap-0.xml</loc></sitemap></sitemapindex>`,
  );
  // the Editor shares the site's address (wrangler.jsonc): its sign-in and its pages are nothing to crawl
  writeFileSync(
    join(outDir, 'robots.txt'),
    `User-agent: *\nAllow: /\nDisallow: /edit\nDisallow: /api/\nDisallow: /auth/\n\nSitemap: ${SITE_URL}/sitemap-index.xml\n`,
  );
  writeFileSync(
    join(outDir, 'sitemap-0.xml'),
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${listed
      .toSorted()
      .map((url) => `<url><loc>${url}</loc></url>`)
      .join('')}</urlset>`,
  );

  if (editor) await buildEditor({ root, outDir, styles, file, publicFile, published, publicFiles, minify });

  const { made, cached } = await images.write(outDir);
  log(
    `Built ${pages.length} pages${editor ? ', the Editor' : ''} and ${made + cached} pictures (${made} new) into ${relative(process.cwd(), outDir) || '.'} in ${Math.round(performance.now() - started)} ms.`,
  );
  return { pages };
}

/** The Editor's own files in edit/, copied with their addresses of the site's files linked. */
const EDITOR_FILES = ['index.html', 'edit.css'];

/**
 * Builds the Editor into `outDir`/edit/. Its script is bundled with the site's stylesheets as they were just built and
 * with the address each published file is at, so the pages it draws ask for the very files the site serves.
 */
async function buildEditor({ root, outDir, styles, file, publicFile, published, publicFiles, minify }) {
  const out = join(outDir, 'edit');
  mkdirSync(out, { recursive: true });
  for (const name of EDITOR_FILES) {
    writeFileSync(join(out, name), linkFiles(readFileSync(join(root, 'edit', name), 'utf8'), { file, publicFile }));
  }
  // the logos are drawn in the Editor from their own files, which the site only shows resized
  for (const logo of Object.values(LOGOS)) file(logo);
  const site = [
    `export const styles = ${JSON.stringify(styles)};`,
    // drawn into each page with it, so a redraw asks the Worker for nothing
    `export const inpage = ${JSON.stringify(compactCss(readFileSync(join(root, 'edit/inpage.css'), 'utf8')))};`,
    `export const files = ${JSON.stringify(Object.fromEntries(published))};`,
    `export const publicFiles = ${JSON.stringify(Object.fromEntries(publicFiles))};`,
  ].join('\n');
  await esbuild.build({
    entryPoints: { app: join(root, 'edit/app.js') },
    outdir: out,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: ['chrome120', 'safari17', 'firefox120'],
    minify,
    sourcemap: true,
    chunkNames: '[name]-[hash]',
    logLevel: 'error',
    plugins: [
      {
        name: 'editor-site',
        setup(build) {
          build.onResolve({ filter: /^editor:site$/ }, () => ({ path: 'site', namespace: 'editor' }));
          build.onLoad({ filter: /.*/, namespace: 'editor' }, () => ({ contents: site, loader: 'js' }));
        },
      },
    ],
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await build();
  } catch (error) {
    console.error(error.name === 'ContentError' ? `\n${error.message}\n` : error);
    process.exitCode = 1;
  }
}
