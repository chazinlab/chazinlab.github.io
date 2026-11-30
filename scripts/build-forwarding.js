/**
 * Builds what stays on the site's old address, chazinlab.github.io (GitHub Pages), now that the site is on Cloudflare
 * (docs/adr/0002): for each page of the built site, a page that sends visitors and search engines on to the same page
 * at SITE_URL at once, and a 404.html that does the same for any other address, so old links and bookmarks keep
 * working. An instant refresh with a canonical link is what GitHub Pages allows in place of a permanent redirect, and
 * search engines take it as one.
 *
 * Run with: node scripts/build-forwarding.js   (after npm run build; .github/workflows/deploy.yml)
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escape } from '../lib/html.js';
import { SITE_URL } from '../lib/site-url.js';

/** The page left at an old address, sending its visitor on to `to`. */
export const forwardingPage = (to) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The Chazin Lab has moved</title>
<link rel="canonical" href="${escape(to)}">
<meta http-equiv="refresh" content="0; url=${escape(to)}">
</head>
<body>
<p>The Chazin Lab website has moved to <a href="${escape(to)}">${escape(to)}</a>.</p>
</body>
</html>
`;

/** The 404 page: any other old address goes on to the same path at SITE_URL, where the site answers it. */
export const forwardingNotFound = (siteUrl = SITE_URL) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The Chazin Lab has moved</title>
<meta name="robots" content="noindex">
<script>location.replace(${JSON.stringify(siteUrl)} + location.pathname + location.search + location.hash);</script>
</head>
<body>
<p>The Chazin Lab website has moved to <a href="${escape(siteUrl)}/">${escape(siteUrl)}</a>.</p>
</body>
</html>
`;

/** The addresses of the pages in a built site at `siteDir` (each folder's index.html), but the Editor's. */
export function pagesOf(siteDir) {
  return readdirSync(siteDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === 'index.html')
    .map((entry) => `/${relative(siteDir, entry.parentPath).split('\\').join('/')}/`.replace(/^\/\/$/, '/'))
    .filter((path) => !path.startsWith('/edit/'))
    .toSorted();
}

/** Builds the forwarding pages for the site built in `siteDir` into `outDir`. Returns the addresses forwarded. */
export function buildForwarding({ siteDir, outDir, siteUrl = SITE_URL }) {
  rmSync(outDir, { recursive: true, force: true });
  const pages = pagesOf(siteDir);
  for (const path of pages) {
    const file = join(outDir, path, 'index.html');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, forwardingPage(new URL(path, siteUrl).href));
  }
  writeFileSync(join(outDir, '404.html'), forwardingNotFound(siteUrl));
  // the old address leaves the search engines' lists for the new one
  writeFileSync(join(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}/sitemap-index.xml\n`);
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const pages = buildForwarding({ siteDir: join(root, 'dist'), outDir: join(root, 'dist-forwarding') });
  console.log(`Built ${pages.length} forwarding pages to ${SITE_URL} into dist-forwarding/.`);
}
