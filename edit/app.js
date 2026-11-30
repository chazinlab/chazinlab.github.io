// The Editor: the site's own pages, drawn in the browser from the Draft with exactly the code the build uses
// (lib/content.js, lib/render/), each piece of content marked so a click opens what can be changed about it
// (edit/panels.js). Every change shows at once, is saved to the Draft a moment later (edit/draft.js), and reaches the
// site when Publish is pressed. /edit/people/ edits the page /people/.

import * as styles from 'editor:styles';
import { ContentError, readContent } from '../lib/content.js';
import { ERROR } from '../lib/editor-errors.js';
import { SITE_URL } from '../lib/render/layout.js';
import { renderSite } from '../lib/render/site.js';
import { createAssets, picturesOf } from './assets.js';
import { isApiError } from './api.js';
import { describeChanges, isPicture, removeUnusedPictures } from './changes.js';
import { createDraft } from './draft.js';
import { addAlumnus, addMember, addProject, addTheme, flushFields, pageOfKey, panelFor, titleFor } from './panels.js';
import { ago, confirm, h, toast } from './ui.js';

const EDIT = '/edit';
const PAGES = ['/', '/research/', '/people/', '/publications/', '/contact/'];
const frame = document.getElementById('page');
const panel = document.getElementById('panel');
const bar = document.getElementById('bar');
const assets = createAssets();

/** A site address as its page is named: `/people` is the page `/people/`. */
const sitePage = (pathname) => (pathname.endsWith('/') || pathname.includes('.') ? pathname : `${pathname}/`);
/** The address of the site's page an Editor address edits, and back. */
const pageOf = (editorPath) => sitePage(editorPath.slice(EDIT.length) || '/');
const editorOf = (page) => `${EDIT}${page}`;

let route = pageOf(location.pathname);
/** The content last read without a problem, which the page shows; and the problems of the Draft as it is, if any. */
let content = null;
let problems = [];
/** The key (data-edit) of what the panel shows, if it is open. */
let opened = null;
let drawing = null;
let again = false;
let shownRoute = null;
let checking = null;

const draft = createDraft({
  onChange(reason) {
    if (reason === 'files') draw();
    if (reason === 'held')
      toast('That change was not made: the site is going live. Make it again once it is.', { error: true });
    showBar();
  },
});

/** What panels work with (edit/panels.js). */
const ctx = {
  draft,
  get content() {
    return content;
  },
  open: (key) => openPanel(key),
  close: () => closePanel(),
  follow(key) {
    opened = key;
  },
};

/** The changed files in words, a removed one named as the site has it (edit/changes.js describeChanges). */
const described = (paths) => describeChanges(paths, draft.state.files, { ...draft.state.site, ...draft.state.saved });

// ---------- drawing the page ----------

/** The Draft's text files and whether a picture is there, as lib/content.js reads them. */
function readDraft(files) {
  const texts = new Map(Object.entries(files).filter(([, value]) => typeof value === 'string'));
  return readContent(texts, { hasFile: (path) => isPicture(files[path]) });
}

/** Draws the page being edited from the Draft. */
async function draw() {
  if (drawing) {
    again = true;
    return drawing;
  }
  drawing = (async () => {
    do {
      again = false;
      const files = draft.state.files;
      try {
        content = readDraft(files);
        problems = [];
      } catch (error) {
        if (!(error instanceof ContentError)) throw error;
        // the page keeps showing the content as it last could be read, and the bar says what is wrong
        problems = error.problems;
        if (!content) throw error;
      }
      await assets.ready(files, picturesOf(content));
      const pages = renderSite(content, { assets, styles, scripts: {}, annotate: true });
      const page = pages.find((p) => p.path === route) ?? pages.find((p) => p.path === '/404.html');
      show(page.html);
      showBar();
      // the panel's title follows what it shows (a member renamed)
      const title = opened && document.getElementById('panel-title');
      if (title) title.textContent = titleFor(opened, ctx) ?? title.textContent;
    } while (again);
  })();
  try {
    await drawing;
  } catch (error) {
    console.error(error);
    toast(`This page could not be drawn: ${error.message}`, { error: true });
  } finally {
    drawing = null;
  }
}

/** The Editor's own marks on a page: where each piece of content can be clicked, and where to add more. */
const INPAGE = `<link rel="stylesheet" href="${EDIT}/inpage.css">`;

/** Puts a page's HTML into the frame, keeping where it was scrolled to when it is the same page, and marks it. */
function show(html) {
  const sameRoute = shownRoute === route;
  const scroll = sameRoute ? (frame.contentWindow?.scrollY ?? 0) : 0;
  shownRoute = route;
  const doc = frame.contentDocument;
  doc.open();
  // the content's own scripts never run here (worker/index.js): the page is what it shows
  doc.write(html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace('</head>', `${INPAGE}</head>`));
  doc.close();
  decorate(doc);
  doc.defaultView.scrollTo(0, scroll);
  if (scroll) doc.defaultView.addEventListener('load', () => doc.defaultView.scrollTo(0, scroll), { once: true });
  if (!sameRoute && location.hash) doc.getElementById(location.hash.slice(1))?.scrollIntoView();
}

/** An "Add …" button placed on the page. */
const addButton = (doc, label, onclick, extra = '') => {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `ed-add ${extra}`.trim();
  button.textContent = label;
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onclick();
  });
  return button;
};

/**
 * What the Editor puts in each place a page marks for it (data-editor-slot, lib/render/site.js), by the slot's name;
 * `arg` is what follows a colon in it (add-project:genome-maintenance → the theme).
 */
const SLOTS = {
  'add-member': (doc) => addButton(doc, '+ Add a member', () => addMember(ctx), 'ed-add--card'),
  'add-alumnus': (doc) => addButton(doc, '+ Add a former member', () => addAlumnus(ctx)),
  roles: (doc) => addButton(doc, 'Roles and their order…', () => openPanel('roles'), 'ed-add--quiet'),
  'add-project': (doc, theme) => addButton(doc, '+ Add a project', () => addProject(theme, ctx)),
  'add-theme': (doc) => addButton(doc, '+ Add a research theme', () => addTheme(ctx)),
  'publications-note': (doc) =>
    Object.assign(doc.createElement('p'), {
      className: 'ed-note',
      textContent:
        'The publication list comes from PubMed and refreshes itself every month, so there is nothing to edit here. Featured papers are chosen on the home page, key papers on each project.',
    }),
};

/** Marks the page in the frame: what is selected, what can be added, and what clicking does. */
function decorate(doc) {
  doc.documentElement.classList.add('ed-page');
  // each piece of content can be reached with Tab and opened with Enter or Space, as well as clicked
  for (const el of doc.querySelectorAll('[data-edit]')) el.tabIndex = 0;
  markSelected(doc);
  for (const slot of doc.querySelectorAll('[data-editor-slot]')) {
    const [name, arg] = slot.dataset.editorSlot.split(/:(.*)/);
    slot.replaceWith(SLOTS[name](doc, arg));
  }

  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && opened) return closePanel();
    const key =
      (event.key === 'Enter' || event.key === ' ') && event.target.matches?.('[data-edit]') && event.target.dataset.edit;
    if (key) {
      event.preventDefault();
      openPanel(key);
    }
  });
  doc.addEventListener('click', (event) => {
    const target = event.target.closest('[data-edit], a[href]');
    if (!target) return;
    const key = target.closest('[data-edit]')?.dataset.edit;
    if (key) {
      event.preventDefault();
      openPanel(key);
      return;
    }
    const url = new URL(target.getAttribute('href'), location.origin);
    event.preventDefault();
    if (url.origin === location.origin && !url.pathname.startsWith('/edit') && !url.pathname.startsWith('/api'))
      navigate(url.pathname + url.hash);
    // anywhere else (PubMed, an email) opens beside the Editor, never inside it
    else window.open(target.href, '_blank', 'noopener');
  });
}

/** Shows the page at a site address in the Editor. */
function navigate(page, { replace = false } = {}) {
  const url = new URL(page, location.origin);
  route = sitePage(url.pathname);
  if (!PAGES.includes(route)) route = '/';
  history[replace ? 'replaceState' : 'pushState'](null, '', editorOf(route) + url.hash);
  draw();
}
addEventListener('popstate', () => {
  route = pageOf(location.pathname);
  draw();
});

// ---------- the panel ----------

function openPanel(key) {
  flushFields({ closing: true });
  const page = pageOfKey(key);
  if (page && page !== route) navigate(page);
  const made = panelFor(key, ctx);
  if (!made) return closePanel();
  opened = key;
  panel.replaceChildren(
    h(
      'header',
      { class: 'panel__head' },
      h('h2', { class: 'panel__title', id: 'panel-title' }, made.title),
      h('button', { type: 'button', class: 'panel__close', 'aria-label': 'Close', onclick: closePanel }, '×'),
    ),
    h('div', { class: 'panel__body' }, made.body),
  );
  panel.hidden = false;
  document.documentElement.classList.add('has-panel');
  markSelected();
  // what is being changed stays in sight beside (or above) the panel
  requestAnimationFrame(() => {
    const selected = frame.contentDocument?.querySelector('.ed-selected');
    const box = selected?.getBoundingClientRect();
    if (box && (box.top < 0 || box.bottom > frame.clientHeight))
      selected.scrollIntoView({ block: box.height > frame.clientHeight ? 'start' : 'center', behavior: 'smooth' });
  });
  if (matchMedia('(pointer: fine)').matches)
    panel.querySelector('input:not([type=file]):not([type=checkbox]), textarea, select')?.focus();
}

function closePanel() {
  flushFields({ closing: true });
  opened = null;
  panel.hidden = true;
  panel.replaceChildren();
  document.documentElement.classList.remove('has-panel');
  markSelected();
}

function markSelected(doc = frame.contentDocument) {
  doc?.querySelectorAll('.ed-selected').forEach((el) => el.classList.remove('ed-selected'));
  if (opened) doc?.querySelectorAll(`[data-edit="${CSS.escape(opened)}"]`).forEach((el) => el.classList.add('ed-selected'));
}

addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && opened && !document.querySelector('dialog[open]')) closePanel();
});

// ---------- the bar ----------

/** What the bar says while the site goes live: that nothing can be changed until it is, and by when at the latest. */
function goingLive({ until }) {
  if (!until) return 'Going live… you can edit again once the site is updated, in a few minutes.';
  const by = new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `Going live… you can edit again once the site is updated, by ${by} at the latest.`;
}

/** What the bar says, for each place the Draft can stand (edit/draft.js status). */
const SAYS = {
  publishing: ({ publishing }) =>
    h(
      'span',
      { class: 'bar__status is-busy' },
      h('span', { class: 'spinner', 'aria-hidden': 'true' }),
      goingLive(publishing),
    ),
  error: ({ error }) => h('span', { class: 'bar__status is-error', role: 'alert' }, error.message),
  saving: () => h('span', { class: 'bar__status' }, 'Saving…'),
  failed: () =>
    h(
      'span',
      { class: 'bar__status is-error' },
      'Your last publish has not reached the site. The Actions tab on GitHub says why; your changes are safe.',
    ),
  // counted as what was changed, not as files: a new photo is one change to its member, not two files
  changes: (_, { changes }) => {
    const what = described(changes);
    return h(
      'span',
      { class: 'bar__status' },
      h(
        'span',
        { class: 'bar__what' },
        what.length
          ? [h('strong', {}, `${what.length} change${what.length === 1 ? '' : 's'} not live yet`), `: ${what.join(', ')}`]
          : h('strong', {}, 'Changes not live yet'),
      ),
    );
  },
  live: ({ lastPublish }) =>
    h(
      'span',
      { class: 'bar__status' },
      lastPublish
        ? `Everything is live. Published ${ago(lastPublish.at)}${lastPublish.by ? ` by ${lastPublish.by}` : ''}.`
        : 'Everything is live.',
    ),
};

/** What stops a Publish: the first problem with the Draft, in words. */
const problemLine = () => {
  const [first] = problems;
  return `${first.file}: ${first.field ? `${first.field} ` : ''}${first.message}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ''}`;
};

function showBar() {
  const status = draft.status();
  holdStill(status.kind === 'publishing');
  const blocked = problems.length > 0;
  bar.replaceChildren(
    h(
      'nav',
      { class: 'bar__pages', 'aria-label': 'Pages' },
      PAGES.map((page) =>
        h(
          'a',
          {
            href: editorOf(page),
            'aria-current': page === route ? 'page' : null,
            onclick: (e) => (e.preventDefault(), navigate(page)),
          },
          page === '/' ? 'Home' : page.slice(1, -1).replace(/^./, (c) => c.toUpperCase()),
        ),
      ),
    ),
    blocked
      ? h(
          'span',
          { class: 'bar__status is-error', role: 'alert' },
          h('strong', {}, 'Fix this before publishing: '),
          problemLine(),
        )
      : SAYS[status.kind](draft.state, status),
    h(
      'div',
      { class: 'bar__actions' },
      h('button', { type: 'button', class: 'button button--quiet', onclick: () => openPanel('site') }, 'Settings'),
      h(
        'a',
        { class: 'button button--quiet', href: new URL(route, SITE_URL).href, target: '_blank', rel: 'noopener' },
        'View site',
      ),
      status.canUndo && h('button', { type: 'button', class: 'button', onclick: undo }, 'Undo publish'),
      status.canDiscard && h('button', { type: 'button', class: 'button button--quiet', onclick: discard }, 'Discard'),
      h(
        'button',
        { type: 'button', class: 'button button--primary', onclick: publish, disabled: !status.canPublish || blocked },
        'Publish',
      ),
    ),
  );
  if (status.kind === 'publishing') watch();
}

/** While the site goes live the Editor holds still: nothing in the page or the panel takes a change. */
function holdStill(held) {
  document.documentElement.classList.toggle('is-held', held);
  panel.inert = held;
  const doc = frame.contentDocument;
  if (doc?.documentElement) doc.documentElement.inert = held;
}

/** While the site goes live, asks every few seconds whether it is. */
function watch() {
  if (checking) return;
  checking = (async () => {
    try {
      while (await new Promise((resolve) => setTimeout(resolve, 5000)).then(() => draft.check())) {}
      if (draft.state.failed)
        toast('The site could not be updated. The Actions tab on GitHub says why; your changes are safe.', { error: true });
      else toast('Your changes are live.');
    } catch (error) {
      toast(error.message, { error: true });
    } finally {
      checking = null;
      showBar();
    }
  })();
}

async function publish() {
  flushFields();
  // a picture uploaded but never shown (its change was held, or failed) goes no further than the Draft
  const unused = removeUnusedPictures(draft.changedPaths());
  if (unused(draft.state.files) !== draft.state.files) draft.change(unused);
  try {
    await draft.publish();
    toast('Publishing… the site updates in a few minutes.');
  } catch (error) {
    if (isApiError(error, ERROR.CLASH))
      toast(
        `${described(error.data.paths).join(', ')} also changed on GitHub while you were editing. Ask whoever looks after the website to look before you publish.`,
        { error: true },
      );
    else toast(error.message, { error: true });
  }
  showBar();
}

async function discard() {
  flushFields();
  const changes = described(draft.changedPaths());
  const ok = await confirm(
    'Throw away your changes?',
    `Everything not yet live goes: ${changes.join(', ')}. The site stays as it is.`,
    { yes: 'Throw away', danger: true },
  );
  if (!ok) return;
  try {
    closePanel();
    await draft.discard();
    toast('Your changes are gone; the Editor shows the site as it is.');
  } catch (error) {
    toast(error.message, { error: true });
  }
}

async function undo() {
  const ok = await confirm('Undo your last publish?', 'The site goes back to how it was before it, in a few minutes.', {
    yes: 'Undo publish',
  });
  if (!ok) return;
  try {
    await draft.undo();
  } catch (error) {
    toast(error.message, { error: true });
  }
  showBar();
}

// ---------- starting ----------

async function start() {
  try {
    await draft.load();
  } catch (error) {
    document.body.replaceChildren(
      h('p', { class: 'editor__failed' }, error.message || 'The Editor could not start. Reload the page to try again.'),
    );
    return;
  }
  document.documentElement.classList.add('is-ready');
  if (!PAGES.includes(route)) navigate('/', { replace: true });
  await draw();
}

start();
