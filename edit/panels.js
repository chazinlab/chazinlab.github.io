// The Editor's panels: what can be changed about each piece of content, opened by clicking it on the page (its key,
// data-edit, lib/render/site.js) or from the bar. Each field makes its change (edit/changes.js) as it is typed into:
// the page shows it at once, and the Draft keeps it a moment later.

import { FILES, FOLDERS, isItemFile } from '../lib/content.js';
import { searchText } from '../lib/publications-model.js';
import * as change from './changes.js';
import { pictureUrl } from './assets.js';
import { ACCEPT, prepare } from './pictures.js';
import { button, confirm, debounce, field, h, sheet, toast } from './ui.js';

/**
 * @typedef {object} Context  What a panel works with.
 * @property {import('./draft.js').Draft} draft
 * @property {(key: string) => void} open  opens another panel
 * @property {() => void} close  closes this one
 * @property {(path: string) => void} navigate  shows another page of the site
 */

const markdownHint = 'Blank lines start new paragraphs. *Italic*, **bold**, [a link](https://example.edu).';

/** Every field's change still waiting for typing to pause: made at once before a panel closes or the Draft is published. */
const waiting = new Set();

/** Makes every change still waiting on a field (see typed). With `closing`, the fields are gone after it. */
export function flushFields({ closing = false } = {}) {
  for (const save of waiting) save.flush();
  if (closing) waiting.clear();
}

/** A field whose change is made once typing pauses (a whole value at a time, as fits a name or a bio). */
function typed(label, value, makeChange, ctx, options = {}) {
  const save = debounce((text) => ctx.draft.change(makeChange(text)), 300);
  waiting.add(save);
  return field(label, value, { ...options, oninput: save });
}

/** A labelled choice from `options` ([value, label] pairs). */
function choice(label, value, options, onchange) {
  const id = `field-${Math.random().toString(36).slice(2)}`;
  return h(
    'div',
    { class: 'field' },
    h('label', { class: 'field__label', for: id }, label),
    h(
      'select',
      { id, onchange: (e) => onchange(e.target.value) },
      options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)),
    ),
  );
}

function checkbox(label, checked, onchange) {
  return h(
    'label',
    { class: 'check' },
    h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }),
    h('span', {}, label),
  );
}

/** A heading inside a panel, with a line of explanation. */
const section = (title, hint) =>
  h('div', { class: 'panel__section' }, h('h3', {}, title), hint && h('p', { class: 'field__hint' }, hint));

/** A row of buttons at the foot of a panel. */
const actions = (...buttons) => h('div', { class: 'panel__actions' }, ...buttons);

/**
 * A picture field: the picture as it is, and buttons to choose another (made ready in the browser, edit/pictures.js,
 * and saved into the Draft at once) or to have none. `set(path)` makes the change that shows the picture at `path`.
 */
function pictureField(label, { path, folder, stem, kind, hint, set }, ctx) {
  const input = h('input', { type: 'file', accept: ACCEPT, hidden: true });
  const status = h('p', { class: 'field__hint', role: 'status' }, hint ?? '');
  const preview = h(
    'div',
    { class: `picture picture--${kind}` },
    path ? h('img', { src: pictureUrl(ctx.draft.state.files, path), alt: '' }) : h('span', {}, 'No picture'),
  );
  const choose = button(path ? 'Choose another…' : 'Choose a picture…', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    choose.disabled = true;
    status.textContent = `Getting ${file.name} ready…`;
    try {
      const ready = await prepare(file, kind);
      status.textContent = 'Uploading…';
      const saved = await ctx.draft.upload(ready.blob, `${folder}${change.fileNameOf(stem)}.${ready.extension}`);
      ctx.draft.change((files) => set(saved.path)(change.addPicture(saved.path, saved.sha)(files)));
      preview.replaceChildren(h('img', { src: pictureUrl(ctx.draft.state.files, saved.path), alt: '' }));
      status.textContent = hint ?? '';
      choose.textContent = 'Choose another…';
    } catch (error) {
      status.textContent = hint ?? '';
      toast(error.message, { error: true });
    } finally {
      choose.disabled = false;
      input.value = '';
    }
  });
  return h(
    'div',
    { class: 'field' },
    h('span', { class: 'field__label' }, label),
    preview,
    h(
      'div',
      { class: 'field__buttons' },
      choose,
      path && button('Remove', () => ctx.draft.change(set(null)), 'quiet'),
      input,
    ),
    status,
  );
}

/**
 * The papers chosen for something (featured papers, a project's key papers), in order, and a search of the
 * publication list to add more. `save(pmids)` makes the change.
 */
function paperPicker(chosen, save, ctx, { limit } = {}) {
  let list = [...chosen];
  const publications = ctx.content.publications;
  const byId = new Map(publications.map((pub) => [pub.id, pub]));
  const shown = h('ol', { class: 'papers' });
  const results = h('ul', { class: 'papers papers--found' });
  const search = h('input', {
    type: 'search',
    placeholder: 'Search by title, author, year or PMID',
    'aria-label': 'Search publications',
  });
  const cite = (pub) =>
    h(
      'span',
      { class: 'papers__cite' },
      h('span', { class: 'papers__title' }, pub.title),
      h(
        'span',
        { class: 'papers__meta' },
        `${pub.authors[0] ?? ''}${pub.authors.length > 1 ? ' et al.' : ''} · ${pub.journal} · ${pub.date.slice(0, 4)}`,
      ),
    );

  function update(next) {
    list = next;
    save(list);
    draw();
  }
  function draw() {
    shown.replaceChildren(
      ...list.map((pmid, i) => {
        const pub = byId.get(pmid);
        return h(
          'li',
          {},
          pub ? cite(pub) : h('span', { class: 'papers__cite' }, `PMID ${pmid} (not in the publication list)`),
          h(
            'span',
            { class: 'papers__buttons' },
            h(
              'button',
              {
                type: 'button',
                class: 'icon',
                'aria-label': 'Move up',
                disabled: i === 0,
                onclick: () => update(list.toSpliced(i, 1).toSpliced(i - 1, 0, pmid)),
              },
              '↑',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'icon',
                'aria-label': 'Move down',
                disabled: i === list.length - 1,
                onclick: () => update(list.toSpliced(i, 1).toSpliced(i + 1, 0, pmid)),
              },
              '↓',
            ),
            h(
              'button',
              { type: 'button', class: 'icon', 'aria-label': 'Remove', onclick: () => update(list.toSpliced(i, 1)) },
              '×',
            ),
          ),
        );
      }),
    );
    if (!list.length) shown.append(h('li', { class: 'papers__none' }, 'None chosen.'));
    find();
  }
  function find() {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const full = limit && list.length >= limit;
    const found = words.length
      ? publications
          .filter((pub) => !list.includes(pub.id) && words.every((word) => searchText(pub).includes(word)))
          .slice(0, 12)
      : [];
    results.replaceChildren(
      ...found.map((pub) =>
        h(
          'li',
          {},
          cite(pub),
          h(
            'button',
            { type: 'button', class: 'button button--small', disabled: full, onclick: () => update([...list, pub.id]) },
            'Add',
          ),
        ),
      ),
    );
    if (words.length && !found.length) results.append(h('li', { class: 'papers__none' }, 'No publication matches.'));
  }
  search.addEventListener('input', find);
  draw();
  return h('div', { class: 'field' }, shown, search, results);
}

/** Up and down buttons for an item kept in order. */
const mover = (label, move) =>
  h(
    'div',
    { class: 'field__buttons' },
    button(`Move ${label} up`, () => move(-1), 'quiet'),
    button(`Move ${label} down`, () => move(1), 'quiet'),
  );

// ---------- the panels ----------

function sitePanel(ctx) {
  const { site } = ctx.content;
  return {
    title: 'Site settings',
    body: [
      typed('Lab name', site.name, (v) => change.setSite('name', v), ctx, {
        hint: 'At the top of the home page and in every page’s title.',
      }),
      typed('Department', site.affiliation, (v) => change.setSite('affiliation', v), ctx),
      typed('PI’s name in PubMed', site.piPubmedName, (v) => change.setSite('piPubmedName', v), ctx, {
        hint: 'As PubMed writes it, e.g. Chazin WJ. It is shown in bold in citations, and the publication list is every paper with this author (refreshed monthly).',
      }),
      actions(button('Roles and their order…', () => ctx.open('roles'))),
      h(
        'p',
        { class: 'field__hint panel__who' },
        `Signed in to GitHub as ${ctx.draft.state.editor?.name ?? 'you'}. `,
        h('a', { href: '/auth/signout' }, 'Sign out'),
      ),
    ],
  };
}

function rolesPanel(ctx) {
  const files = ctx.draft.state.files;
  const roles = change.rolesOf(files);
  const holders = (role) =>
    Object.keys(files).filter((path) => isItemFile(path, FOLDERS.members) && change.settingsOf(files, path)?.role === role)
      .length;
  const redraw = () => ctx.open('roles');
  const adding = h('input', { type: 'text', placeholder: 'A new role', 'aria-label': 'A new role' });
  return {
    title: 'Roles',
    body: [
      h(
        'p',
        { class: 'field__hint' },
        'The People page shows members by role, in this order, top to bottom; people with the same role by last name.',
      ),
      h(
        'ol',
        { class: 'roles' },
        roles.map((role, i) => {
          const count = holders(role);
          const name = h('input', { type: 'text', value: role, 'aria-label': `Rename ${role}` });
          name.addEventListener('change', () => {
            ctx.draft.change(change.renameRole(role, name.value));
            redraw();
          });
          return h(
            'li',
            {},
            name,
            h('span', { class: 'roles__count' }, `${count} ${count === 1 ? 'member' : 'members'}`),
            h(
              'span',
              { class: 'papers__buttons' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'icon',
                  'aria-label': `Move ${role} up`,
                  disabled: i === 0,
                  onclick: () => (ctx.draft.change(change.moveRole(role, -1)), redraw()),
                },
                '↑',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'icon',
                  'aria-label': `Move ${role} down`,
                  disabled: i === roles.length - 1,
                  onclick: () => (ctx.draft.change(change.moveRole(role, 1)), redraw()),
                },
                '↓',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'icon',
                  'aria-label': `Remove ${role}`,
                  title: count ? 'Members have this role' : '',
                  disabled: count > 0,
                  onclick: () => (ctx.draft.change(change.removeRole(role)), redraw()),
                },
                '×',
              ),
            ),
          );
        }),
      ),
      h(
        'form',
        {
          class: 'inline-form',
          onsubmit: (e) => (
            e.preventDefault(),
            adding.value.trim() && (ctx.draft.change(change.addRole(adding.value)), redraw())
          ),
        },
        adding,
        h('button', { type: 'submit', class: 'button' }, 'Add role'),
      ),
    ],
  };
}

function memberPanel(id, ctx) {
  const file = `${FOLDERS.members}${id}.md`;
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, file);
  if (!data) return null;
  const roles = change.rolesOf(files);
  return {
    title: String(data.name ?? 'Member'),
    body: [
      typed('Name', String(data.name ?? ''), (v) => change.setMember(id, 'name', v), ctx, {
        hint: 'As it should appear, e.g. Jane Doe, Ph.D.',
      }),
      choice(
        'Role',
        data.role,
        roles.map((role) => [role, role]),
        (role) => ctx.draft.change(change.setMember(id, 'role', role)),
      ),
      typed('Email', String(data.email ?? ''), (v) => change.setMember(id, 'email', v), ctx, {
        type: 'email',
        hint: 'Leave empty to show none.',
      }),
      pictureField(
        'Photo',
        {
          path: change.picturePath(file, data.photo),
          folder: `${FOLDERS.members}photos/`,
          stem: id,
          kind: 'headshot',
          hint: 'An upright head-and-shoulders photo. It is shown 4 × 5, cut from the top.',
          set: (path) => change.setPhoto(id, path),
        },
        ctx,
      ),
      typed('Bio', change.bodyOf(files, file), (v) => change.setBio(id, v), ctx, { rows: 8, hint: markdownHint }),
      actions(
        button('Move to alumni…', async () => {
          const now = await askNow(String(data.name ?? ''));
          if (now === null) return;
          ctx.draft.change(change.moveToAlumni(id, now));
          ctx.close();
          toast(`${data.name} is now among the alumni.`);
        }),
        button(
          'Remove…',
          async () => {
            if (
              !(await confirm(
                `Remove ${data.name}?`,
                'Their card, bio and photo go. To keep them listed as a former member, use Move to alumni instead.',
                { yes: 'Remove', danger: true },
              ))
            )
              return;
            ctx.draft.change(change.removeMember(id));
            ctx.close();
          },
          'danger',
        ),
      ),
    ],
  };
}

/** Asks where someone is now, for the alumni list; resolves to it ('' for unknown), or null when not asked to go on. */
function askNow(name) {
  return new Promise((resolve) => {
    let answer = null;
    const now = h('input', { type: 'text', placeholder: 'e.g. Assistant Professor, University of Somewhere' });
    const s = sheet(
      `Move ${name} to alumni`,
      [
        h(
          'p',
          { class: 'sheet__text' },
          'Their card leaves the People page, and they are listed among the alumni. Where are they now? Leave it empty if you don’t know.',
        ),
        h('div', { class: 'field' }, now),
      ],
      {
        actions: [
          { label: 'Cancel', onclick: () => s.close() },
          { label: 'Move to alumni', kind: 'primary', onclick: () => ((answer = now.value), s.close()) },
        ],
        onclose: () => resolve(answer),
      },
    );
  });
}

function alumnusPanel(name, ctx) {
  const entry = change.alumniOf(ctx.draft.state.files).find((alum) => alum.name === name);
  if (!entry) return null;
  // the panel follows a rename, so a second change finds them by their new name
  let current = name;
  const nowField = typed('Where they are now', entry.now ?? '', (v) => change.setAlumnus(current, { now: v }), ctx, {
    hint: 'Leave empty if the lab doesn’t know.',
  });
  return {
    title: name,
    body: [
      field('Name', name, {
        oninput: (() => {
          const save = debounce((value) => {
            if (!value.trim()) return;
            ctx.draft.change(change.setAlumnus(current, { name: value }));
            current = value.trim();
          }, 300);
          waiting.add(save);
          return save;
        })(),
      }),
      nowField,
      checkbox('In memoriam (shown instead of where they are now)', Boolean(entry.inMemoriam), (on) =>
        ctx.draft.change(change.setAlumnus(current, { inMemoriam: on })),
      ),
      actions(
        button(
          'Remove…',
          async () => {
            if (
              !(await confirm(`Remove ${current} from the alumni?`, 'They will no longer be listed on the People page.', {
                yes: 'Remove',
                danger: true,
              }))
            )
              return;
            ctx.draft.change(change.removeAlumnus(current));
            ctx.close();
          },
          'danger',
        ),
      ),
    ],
  };
}

function themePanel(id, ctx) {
  const file = `${FOLDERS.themes}${id}.md`;
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, file);
  if (!data) return null;
  const projects = ctx.content.projects.filter((project) => project.theme === id);
  return {
    title: String(data.name ?? 'Theme'),
    body: [
      typed('Name', String(data.name ?? ''), (v) => change.setThemeName(id, v), ctx),
      typed('Summary', change.bodyOf(files, file), (v) => change.setThemeSummary(id, v), ctx, {
        rows: 6,
        hint: `On the home page and at the top of the theme on the Research page. ${markdownHint}`,
      }),
      mover('theme', (by) => ctx.draft.change(change.moveTheme(id, by))),
      actions(
        button('Add a project', () => addProject(id, ctx)),
        button(
          'Remove…',
          async () => {
            if (
              !(await confirm(`Remove ${data.name}?`, 'The theme and its summary go from the Home and Research pages.', {
                yes: 'Remove',
                danger: true,
              }))
            )
              return;
            ctx.draft.change(change.removeTheme(id));
            ctx.close();
          },
          'danger',
        ),
      ),
      projects.length > 0 &&
        h(
          'p',
          { class: 'field__hint' },
          'A theme can be removed once it has no projects: move them to another theme or remove them first.',
        ),
    ],
  };
}

function projectPanel(id, ctx) {
  const file = `${FOLDERS.projects}${id}.md`;
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, file);
  if (!data) return null;
  const themes = ctx.content.themes.toSorted((a, b) => a.order - b.order).map((theme) => [theme.id, theme.name]);
  return {
    title: String(data.title ?? 'Project'),
    body: [
      typed('Title', String(data.title ?? ''), (v) => change.setProject(id, 'title', v), ctx),
      choice('Theme', data.theme, themes, (theme) => ctx.draft.change(change.setProjectTheme(id, theme))),
      pictureField(
        'Figure',
        {
          path: change.picturePath(file, data.figure),
          folder: `${FOLDERS.projects}figures/`,
          stem: `${id}-figure`,
          kind: 'figure',
          set: (path) => change.setProjectFigure(id, path),
        },
        ctx,
      ),
      typed('Caption', String(data.caption ?? ''), (v) => change.setProject(id, 'caption', v), ctx, {
        hint: 'Describes the figure; also read aloud by screen readers.',
      }),
      typed('Description', change.bodyOf(files, file), (v) => change.setProjectBody(id, v), ctx, {
        rows: 8,
        hint: markdownHint,
      }),
      section('Key papers', '2–3 publications that represent this project, in the order shown.'),
      paperPicker((data.keyPapers ?? []).map(String), (pmids) => ctx.draft.change(change.setKeyPapers(id, pmids)), ctx),
      mover('project', (by) => ctx.draft.change(change.moveProject(id, by))),
      actions(
        button(
          'Remove…',
          async () => {
            if (
              !(await confirm(
                `Remove ${data.title}?`,
                'The project, its figure and its description go from the Research page.',
                { yes: 'Remove', danger: true },
              ))
            )
              return;
            ctx.draft.change(change.removeProject(id));
            ctx.close();
          },
          'danger',
        ),
      ),
    ],
  };
}

function missionPanel(ctx) {
  return {
    title: 'Mission',
    body: [
      typed('Mission', change.bodyOf(ctx.draft.state.files, FILES.home), change.setMission, ctx, {
        rows: 6,
        hint: `The sentence under the lab’s name on the home page. ${markdownHint}`,
      }),
    ],
  };
}

function homeFigurePanel(ctx) {
  const data = change.settingsOf(ctx.draft.state.files, FILES.home) ?? {};
  return {
    title: 'Home page figure',
    body: [
      pictureField(
        'Figure',
        {
          path: change.picturePath(FILES.home, data.figure),
          folder: 'content/pages/',
          stem: 'home-figure',
          kind: 'figure',
          hint: 'The large picture on the home page: a lab photo or a figure.',
          set: change.setHomeFigure,
        },
        ctx,
      ),
      typed('Caption', String(data.caption ?? ''), change.setHomeCaption, ctx, {
        hint: 'Describes the picture; also read aloud by screen readers.',
      }),
    ],
  };
}

function featuredPanel(ctx) {
  const data = change.settingsOf(ctx.draft.state.files, FILES.home) ?? {};
  return {
    title: 'Featured publications',
    body: [
      h(
        'p',
        { class: 'field__hint' },
        'The papers the home page shows, in this order. With none chosen, it shows the five most recent.',
      ),
      paperPicker((data.featuredPapers ?? []).map(String), (pmids) => ctx.draft.change(change.setFeatured(pmids)), ctx),
    ],
  };
}

function contactPanel(ctx) {
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, FILES.contact) ?? {};
  return {
    title: 'Contact details',
    body: [
      typed('Name', String(data.name ?? ''), (v) => change.setContact('name', v), ctx, {
        hint: 'Who to contact. Leave empty to show the address alone.',
      }),
      typed('Email', String(data.email ?? ''), (v) => change.setContact('email', v), ctx, { type: 'email' }),
      typed('Phone', String(data.phone ?? ''), (v) => change.setContact('phone', v), ctx, {
        hint: 'As it should be shown, e.g. (615) 936-2210. Leave empty to hide it.',
      }),
      typed('Address', (data.address ?? []).join('\n'), (v) => change.setContact('address', v.split('\n')), ctx, {
        rows: 4,
        hint: 'One line of the address per line. It is also in the footer of every page.',
      }),
      typed('Directions link', String(data.directionsUrl ?? ''), (v) => change.setContact('directionsUrl', v), ctx, {
        type: 'url',
        hint: 'A Google Maps or Apple Maps link. Leave empty to hide Directions.',
      }),
      typed('Joining the lab', change.bodyOf(files, FILES.contact), change.setJoining, ctx, {
        rows: 12,
        hint: `Use ### for a heading, e.g. ### Graduate Students. ${markdownHint}`,
      }),
    ],
  };
}

// ---------- adding ----------

/** Asks for a name, then adds the item and opens its panel. */
function ask(title, label, { placeholder, extra } = {}) {
  return new Promise((resolve) => {
    let answer = null;
    const input = h('input', { type: 'text', placeholder });
    const s = sheet(title, [h('div', { class: 'field' }, h('label', { class: 'field__label' }, label), input), extra], {
      actions: [
        { label: 'Cancel', onclick: () => s.close() },
        { label: 'Add', kind: 'primary', onclick: () => ((answer = input.value.trim() || null), s.close()) },
      ],
      onclose: () => resolve(answer),
    });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && ((answer = input.value.trim() || null), s.close()));
  });
}

export async function addMember(ctx) {
  const roles = change.rolesOf(ctx.draft.state.files);
  const role = h(
    'select',
    {},
    roles.map((r) => h('option', { value: r, selected: r === 'Graduate Student' }, r)),
  );
  const name = await ask('Add a member', 'Name', {
    placeholder: 'e.g. Jane Doe',
    extra: h('div', { class: 'field' }, h('label', { class: 'field__label' }, 'Role'), role),
  });
  if (!name) return;
  const id = change.newId(ctx.draft.state.files, FOLDERS.members, name);
  ctx.draft.change(change.addMember(id, { name, role: role.value }));
  ctx.open(`member:${id}`);
}

export async function addAlumnus(ctx) {
  const name = await ask('Add a former member', 'Name', { placeholder: 'e.g. Jane Doe' });
  if (!name) return;
  ctx.draft.change(change.addAlumnus({ name, now: '' }));
  ctx.open(`alumnus:${name}`);
}

export async function addTheme(ctx) {
  const name = await ask('Add a research theme', 'Name', { placeholder: 'e.g. Metal Homeostasis' });
  if (!name) return;
  const id = change.newId(ctx.draft.state.files, FOLDERS.themes, name);
  ctx.draft.change(change.addTheme(id, name));
  ctx.open(`theme:${id}`);
}

export async function addProject(theme, ctx) {
  const title = await ask('Add a project', 'Title', { placeholder: 'e.g. Structure of the RPA–DNA complex' });
  if (!title) return;
  const id = change.newId(ctx.draft.state.files, FOLDERS.projects, `${theme}-${title}`);
  ctx.draft.change(change.addProject(id, { theme, title }));
  ctx.open(`project:${id}`);
}

/** The panel for a piece of content's key (data-edit), or null when it is no longer there. */
export function panelFor(key, ctx) {
  const [kind, ...rest] = key.split(':');
  const id = rest.join(':');
  switch (kind) {
    case 'site':
      return sitePanel(ctx);
    case 'roles':
      return rolesPanel(ctx);
    case 'member':
      return memberPanel(id, ctx);
    case 'alumnus':
      return alumnusPanel(id, ctx);
    case 'theme':
      return themePanel(id, ctx);
    case 'project':
      return projectPanel(id, ctx);
    case 'home':
      return id === 'mission' ? missionPanel(ctx) : id === 'figure' ? homeFigurePanel(ctx) : featuredPanel(ctx);
    case 'contact':
      return contactPanel(ctx);
    default:
      return null;
  }
}

/** The title of the panel for `key`, as the Draft is now: a member's or theme's name, a project's title. */
export function titleFor(key, ctx) {
  const [kind, ...rest] = key.split(':');
  const id = rest.join(':');
  const folder = { member: FOLDERS.members, theme: FOLDERS.themes, project: FOLDERS.projects }[kind];
  if (!folder) return null;
  const data = change.settingsOf(ctx.draft.state.files, `${folder}${id}.md`);
  const title = data?.[kind === 'project' ? 'title' : 'name'];
  return title ? String(title) : null;
}

/** The page of the site a piece of content is shown on, for opening its panel from another page. */
export function pageOfKey(key) {
  const kind = key.split(':')[0];
  return (
    {
      member: '/people/',
      alumnus: '/people/',
      roles: '/people/',
      project: '/research/',
      theme: '/research/',
      contact: '/contact/',
    }[kind] ?? null
  );
}
