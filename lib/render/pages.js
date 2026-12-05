/**
 * The site's pages: Home, Research, People, Publications, Contact and the page shown for an unknown address.
 * Each returns what lib/render/layout.js frames: its path, title, the stylesheets it uses, and what goes in <main>.
 */
import { attrs, html } from '../html.js';
import { citation, gallery, personCard, projectCard } from './components.js';
import { searchText } from '../publications-model.js';

/**
 * Everything the pages are made from, ready to show (lib/render/site.js makes it from the content).
 * @typedef {object} Model
 * @property {import('../content.js').Content['site']} site
 * @property {{ gallery: { image: string, caption: string }[], Mission: unknown }} home
 * @property {{ heading: string, publications: import('../publications-model.js').Publication[] }} featured
 * @property {ReturnType<typeof import('../research-model.js').assembleThemes>} themes
 * @property {{ name: string, initials: string, role: string, photo?: string, email?: string, bio: unknown }[]} members
 * @property {{ name: string, now?: string, inMemoriam?: true }[]} alumni
 * @property {{ year: number, publications: import('../publications-model.js').Publication[] }[]} years
 * @property {import('../content.js').Content['contact'] & { Joining: unknown }} contact
 */

/**
 * @typedef {object} Page
 * @property {string} path  where it is served
 * @property {string} file  the file it is written to, under the built site
 * @property {string} [title]
 * @property {string} [description]
 * @property {string[]} styles  its stylesheets in styles/, by name, after the site's own
 * @property {string} [script]  the name of the script in browser/ it runs
 * @property {boolean} [unlisted]  left out of the sitemap
 * @property {unknown} main
 */

/** @param {Model} model @param {import('./components.js').Assets} assets @returns {Page} */
function home(model, assets) {
  const { site, home, themes, featured, edits } = model;
  const pi = site.piPubmedName;
  return {
    path: '/',
    file: 'index.html',
    styles: ['figure', 'gallery', 'citation', 'home'],
    script: home.gallery.length > 1 ? 'gallery' : undefined,
    main: html`
      <section class="section hero">
        <div class="container">
          <p class="eyebrow"${attrs({ 'data-edit': edits.site })}>${site.affiliation}</p>
          <h1${attrs({ 'data-edit': edits.site })}>${site.name}</h1>
          <div class="lede mission"${attrs({ 'data-edit': edits.mission })}>${home.Mission}</div>
          ${gallery(assets, { slides: home.gallery, label: 'Structures from the lab', maxHeight: 38, edit: edits.gallery })}
        </div>
      </section>
      <section class="section">
        <div class="container">
          <h2>Research</h2>
          <div class="themes">
            ${themes.map(
              (theme) => html`
                <div class="theme-card"${attrs({ 'data-edit': theme.edit })}>
                  <h3><a class="theme-link" href="/research/#${theme.id}">${theme.name}</a></h3>
                  ${theme.Summary}
                  <span class="more" aria-hidden="true">Explore →</span>
                </div>
              `,
            )}
          </div>
        </div>
      </section>
      <section class="section"${attrs({ 'data-edit': edits.featured })}>
        <div class="container">
          <h2>${featured.heading}</h2>
          <ul class="pub-list">
            ${featured.publications.map((pub) => html`<li>${citation(pub, pi)}</li>`)}
          </ul>
          <p><a href="/publications/">All publications →</a></p>
        </div>
      </section>
    `,
  };
}

/** @param {Model} model @param {import('./components.js').Assets} assets @returns {Page} */
function research({ site, themes, edits }, assets) {
  return {
    path: '/research/',
    file: 'research/index.html',
    title: 'Research',
    styles: ['figure', 'citation', 'project', 'research'],
    main: html`
      <section class="section">
        <div class="container"><h1>Research</h1></div>
      </section>
      ${themes.map(
        (theme) => html`
          <section class="section" id="${theme.id}">
            <div class="container">
              <h2${attrs({ 'data-edit': theme.edit })}>${theme.name}</h2>
              <div class="lede"${attrs({ 'data-edit': theme.edit })}>${theme.Summary}</div>
              <div class="projects">
                ${theme.projects.map((project) => projectCard(assets, project, site.piPubmedName))}
                ${edits.slot(`add-project:${theme.id}`)}
              </div>
            </div>
          </section>
        `,
      )}
      ${edits.annotated && html`<div class="container ed-tail">${edits.slot('add-theme')}</div>`}
    `,
  };
}

/** @param {Model} model @param {import('./components.js').Assets} assets @returns {Page} */
function people({ members, alumni, edits }, assets) {
  return {
    path: '/people/',
    file: 'people/index.html',
    title: 'People',
    styles: ['person', 'people'],
    main: html`
      <section class="section">
        <div class="container">
          <h1>People</h1>
          ${edits.slot('roles')}
          <div class="members">${members.map((member) => personCard(assets, member))}${edits.slot('add-member')}</div>
        </div>
      </section>
      ${
        (alumni.length > 0 || edits.annotated) &&
        html`
          <section class="section">
            <div class="container">
              ${alumni.length > 0 && html`<h2>Alumni</h2>`}
              ${
                alumni.length > 0 &&
                html`
                  <ul class="alumni">
                    ${alumni.map(
                      (alum) => html`
                        <li${attrs({ 'data-edit': alum.edit })}>
                          <span class="alum-name">${alum.name}</span>
                          ${alum.inMemoriam ? html`<i class="in-memoriam">In memoriam</i>` : alum.now}
                        </li>
                      `,
                    )}
                  </ul>
                `
              }
              ${edits.slot('add-alumnus')}
            </div>
          </section>
        `
      }
    `,
  };
}

/** @param {Model} model @returns {Page} */
function publications({ site, years, edits }) {
  const total = years.reduce((sum, group) => sum + group.publications.length, 0);
  return {
    path: '/publications/',
    file: 'publications/index.html',
    title: 'Publications',
    styles: ['citation', 'publications'],
    script: 'publications-search',
    main: html`
      <section class="section">
        <div class="container">
          <h1>Publications</h1>
          ${edits.slot('publications-note')}
          <p class="lede">${total} publications, updated automatically from PubMed.</p>
          <div class="search" hidden>
            <label for="pub-search" class="visually-hidden">Search publications</label>
            <input id="pub-search" type="search" placeholder="Title, author, journal, year">
            <p id="pub-status" role="status" aria-live="polite"></p>
          </div>
          ${years.map(
            ({ year, publications }) => html`
              <section class="year-group">
                <h2>${year}</h2>
                <ul>
                  ${publications.map(
                    (pub) => html`<li data-search="${searchText(pub)}">${citation(pub, site.piPubmedName)}</li>`,
                  )}
                </ul>
              </section>
            `,
          )}
        </div>
      </section>
    `,
  };
}

/** @param {Model} model @returns {Page} */
function contact({ contact: { name, email, phone, address, directionsUrl, Joining }, edits }) {
  return {
    path: '/contact/',
    file: 'contact/index.html',
    title: 'Contact',
    styles: ['contact'],
    main: html`
      <section class="section">
        <div class="container"><h1>Contact</h1></div>
        <div class="container columns"${attrs({ 'data-edit': edits.contact })}>
          <div>
            ${name && html`<h2>${name}</h2>`}
            <address>${address.map((line) => html`<span>${line}</span>`)}</address>
            <p class="reach">
              ${phone && html`<a href="tel:${phone.replace(/[^\d+]/g, '')}">${phone}</a>`}
              <a href="mailto:${email}">${email}</a>
            </p>
            ${directionsUrl && html`<p><a href="${directionsUrl}">Directions →</a></p>`}
          </div>
          <div>
            <h2>Joining the lab</h2>
            ${Joining}
          </div>
        </div>
      </section>
    `,
  };
}

/** @param {Model} model @returns {Page} */
function notFound({ site }) {
  return {
    path: '/404.html',
    file: '404.html',
    title: 'Page not found',
    description: `This page does not exist on the ${site.name} website.`,
    styles: [],
    unlisted: true,
    main: html`
      <section class="section">
        <div class="container">
          <h1>Page not found</h1>
          <p class="lede">That page doesn't exist, or it has moved.</p>
          <p>
            Try the <a href="/">home page</a>, or go to <a href="/research/">Research</a>, <a href="/people/">People</a>,${' '}
            <a href="/publications/">Publications</a> or <a href="/contact/">Contact</a>.
          </p>
        </div>
      </section>
    `,
  };
}

/** Every page, in the order the sitemap lists them. */
export const PAGES = [home, research, people, publications, contact, notFound];
