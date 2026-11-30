/**
 * The frame of every page: <head> (title, description, link previews, icons, fonts, styles), the black header with
 * the logo and the main navigation, and the footer with the lab's address.
 */
import { attrs, html, raw } from '../html.js';
import { logoSizing } from '../pictures.js';

/** The site's own address, for search engines and the preview card shown when a link is shared. */
export const SITE_URL = 'https://chazinlab.github.io';

const NAV = [
  { href: '/', label: 'Home' },
  { href: '/research', label: 'Research' },
  { href: '/people', label: 'People' },
  { href: '/publications', label: 'Publications' },
  { href: '/contact', label: 'Contact' },
];

/** The two logos, in assets/. */
const LAB_LOGO = 'assets/chazin-lab-logo-white.png';
const VANDERBILT_LOGO = 'assets/vanderbilt-v.png';

/**
 * Only the weights in the header and page heading are preloaded: preloading every face (8 files) held up the logo
 * and the home page photo. Bold and italic load as soon as a page uses them.
 */
export const PRELOADED_FONTS = [
  'assets/fonts/montserrat-400.woff2',
  'assets/fonts/montserrat-500.woff2',
  'assets/fonts/montserrat-600.woff2',
];

/**
 * A whole page.
 * @param {object} page
 * @param {string} page.path  where it is served, e.g. /research/
 * @param {string} [page.title]  for the browser tab; left out on the home page
 * @param {string} [page.description]
 * @param {string} page.css  its styles: the site's, then its own (see lib/render/site.js)
 * @param {string} [page.script]  JavaScript it runs, if any
 * @param {unknown} page.main  what goes in <main>
 * @param {object} site
 * @param {import('../content.js').Content} site.content
 * @param {import('./components.js').Assets} site.assets
 * @param {string} site.fontCss  the @font-face rules
 * @param {Record<string, string | undefined>} [site.edits]  the Editor's keys for the frame's content (modelOf)
 */
export function layout({ path, title, description, css, script, main }, { content, assets, fontCss, edits = {} }) {
  const { site, contact } = content;
  const pageTitle = title ? `${title} · ${site.name}` : site.name;
  const pageDescription = description ?? `${site.name}, ${site.affiliation}`;
  const pageUrl = new URL(path, SITE_URL).href;
  const currentPath = path.replace(/\/$/, '') || '/';
  const labLogo = assets.picture(LAB_LOGO, (original) => logoSizing(original, 100));
  const vanderbilt = assets.picture(VANDERBILT_LOGO, (original) => logoSizing(original, 40));

  return `<!DOCTYPE html>${html`
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${pageTitle}</title>
        <meta name="description" content="${pageDescription}">
        <link rel="canonical" href="${pageUrl}">
        <meta property="og:type" content="website">
        <meta property="og:site_name" content="${site.name}">
        <meta property="og:title" content="${pageTitle}">
        <meta property="og:description" content="${pageDescription}">
        <meta property="og:url" content="${pageUrl}">
        <meta property="og:image" content="${new URL('/og-image.png', SITE_URL).href}">
        <meta property="og:image:width" content="1200">
        <meta property="og:image:height" content="630">
        <meta property="og:image:alt" content="${site.name} logo">
        <meta name="twitter:card" content="summary_large_image">
        <link rel="icon" href="${assets.publicFile('/favicon.ico')}" sizes="48x48">
        <link rel="icon" type="image/png" href="${assets.publicFile('/favicon.png')}" sizes="192x192">
        <link rel="apple-touch-icon" href="${assets.publicFile('/apple-touch-icon.png')}">
        <style>${raw(fontCss)}</style>
        ${PRELOADED_FONTS.map(
          (font) => html`<link rel="preload" href="${assets.file(font)}" as="font" type="font/woff2" crossorigin>`,
        )}
        <style>${raw(css)}</style>
      </head>
      <body>
        <a class="skip-link" href="#main">Skip to content</a>
        <header class="site-header">
          <div class="container header-inner">
            <a class="wordmark" href="/">
              <img${attrs({
                src: labLogo.src,
                srcset: labLogo.srcset,
                alt: site.name,
                loading: 'eager',
                decoding: 'async',
                width: labLogo.width,
                height: labLogo.height,
                class: 'wordmark-lab',
              })}>
            </a>
            <nav aria-label="Main">
              <ul>
                ${NAV.map(
                  ({ href, label }) =>
                    html`<li><a${attrs({ href, 'aria-current': href === currentPath ? 'page' : undefined })}>${label}</a></li>`,
                )}
              </ul>
            </nav>
          </div>
        </header>
        <main id="main">${main}</main>
        <footer class="site-footer">
          <div class="container footer-inner"${attrs({ 'data-edit': edits.contact })}>
            <div class="footer-id">
              <img${attrs({
                src: vanderbilt.src,
                srcset: vanderbilt.srcset,
                alt: 'Vanderbilt University',
                loading: 'lazy',
                decoding: 'async',
                width: vanderbilt.width,
                height: vanderbilt.height,
                class: 'footer-logo',
              })}>
              <div>
                <p class="footer-name">${site.name}</p>
                <address>${contact.address.map((line) => html`<span>${line}</span>`)}</address>
              </div>
            </div>
            <p><a href="mailto:${contact.email}">${contact.email}</a></p>
          </div>
        </footer>
        ${
          script &&
          html`<script type="module">
            ${raw(script)};
          </script>`
        }
      </body>
    </html>
  `}`;
}
