/**
 * The whole site, from its content: every page's HTML, by the file it is written to.
 * The build (scripts/build.js) and the Editor both call renderSite(); they differ only in the Assets they hand in.
 */
import { editKey } from '../content.js';
import { html } from '../html.js';
import { renderMarkdown } from '../markdown.js';
import { orderAlumni, orderMembers } from '../people-model.js';
import { featured, findByPmid, groupByYear } from '../publications-model.js';
import { assembleThemes } from '../research-model.js';
import { layout } from './layout.js';
import { PAGES } from './pages.js';

/** The stylesheets every page has, in styles/, before its own. */
export const SITE_STYLES = ['global', 'layout'];

/** Every stylesheet in styles/ a page may ask for, by name; the fonts' is fonts.css. */
export const STYLES = [
  'global',
  'layout',
  'figure',
  'citation',
  'person',
  'project',
  'home',
  'research',
  'people',
  'publications',
  'contact',
];

/** Every script in browser/ a page may run, by name; each is a file of its own, as a page may run no script written into it. */
export const SCRIPTS = ['publications-search'];

/**
 * What the pages are made from, ready to show.
 * With `annotate`, every part of a page that shows a piece of content carries its key (`data-edit`), such as
 * member:walter-chazin, for the Editor to find it by, and the pages mark where the Editor adds its own buttons
 * (`data-editor-slot`); the site itself is built without either.
 * @param {import('../content.js').Content} content
 * @param {{ annotate?: boolean }} [options]
 * @returns {import('./pages.js').Model}
 */
export function modelOf(content, { annotate = false } = {}) {
  const findPapers = findByPmid(content.publications);
  const key = (kind, id) => (annotate ? editKey(kind, id) : undefined);
  return {
    edits: {
      annotated: annotate,
      /** Where the Editor puts something of its own, such as an "Add a member" button (edit/app.js SLOTS); nothing on the site. */
      slot: (name) => annotate && html`<div data-editor-slot="${name}"></div>`,
      site: key('site'),
      mission: key('home', 'mission'),
      homeFigure: key('home', 'figure'),
      featured: key('home', 'featured'),
      contact: key('contact'),
    },
    site: content.site,
    home: { figure: content.home.figure, caption: content.home.caption, Mission: renderMarkdown(content.home.body) },
    featured: featured(content.publications, content.home.featuredPapers),
    themes: assembleThemes(
      content.themes.map((theme) => ({ ...theme, edit: key('theme', theme.id), Summary: renderMarkdown(theme.body) })),
      content.projects.map((project) => ({
        ...project,
        edit: key('project', project.id),
        Description: renderMarkdown(project.body),
      })),
      findPapers,
    ),
    members: orderMembers(
      content.members.map(({ id, name, role, photo, email, body }) => ({
        name,
        role,
        photo,
        email,
        bio: renderMarkdown(body),
        edit: key('member', id),
      })),
      content.roles,
    ),
    alumni: orderAlumni(content.alumni).map((alum) => ({ ...alum, edit: key('alumnus', alum.name) })),
    years: groupByYear(content.publications),
    contact: { ...content.contact, Joining: renderMarkdown(content.contact.body) },
  };
}

/**
 * Every page of the site.
 * @param {import('../content.js').Content} content
 * @param {object} sources
 * @param {import('./components.js').Assets} sources.assets
 * @param {Record<string, string>} sources.styles  the text of each stylesheet in STYLES, its url()s already pointing
 *   where the files are served; `fonts` is fonts.css
 * @param {Record<string, string>} sources.scripts  the address of each script in SCRIPTS
 * @param {boolean} [sources.annotate]  mark each piece of content for the Editor (modelOf)
 * @returns {{ path: string, file: string, unlisted: boolean, html: string }[]}
 */
export function renderSite(content, { assets, styles, scripts, annotate = false }) {
  const model = modelOf(content, { annotate });
  return PAGES.map((pageOf) => {
    const page = pageOf(model, assets);
    const css = [...SITE_STYLES, ...page.styles].map((name) => styles[name]).join('\n');
    return {
      path: page.path,
      file: page.file,
      unlisted: Boolean(page.unlisted),
      html: layout(
        { ...page, css, script: page.script && scripts[page.script] },
        { content, assets, fontCss: styles.fonts, edits: model.edits },
      ),
    };
  });
}
