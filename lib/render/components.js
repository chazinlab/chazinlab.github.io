/**
 * The pieces pages are made of: a citation, a figure, a gallery of figures, a member's card and a project.
 * Each is a function from what it shows to its HTML; their styles are in styles/ under the same name.
 */
import { attrs, html } from '../html.js';
import { figureSizing, headshotSizing } from '../pictures.js';
import {
  citationSource,
  isPi,
  natureAuthor,
  natureAuthors,
  natureJournal,
  naturePages,
  yearOf,
} from '../publications-model.js';

/**
 * How pages find their pictures and files. The build and the Editor each give their own: the build's point at
 * resized copies it makes, the Editor's at the Draft's own files.
 * @typedef {object} Assets
 * @property {(path: string, sizing: (original: { width: number, height: number }) => import('../pictures.js').Sizing) =>
 *   { src: string, srcset?: string, width: number, height: number }} picture  a picture under the site, sized
 * @property {(path: string) => string} file  the address of a file under the site, such as a font
 * @property {(path: string) => string} publicFile  the address of a file in public/, as served (/favicon.ico)
 */

/**
 * A DOI as the path of its address: each part written so that a # or ? or space in it stays part of the DOI. The
 * characters a path may hold as they are (: @ $ + , ; =) are left alone, so a DOI that has them links as it always did.
 */
const doiPath = (doi) =>
  doi
    .split('/')
    .map((part) =>
      encodeURIComponent(part).replace(/%(3A|40|24|2B|2C|3B|3D)/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))),
    )
    .join('/');

/**
 * One paper in standard citation format, with the PI's name in bold.
 * @param {import('../publications-model.js').Publication} pub
 * @param {string} piPubmedName
 */
export function citation(pub, piPubmedName) {
  return html`
    <div class="citation">
      <p class="title">${pub.title}</p>
      <p class="authors">
        ${pub.authors.map((name, i) => [
          isPi(name, piPubmedName) ? html`<strong>${name}</strong>` : name,
          i < pub.authors.length - 1 && ', ',
        ])}
      </p>
      <p class="source"><i>${pub.journal}</i>. ${citationSource(pub)}</p>
      <p class="links">
        <a href="https://pubmed.ncbi.nlm.nih.gov/${pub.id}/">PubMed</a>
        ${pub.doi && html`<a href="https://doi.org/${doiPath(pub.doi)}">DOI</a>`}
        ${pub.pmcid && html`<a href="https://pmc.ncbi.nlm.nih.gov/articles/${pub.pmcid}/">Free full text</a>`}
      </p>
    </div>
  `;
}

/**
 * One paper as a short Nature-style citation, its title linking to the paper, with the PI's name in bold: a
 * project's key papers.
 * @param {import('../publications-model.js').Publication} pub
 * @param {string} piPubmedName
 */
export function keyPaperCitation(pub, piPubmedName) {
  const { named, etAl } = natureAuthors(pub.authors);
  const authors = named.map((name, i) => [
    i > 0 && (i === named.length - 1 ? ' & ' : ', '),
    isPi(name, piPubmedName) ? html`<strong>${natureAuthor(name)}</strong>` : natureAuthor(name),
  ]);
  const href = pub.doi ? `https://doi.org/${doiPath(pub.doi)}` : `https://pubmed.ncbi.nlm.nih.gov/${pub.id}/`;
  // PubMed ends titles with a full stop; one that ends otherwise still needs closing before the journal
  const stop = !/[.?!]$/.test(pub.title) && '.';
  const pages = naturePages(pub.pages);
  const place = [pub.volume && html`<b>${pub.volume}</b>`, pages].filter(Boolean);
  // kept on one line: a break between the pieces would show as a space before a comma or full stop
  // prettier-ignore
  return html`<p class="key-paper">${authors}${etAl && html` <i>et al.</i>`} <a href="${href}">${pub.title}</a>${stop} <i>${natureJournal(pub)}</i>${place.map((part, i) => [i ? ', ' : ' ', part])} (${yearOf(pub)}).</p>`;
}

/**
 * A figure with its caption, or a grey placeholder box until an image is added.
 * @param {Assets} assets
 * @param {object} figure
 * @param {string | undefined} figure.image  its path under the site
 * @param {string} figure.caption
 * @param {string} [figure.sizes]  how wide the figure is shown on screen, so the browser picks the right copy
 * @param {boolean} [figure.priority]  for a figure at the top of a page: load it straight away, not on scrolling to it
 * @param {string} [figure.edit]  its key for the Editor (lib/render/site.js modelOf)
 * @param {number} [figure.maxHeight]  tallest it may be shown, in rem, so a tall image (a group photo) fits on one
 *   screen; it then narrows to keep its shape, while a wide figure still fills the width
 */
export function figure(assets, { image, caption, sizes, priority = false, maxHeight, edit }) {
  return html`
    <figure${attrs({ 'data-edit': edit })}>
      ${figureImage(assets, { image, caption, sizes, priority, maxHeight })}
      <figcaption>${caption}</figcaption>
    </figure>
  `;
}

/** A figure's picture, sized as figure() above says, or the grey placeholder box when there is none. */
function figureImage(assets, { image, caption, sizes, priority = false, maxHeight }) {
  if (!image) return html`<div class="placeholder" aria-hidden="true">Figure placeholder</div>`;
  const picture = assets.picture(image, figureSizing);
  // The cap is turned into a width limit, worked out from the image's shape. The width and height attributes then
  // let the browser reserve the image's exact space before it has downloaded, so the text below does not jump when
  // it arrives. (Capping the height in CSS would need width: auto, which discards that reserved space.)
  const maxWidth = maxHeight ? Math.round((maxHeight * picture.width * 100) / picture.height) / 100 : undefined;
  return html`<img${attrs({
    src: picture.src,
    srcset: picture.srcset,
    alt: caption,
    sizes: sizes ?? (maxWidth ? `(min-width: ${maxWidth + 3}rem) ${maxWidth}rem, 100vw` : '(min-width: 72rem) 72rem, 100vw'),
    style: maxWidth ? `max-width: min(100%, ${maxWidth}rem)` : undefined,
    loading: priority ? 'eager' : 'lazy',
    decoding: priority ? 'sync' : 'async',
    fetchpriority: priority ? 'high' : undefined,
    width: picture.width,
    height: picture.height,
  })}>`;
}

/**
 * Figures shown one at a time in the same place, each with its caption: the home page's gallery. browser/gallery.js
 * moves on to the next every few seconds and shows the buttons to pause it and to pick a slide; without it (or in
 * the Editor, which runs no script of the page) the first slide shows, as a figure of its own.
 *
 * All slides share one place on the page, as tall as the tallest, so nothing below moves as they change. With one
 * slide it is just that figure, and with none the placeholder.
 * @param {Assets} assets
 * @param {object} gallery
 * @param {{ image: string, caption: string }[]} gallery.slides
 * @param {string} gallery.label  what the slides are, for screen readers ("Structures from the lab")
 * @param {number} [gallery.maxHeight]  as for figure()
 * @param {string} [gallery.edit]  its key for the Editor
 */
export function gallery(assets, { slides, label, maxHeight, edit }) {
  if (slides.length < 2) {
    const [slide = { image: undefined, caption: '' }] = slides;
    return figure(assets, { ...slide, priority: true, maxHeight, edit });
  }
  return html`
    <section class="gallery" aria-roledescription="carousel"${attrs({ 'aria-label': label, 'data-edit': edit })}>
      <div class="gallery__slides">
        ${slides.map(
          (slide, i) => html`
            <figure${attrs({
              class: i === 0 ? 'gallery__slide is-current' : 'gallery__slide',
              'aria-roledescription': 'slide',
              'aria-label': `${i + 1} of ${slides.length}`,
            })}>
              ${figureImage(assets, { ...slide, priority: i === 0, maxHeight })}
              <figcaption>${slide.caption}</figcaption>
            </figure>
          `,
        )}
      </div>
      <div class="gallery__controls" hidden>
        <button type="button" class="gallery__pause" aria-label="Pause the slides"></button>
        ${slides.map(
          (slide, i) => html`
            <button${attrs({
              type: 'button',
              class: 'gallery__dot',
              'aria-label': `Show slide ${i + 1}: ${slide.caption}`,
              'aria-current': i === 0 ? 'true' : undefined,
            })}></button>
          `,
        )}
      </div>
    </section>
  `;
}

/**
 * A current member: headshot (or initials), name, role, bio, email.
 * @param {Assets} assets
 * @param {{ name: string, initials: string, role: string, photo?: string, email?: string, bio: unknown }} member
 *   `bio` is rendered Markdown
 */
export function personCard(assets, { name, initials, role, photo, email, bio, edit }) {
  const picture = photo && assets.picture(photo, headshotSizing);
  return html`
    <article class="person"${attrs({ 'data-edit': edit })}>
      ${
        picture
          ? html`<img${attrs({
              src: picture.src,
              // the name follows as the heading: read twice, it would only be noise
              alt: '',
              loading: 'lazy',
              decoding: 'async',
              width: picture.width,
              height: picture.height,
              class: 'photo',
            })}>`
          : html`<div class="photo initials" aria-hidden="true">${initials}</div>`
      }
      <h2>${name}</h2>
      <p class="role">${role}</p>
      <div class="bio">${bio}</div>
      ${email && html`<a href="mailto:${email}">${email}</a>`}
    </article>
  `;
}

/**
 * A research project: title, figure, description and key papers.
 * @param {Assets} assets
 * @param {{ title: string, figure?: string, caption: string, Description: unknown,
 *   keyPapers: import('../publications-model.js').Publication[] }} project  `Description` is rendered Markdown
 * @param {string} piPubmedName
 */
export function projectCard(assets, { title, figure: image, caption, Description, keyPapers, edit }, piPubmedName) {
  return html`
    <article class="project"${attrs({ 'data-edit': edit })}>
      <h3>${title}</h3>
      <div class="body">
        ${figure(assets, { image, caption, sizes: '(min-width: 60rem) 34rem, 100vw' })}
        <div class="text">
          ${Description}
          ${
            keyPapers.length > 0 &&
            html`
              <section class="key-papers">
                <h4 class="eyebrow">Key papers</h4>
                <ul>
                  ${keyPapers.map((pub) => html`<li>${keyPaperCitation(pub, piPubmedName)}</li>`)}
                </ul>
              </section>
            `
          }
        </div>
      </div>
    </article>
  `;
}
