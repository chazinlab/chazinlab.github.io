/**
 * Builds the Editor into dist-editor/edit/, the files its Worker serves (wrangler.jsonc):
 *   index.html, edit.css, inpage.css   the Editor's page and its marks on the site's pages (edit/)
 *   app.js and its chunks              the Editor's script (edit/app.js), bundled with lib/: the same reading and
 *                                      rendering of the content the build does, and the site's stylesheets, so it
 *                                      draws every page exactly as it is built (docs/adr/0001)
 *   assets/, public/                   the site's logos, fonts and icons, as the pages drawn in the Editor ask for them
 *
 * Run with: npm run build:editor
 */
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { STYLES } from '../lib/render/site.js';
import { compactCss } from './build.js';

const PAGE_FILES = ['index.html', 'edit.css', 'inpage.css'];

/** The site's stylesheets as a module, `export const home = '…'`, their files at the Editor's own copies. */
function stylesModule(root) {
  return [...STYLES, 'fonts']
    .map((name) => {
      const css = readFileSync(join(root, 'styles', `${name}.css`), 'utf8').replace(
        /url\((['"]?)\.\.\/([^'")]+)\1\)/g,
        (_, quote, path) => `url(${quote}/edit/${path}${quote})`,
      );
      return `export const ${name} = ${JSON.stringify(compactCss(css))};`;
    })
    .join('\n');
}

/** Builds the Editor of the site at `root` into `outDir`/edit/. */
export async function buildEditor({ root = fileURLToPath(new URL('..', import.meta.url)), outDir, minify = true } = {}) {
  outDir ??= join(root, 'dist-editor');
  const out = join(outDir, 'edit');
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const name of PAGE_FILES) cpSync(join(root, 'edit', name), join(out, name));
  cpSync(join(root, 'assets'), join(out, 'assets'), { recursive: true });
  cpSync(join(root, 'public'), join(out, 'public'), { recursive: true });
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
        name: 'styles',
        setup(build) {
          build.onResolve({ filter: /^editor:styles$/ }, () => ({ path: 'styles', namespace: 'editor' }));
          build.onLoad({ filter: /.*/, namespace: 'editor' }, () => ({ contents: stylesModule(root), loader: 'js' }));
        },
      },
    ],
  });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = await buildEditor();
  console.log(`Built the Editor into ${out}.`);
}
