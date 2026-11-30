/**
 * Builds the site into dist/: reads and checks the content, makes every page, the resized pictures, the fonts, the
 * icons and the sitemap. A content file that breaks a rule stops the build with a message naming the file and the
 * setting, so the live site keeps its last good version.
 *
 * Run with: npm run build
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readContent } from '../lib/content.js';
import { SITE_URL } from '../lib/render/layout.js';
import { SCRIPTS, STYLES, renderSite } from '../lib/render/site.js';
import { versionedPublicPath } from '../lib/versioned-asset.js';
import { OUTPUT, createImages } from './build/images.js';

const PICTURE = /\.(jpe?g|png|webp|avif|gif|tiff?)$/i;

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

/**
 * Builds the site at `root` into `outDir`.
 * @param {{ root?: string, outDir?: string, log?: (line: string) => void }} [options]
 */
export async function build({ root = fileURLToPath(new URL('..', import.meta.url)), outDir, log = console.log } = {}) {
  outDir ??= join(root, 'dist');
  const started = performance.now();
  const content = readContent(contentFiles(root), { hasFile: (path) => existsSync(join(root, path)) });

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, OUTPUT), { recursive: true });

  // Files published as they are, under a name that changes whenever their contents do.
  const published = new Map();
  const file = (path) => {
    if (!published.has(path)) {
      const bytes = readFileSync(join(root, path));
      const fingerprint = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
      const name = `${basename(path, extname(path))}.${fingerprint}${extname(path)}`;
      writeFileSync(join(outDir, OUTPUT, name), bytes);
      published.set(path, `/${OUTPUT}/${name}`);
    }
    return published.get(path);
  };

  // Stylesheets name their files from styles/, as ../assets/...; on the site they are at their published address.
  const styles = {};
  for (const name of [...STYLES, 'fonts']) {
    const css = readFileSync(join(root, 'styles', `${name}.css`), 'utf8').replace(
      /url\((['"]?)\.\.\/([^'")]+)\1\)/g,
      (_, quote, path) => `url(${quote}${file(path)}${quote})`,
    );
    styles[name] = compactCss(css);
  }
  const scripts = Object.fromEntries(
    SCRIPTS.map((name) => [name, readFileSync(join(root, 'browser', `${name}.js`), 'utf8').trim()]),
  );

  const images = createImages(root);
  await images.load([...filesUnder(root, 'content'), ...filesUnder(root, 'assets')].filter((path) => PICTURE.test(path)));
  const assets = { picture: images.picture, file, publicFile: (path) => versionedPublicPath(path, root) };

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
  writeFileSync(
    join(outDir, 'sitemap-0.xml'),
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${listed
      .toSorted()
      .map((url) => `<url><loc>${url}</loc></url>`)
      .join('')}</urlset>`,
  );

  const { made, cached } = await images.write(outDir);
  log(
    `Built ${pages.length} pages and ${made + cached} pictures (${made} new) into ${relative(process.cwd(), outDir) || '.'} in ${Math.round(performance.now() - started)} ms.`,
  );
  return { pages };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await build();
  } catch (error) {
    console.error(error.name === 'ContentError' ? `\n${error.message}\n` : error);
    process.exitCode = 1;
  }
}
