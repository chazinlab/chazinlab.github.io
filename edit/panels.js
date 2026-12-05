// The Editor's panels: what can be changed about each piece of content, opened by clicking it on the page (its key,
// data-edit, lib/render/site.js) or from the bar. Each field makes its change (edit/changes.js) as it is typed into:
// the page shows it at once, and the Draft keeps it a moment later.
//
// A panel shows the Draft's files as they are (read through edit/changes.js), never the content as it was last read
// without a problem: what was just typed, even a setting the build would turn down, is what the panel shows.

import { FILES, KINDS, PICTURE_FOLDERS, editKey, itemFile, readEditKey, picturePath } from '../lib/content.js';
import { searchText } from '../lib/publications-model.js';
import * as change from './changes.js';
import { pictureUrl } from './assets.js';
import { ACCEPT, prepare } from './pictures.js';
import { button, confirm, debounce, field, h, sheet, toast } from './ui.js';

/**
 * @typedef {object} Context  What a panel works with.
 * @property {import('./draft.js').Draft} draft
 * @property {import('../lib/content.js').Content | null} content  the content last read without a problem: only its
 *   publication list is used here, as nothing in the Editor changes it
 * @property {(key: string) => void} open  opens another panel
 * @property {() => void} close  closes this one
 * @property {(key: string) => void} follow  the panel now shows what has this key (an alumnus renamed)
 */

const markdownHint = 'Blank lines start new paragraphs. *Italic*, **bold**, [a link](https://example.edu).';

/** Every field's change still waiting for typing to pause: made at once before a panel closes or the Draft is published. */
const waiting = new Set();

/** Makes every change still waiting on a field (see typed). With `closing`, the fields are gone after it. */
export function flushFields({ closing = false } = {}) {
  for (const save of waiting) save.flush();
  if (closing) waiting.clear();
}

/** Calls `save(value)` once typing pauses, and before the panel closes or the Draft is published. */
function onPause(save) {
  const later = debounce(save, 300);
  waiting.add(later);
  return later;
}

/** A field whose change is made once typing pauses (a whole value at a time, as fits a name or a bio). */
const typed = (label, value, makeChange, ctx, options = {}) =>
  field(label, value, { ...options, oninput: onPause((text) => ctx.draft.change(makeChange(text))) });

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

/** A small icon button. */
const icon = (symbol, label, onclick, { disabled = false, title } = {}) =>
  h('button', { type: 'button', class: 'icon', 'aria-label': label, title, disabled, onclick }, symbol);

/**
 * The buttons of the entry at `i` of a list of `count` kept in order: up, down, and remove. `move(by)` moves it,
 * `remove()` takes it out; with `cannotRemove`, removing is turned off and that says why.
 */
const listButtons = (name, i, count, { move, remove, cannotRemove }) =>
  h(
    'span',
    { class: 'list-buttons' },
    icon('↑', `Move ${name} up`, () => move(-1), { disabled: i === 0 }),
    icon('↓', `Move ${name} down`, () => move(1), { disabled: i === count - 1 }),
    icon('×', `Remove ${name}`, remove, { disabled: Boolean(cannotRemove), title: cannotRemove }),
  );

/** "Remove…" at the foot of a panel: asks first (`question`, `consequence`), then makes `removal` and closes the panel. */
const removeButton = (question, consequence, removal, ctx) =>
  button(
    'Remove…',
    async () => {
      if (!(await confirm(question, consequence, { yes: 'Remove', danger: true }))) return;
      ctx.draft.change(removal);
      ctx.close();
    },
    'danger',
  );

/**
 * A picture field: the picture as it is, and buttons to choose another (made ready in the browser, edit/pictures.js,
 * and saved into the Draft at once) or to have none. `set(path)` makes the change that shows the picture at `path`.
 * Without `removable`, there is no button for none; without `preview`, no picture is shown, only the button.
 * `chosen()`, when given, is called once a picture is in, instead of showing it here (to draw the panel again).
 */
function pictureField(
  label,
  { path, folder, stem, kind, hint, set, removable = true, preview: previewed = true, chosen },
  ctx,
) {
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
      if (chosen) return chosen();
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
    previewed && preview,
    h(
      'div',
      { class: 'field__buttons' },
      choose,
      path && removable && button('Remove', () => ctx.draft.change(set(null)), 'quiet'),
      input,
    ),
    status,
  );
}

/**
 * The papers chosen for something (featured papers, a project's key papers), in order, and a search of the
 * publication list to add more. `save(pmids)` makes the change.
 */
function paperPicker(chosen, save, ctx) {
  let list = [...chosen];
  const publications = ctx.content?.publications ?? [];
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
          listButtons('paper', i, list.length, {
            move: (by) => update(list.toSpliced(i, 1).toSpliced(i + by, 0, pmid)),
            remove: () => update(list.toSpliced(i, 1)),
          }),
        );
      }),
    );
    if (!list.length) shown.append(h('li', { class: 'papers__none' }, 'None chosen.'));
    find();
  }
  function find() {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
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
          h('button', { type: 'button', class: 'button button--small', onclick: () => update([...list, pub.id]) }, 'Add'),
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
  const yaml = change.yamlOf(ctx.draft.state.files, FILES.site) ?? {};
  const text = (key) => String(yaml[key] ?? '');
  return {
    title: 'Site settings',
    body: [
      typed('Lab name', text('name'), (v) => change.setSite('name', v), ctx, {
        hint: 'At the top of the home page and in every page’s title.',
      }),
      typed('Department', text('affiliation'), (v) => change.setSite('affiliation', v), ctx),
      typed('PI’s name in PubMed', text('piPubmedName'), (v) => change.setSite('piPubmedName', v), ctx, {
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
  // each change shows at once in the list, drawn again
  const make = (roleChange) => (ctx.draft.change(roleChange), ctx.open('roles'));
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
          const count = change.membersWithRole(files, role).length;
          const name = h('input', { type: 'text', value: role, 'aria-label': `Rename ${role}` });
          name.addEventListener('change', () => make(change.renameRole(role, name.value)));
          return h(
            'li',
            {},
            name,
            h('span', { class: 'roles__count' }, `${count} ${count === 1 ? 'member' : 'members'}`),
            listButtons(role, i, roles.length, {
              move: (by) => make(change.moveRole(role, by)),
              remove: () => make(change.removeRole(role)),
              cannotRemove: count > 0 && 'Members have this role',
            }),
          );
        }),
      ),
      h(
        'form',
        {
          class: 'inline-form',
          onsubmit: (e) => (e.preventDefault(), adding.value.trim() && make(change.addRole(adding.value))),
        },
        adding,
        h('button', { type: 'submit', class: 'button' }, 'Add role'),
      ),
    ],
  };
}

function memberPanel(id, ctx) {
  const file = itemFile('member', id);
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, file);
  if (!data) return null;
  const name = String(data.name ?? '');
  return {
    title: name || 'Member',
    body: [
      typed('Name', name, (v) => change.setMember(id, 'name', v), ctx, {
        hint: 'As it should appear, e.g. Jane Doe, Ph.D.',
      }),
      choice(
        'Role',
        data.role,
        change.rolesOf(files).map((role) => [role, role]),
        (role) => ctx.draft.change(change.setMember(id, 'role', role)),
      ),
      typed('Email', String(data.email ?? ''), (v) => change.setMember(id, 'email', v), ctx, {
        type: 'email',
        hint: 'Leave empty to show none.',
      }),
      pictureField(
        'Photo',
        {
          path: picturePath(file, data.photo),
          folder: PICTURE_FOLDERS.photos,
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
          const now = await askNow(name);
          if (now === null) return;
          ctx.draft.change(change.moveToAlumni(id, now));
          ctx.close();
          toast(`${name} is now among the alumni.`);
        }),
        removeButton(
          `Remove ${name}?`,
          'Their card, bio and photo go. To keep them listed as a former member, use Move to alumni instead.',
          change.removeMember(id),
          ctx,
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

/** Whether an alumnus of that name is listed. */
const isAlumnus = (files, name) => change.alumniOf(files).some((alum) => alum.name === name);

function alumnusPanel(name, ctx) {
  const entry = change.alumniOf(ctx.draft.state.files).find((alum) => alum.name === name);
  if (!entry) return null;
  // a name is how an alumnus is found: the panel follows a rename, so the next change finds them by their new one
  let current = name;
  return {
    title: name,
    body: [
      field('Name', name, {
        oninput: onPause((value) => {
          const renamed = value.trim();
          if (!renamed || renamed === current) return;
          if (isAlumnus(ctx.draft.state.files, renamed))
            return void toast(`${renamed} is already among the alumni.`, { error: true });
          ctx.draft.change(change.setAlumnus(current, { name: renamed }));
          current = renamed;
          ctx.follow(editKey('alumnus', current));
        }),
      }),
      typed('Where they are now', entry.now ?? '', (v) => change.setAlumnus(current, { now: v }), ctx, {
        hint: 'Leave empty if the lab doesn’t know.',
      }),
      checkbox('In memoriam (shown instead of where they are now)', Boolean(entry.inMemoriam), (on) =>
        ctx.draft.change(change.setAlumnus(current, { inMemoriam: on })),
      ),
      actions(
        button(
          'Remove…',
          async () => {
            const question = `Remove ${current} from the alumni?`;
            if (
              !(await confirm(question, 'They will no longer be listed on the People page.', {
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
  const file = itemFile('theme', id);
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, file);
  if (!data) return null;
  const name = String(data.name ?? '');
  const hasProjects = change.ordered(files, 'project', (item) => item.data.theme === id).length > 0;
  return {
    title: name || 'Theme',
    body: [
      typed('Name', name, (v) => change.setThemeName(id, v), ctx),
      typed('Summary', change.bodyOf(files, file), (v) => change.setThemeSummary(id, v), ctx, {
        rows: 6,
        hint: `On the home page and at the top of the theme on the Research page. ${markdownHint}`,
      }),
      mover('theme', (by) => ctx.draft.change(change.moveTheme(id, by))),
      actions(
        button('Add a project', () => addProject(id, ctx)),
        !hasProjects &&
          removeButton(
            `Remove ${name}?`,
            'The theme and its summary go from the Home and Research pages.',
            change.removeTheme(id),
            ctx,
          ),
      ),
      hasProjects &&
        h(
          'p',
          { class: 'field__hint' },
          'A theme can be removed once it has no projects: move them to another theme or remove them first.',
        ),
    ],
  };
}

function projectPanel(id, ctx) {
  const file = itemFile('project', id);
  const files = ctx.draft.state.files;
  const data = change.settingsOf(files, file);
  if (!data) return null;
  const title = String(data.title ?? '');
  const themes = change.ordered(files, 'theme').map((theme) => [theme.id, String(theme.data.name ?? theme.id)]);
  return {
    title: title || 'Project',
    body: [
      typed('Title', title, (v) => change.setProject(id, 'title', v), ctx),
      choice('Theme', data.theme, themes, (theme) => ctx.draft.change(change.setProjectTheme(id, theme))),
      pictureField(
        'Figure',
        {
          path: picturePath(file, data.figure),
          folder: PICTURE_FOLDERS.figures,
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
        removeButton(
          `Remove ${title}?`,
          'The project, its figure and its description go from the Research page.',
          change.removeProject(id),
          ctx,
        ),
      ),
    ],
  };
}

/** The home page's three panels, by the part of it clicked (home:mission, home:gallery, home:featured). */
const homePanels = {
  mission: (ctx) => ({
    title: 'Mission',
    body: [
      typed('Mission', change.bodyOf(ctx.draft.state.files, FILES.home), change.setMission, ctx, {
        rows: 6,
        hint: `The sentence under the lab’s name on the home page. ${markdownHint}`,
      }),
    ],
  }),

  gallery(ctx) {
    const slides = change.slidesOf(ctx.draft.state.files);
    // a change to the list of slides draws the panel again; a caption still being typed is saved first, so it is
    // saved to its own slide before they move
    const make = (slidesChange) => {
      flushFields();
      ctx.draft.change(slidesChange);
      ctx.open('home:gallery');
    };
    return {
      title: 'Home page gallery',
      body: [
        h(
          'p',
          { class: 'field__hint' },
          'The pictures at the top of the home page, shown one at a time in this order, each for a few seconds.',
        ),
        h(
          'ol',
          { class: 'slides' },
          slides.map((slide, i) =>
            h(
              'li',
              { class: 'slides__slide' },
              h(
                'div',
                { class: 'slides__head' },
                h('h3', {}, `Slide ${i + 1}`),
                listButtons(`slide ${i + 1}`, i, slides.length, {
                  move: (by) => make(change.moveSlide(i, by)),
                  remove: () => make(change.removeSlide(i)),
                }),
              ),
              pictureField(
                'Picture',
                {
                  path: picturePath(FILES.home, slide.image),
                  folder: PICTURE_FOLDERS.pages,
                  stem: 'home-slide',
                  kind: 'figure',
                  removable: false,
                  set: (path) => change.setSlidePicture(i, path),
                },
                ctx,
              ),
              typed('Caption', slide.caption, (text) => change.setSlideCaption(i, text), ctx, {
                hint: 'Describes the picture; also read aloud by screen readers.',
              }),
            ),
          ),
        ),
        pictureField(
          'Add a slide',
          {
            path: null,
            folder: PICTURE_FOLDERS.pages,
            stem: 'home-slide',
            kind: 'figure',
            hint: 'Choose its picture, then write its caption.',
            preview: false,
            set: change.addSlide,
            chosen: () => ctx.open('home:gallery'),
          },
          ctx,
        ),
      ],
    };
  },

  featured(ctx) {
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
  },
};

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

/** Asks for a name; resolves to it, or null when not asked to go on. */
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

/** The role a new member most likely has: the one most members have now (of two as common, the later one). */
function likelyRole(files, roles) {
  let best = roles.at(-1);
  for (const role of roles) {
    if (change.membersWithRole(files, role).length >= change.membersWithRole(files, best).length) best = role;
  }
  return best;
}

export async function addMember(ctx) {
  const files = ctx.draft.state.files;
  const roles = change.rolesOf(files);
  const likely = likelyRole(files, roles);
  const role = h(
    'select',
    {},
    roles.map((r) => h('option', { value: r, selected: r === likely }, r)),
  );
  const name = await ask('Add a member', 'Name', {
    placeholder: 'e.g. Jane Doe',
    extra: h('div', { class: 'field' }, h('label', { class: 'field__label' }, 'Role'), role),
  });
  if (!name) return;
  const id = change.newId(ctx.draft.state.files, KINDS.member.folder, name);
  ctx.draft.change(change.addMember(id, { name, role: role.value }));
  ctx.open(editKey('member', id));
}

export async function addAlumnus(ctx) {
  const name = await ask('Add a former member', 'Name', { placeholder: 'e.g. Jane Doe' });
  if (!name) return;
  // a name already listed opens that person, rather than adding them twice
  if (!isAlumnus(ctx.draft.state.files, name)) ctx.draft.change(change.addAlumnus({ name, now: '' }));
  ctx.open(editKey('alumnus', name));
}

export async function addTheme(ctx) {
  const name = await ask('Add a research theme', 'Name', { placeholder: 'e.g. Metal Homeostasis' });
  if (!name) return;
  const id = change.newId(ctx.draft.state.files, KINDS.theme.folder, name);
  ctx.draft.change(change.addTheme(id, name));
  ctx.open(editKey('theme', id));
}

export async function addProject(theme, ctx) {
  const title = await ask('Add a project', 'Title', { placeholder: 'e.g. Structure of the RPA–DNA complex' });
  if (!title) return;
  const id = change.newId(ctx.draft.state.files, KINDS.project.folder, `${theme}-${title}`);
  ctx.draft.change(change.addProject(id, { theme, title }));
  ctx.open(editKey('project', id));
}

/** Each kind's panel, from the id in its key (lib/content.js KINDS). */
const PANELS = {
  site: (id, ctx) => sitePanel(ctx),
  roles: (id, ctx) => rolesPanel(ctx),
  member: memberPanel,
  alumnus: alumnusPanel,
  theme: themePanel,
  project: projectPanel,
  home: (id, ctx) => homePanels[id]?.(ctx) ?? null,
  contact: (id, ctx) => contactPanel(ctx),
};

/** The panel for a piece of content's key (data-edit), or null when it is no longer there. */
export function panelFor(key, ctx) {
  const { kind, id } = readEditKey(key);
  return Object.hasOwn(PANELS, kind) ? PANELS[kind](id, ctx) : null;
}

/** The title of the panel for `key`, as the Draft is now: a member's or theme's name, a project's title. */
export function titleFor(key, ctx) {
  const { kind, id } = readEditKey(key);
  const { title } = KINDS[kind] ?? {};
  if (kind === 'alumnus') return id;
  if (!title) return null;
  const value = change.settingsOf(ctx.draft.state.files, itemFile(kind, id))?.[title];
  return value ? String(value) : null;
}

/** The page of the site a piece of content is shown on, for opening its panel from another page. */
export const pageOfKey = (key) => KINDS[readEditKey(key).kind]?.page ?? null;
