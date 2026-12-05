/**
 * What can be done in the Editor, as changes to the content's files: each a pure function from the files to the files
 * after it. `files` holds every file under content/ by its path: a text file as its text, a picture as { sha } (its
 * blob in the repository). A missing file is one that is not there.
 *
 * The Editor keeps the changes made and not yet saved, and makes them again on newer files when someone else saved
 * first (edit/draft.js), so each must make sense on files it was not made on: a change to a member who is no longer
 * there changes nothing. Files are written through lib/front-matter.js, so a change shows in git as what was edited,
 * with every comment and the rest of the file as it was.
 */
import { isMap, parse as parseYaml } from 'yaml';
import {
  FILES,
  FOLDERS,
  KINDS,
  idOf,
  isItemFile,
  itemFile,
  kindOfFile,
  pictureSettingsOf,
  picturePath,
} from '../lib/content.js';
import {
  editMarkdown,
  editYaml,
  readFrontMatter,
  setSetting,
  splitFrontMatter,
  writeMarkdown,
} from '../lib/front-matter.js';

/** @typedef {Record<string, string | { sha: string }>} Files */

/** Whether a file of `files` is a picture (held as its blob), not text. */
export const isPicture = (value) => typeof value === 'object' && value !== null && typeof value.sha === 'string';

/** `files` with `path` set to `value`, or removed when `value` is undefined. */
function withFile(files, path, value) {
  const next = { ...files };
  if (value === undefined) delete next[path];
  else next[path] = value;
  return next;
}

/** Changes the Markdown file at `path` (lib/front-matter.js editMarkdown); nothing when it is not there. */
const markdown = (path, changes) => (files) =>
  typeof files[path] === 'string' ? withFile(files, path, editMarkdown(files[path], changes)) : files;

/** Changes the YAML file at `path` with `change(doc)`; nothing when it is not there. */
const yaml = (path, change) => (files) =>
  typeof files[path] === 'string' ? withFile(files, path, editYaml(files[path], change)) : files;

/** A setting's value as the Editor writes it: an empty text is the setting left out. */
const orUnset = (value) =>
  typeof value === 'string' && !value.trim() ? undefined : typeof value === 'string' ? value.trim() : value;

/** PubMed IDs as the content files write them: numbers, [38500596, 38466836]. */
const asPmids = (pmids) => pmids.map((pmid) => Number(pmid));

/** A name as a file name: "Jane D'Souza, Ph.D." → jane-dsouza-phd */
export const fileNameOf = (text) =>
  String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'untitled';

/** A file name for a new item in `folder`, from its name, that no file there has yet: jane-doe, then jane-doe-2. */
export function newId(files, folder, name) {
  const base = fileNameOf(name);
  const taken = new Set(
    Object.keys(files)
      .filter((path) => isItemFile(path, folder))
      .map((path) => idOf(path, folder)),
  );
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** The settings of the Markdown file at `path`, or null when it is not there or can't be read. */
export function settingsOf(files, path) {
  if (typeof files[path] !== 'string') return null;
  try {
    return readFrontMatter(files[path]).data;
  } catch {
    return null;
  }
}

/** The text below the settings of the Markdown file at `path`, as the Editor shows it for editing. */
export function bodyOf(files, path) {
  if (typeof files[path] !== 'string') return '';
  try {
    return splitFrontMatter(files[path]).body.trim();
  } catch {
    return '';
  }
}

/** The setting that points at the picture at `picturePath` from the file `fromFile`: ./photos/x.jpg, ../pages/x.jpg */
export function pictureSetting(fromFile, picturePath) {
  const from = fromFile.split('/').slice(0, -1);
  const to = picturePath.split('/');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared++;
  const up = from.length - shared;
  return `${up ? '../'.repeat(up) : './'}${to.slice(shared).join('/')}`;
}

/** Every picture a content file still points at, through the picture settings of its kind (lib/content.js KINDS). */
export function picturesInUse(files) {
  const used = new Set();
  for (const path of Object.keys(files)) {
    const kind = kindOfFile(path)?.kind;
    if (!kind) continue;
    for (const setting of pictureSettingsOf(kind, settingsOf(files, path))) used.add(picturePath(path, setting));
  }
  return used;
}

/** `files` without the pictures in `paths` that no content file points at any more. */
function withoutUnused(files, paths) {
  const used = picturesInUse(files);
  let next = files;
  for (const path of paths) if (path && !used.has(path) && isPicture(next[path])) next = withFile(next, path, undefined);
  return next;
}

/** Sets a Markdown file's picture setting (`key`) to the picture at `path` (null for none), removing the old one if nothing else shows it. */
const setPicture = (file, key, path) => (files) => {
  const before = picturePath(file, settingsOf(files, file)?.[key]);
  const after = markdown(file, { settings: { [key]: path ? pictureSetting(file, path) : undefined } })(files);
  return withoutUnused(after, [before !== path ? before : null]);
};

/** Runs `changes` one after another. */
const all =
  (...changes) =>
  (files) =>
    changes.reduce((next, change) => change(next), files);

// ---------- site settings and roles ----------

/** Sets one of the site settings (content/site.yaml): name, affiliation or piPubmedName. */
export const setSite = (field, value) => yaml(FILES.site, (doc) => setSetting(doc, field, value.trim()));

/** The value of the YAML file at `path`, or null when it is not there or can't be read. */
export function yamlOf(files, path) {
  if (typeof files[path] !== 'string') return null;
  try {
    return parseYaml(files[path]) ?? null;
  } catch {
    return null;
  }
}

/** The roles, in order (content/people/roles.yaml). */
export function rolesOf(files) {
  const roles = yamlOf(files, FILES.roles);
  return Array.isArray(roles) ? roles.filter((role) => typeof role === 'string') : [];
}

/** The alumni, as alumni.yaml lists them (not sorted). */
export function alumniOf(files) {
  const alumni = yamlOf(files, FILES.alumni);
  return Array.isArray(alumni) ? alumni.filter((entry) => entry && typeof entry.name === 'string') : [];
}

/** Adds a role at the end of the list (the bottom of the People page). */
export const addRole = (role) =>
  yaml(FILES.roles, (doc) => {
    if (!role.trim() || (doc.toJS() ?? []).includes(role.trim())) return;
    doc.contents.items.push(doc.createNode(role.trim()));
  });

/** The files of the members who have `role`. */
export const membersWithRole = (files, role) =>
  Object.keys(files).filter((path) => isItemFile(path, FOLDERS.members) && settingsOf(files, path)?.role === role);

/** Renames a role, and every member who has it. */
export const renameRole = (from, to) => (files) => {
  const name = to.trim();
  if (!name || name === from || rolesOf(files).includes(name)) return files;
  let next = yaml(FILES.roles, (doc) => {
    const item = doc.contents.items.find((node) => node.value === from);
    if (item) item.value = name;
  })(files);
  for (const path of membersWithRole(next, from)) next = markdown(path, { settings: { role: name } })(next);
  return next;
};

/** Moves a role `by` places up (negative) or down the list. */
export const moveRole = (role, by) =>
  yaml(FILES.roles, (doc) => {
    const items = doc.contents.items;
    const at = items.findIndex((node) => node.value === role);
    const to = at + by;
    if (at < 0 || to < 0 || to >= items.length) return;
    const [item] = items.splice(at, 1);
    items.splice(to, 0, item);
  });

/** Removes a role no member has. */
export const removeRole = (role) => (files) => {
  if (membersWithRole(files, role).length) return files;
  return yaml(FILES.roles, (doc) => {
    doc.contents.items = doc.contents.items.filter((node) => node.value !== role);
  })(files);
};

// ---------- members and alumni ----------

/** Adds a member (their file named `id`, from newId) with a name and role; the rest is set afterwards. */
export const addMember =
  (id, { name, role }) =>
  (files) =>
    files[itemFile('member', id)] === undefined
      ? withFile(
          files,
          itemFile('member', id),
          writeMarkdown(
            editYaml('', (doc) => {
              setSetting(doc, 'name', name.trim());
              setSetting(doc, 'role', role);
            }),
            '',
          ),
        )
      : files;

/** Sets a member's name, role or email (an empty email is none). */
export const setMember = (id, field, value) =>
  markdown(itemFile('member', id), { settings: { [field]: field === 'email' ? orUnset(value) : value.trim() } });

/** Writes a member's bio (Markdown). */
export const setBio = (id, text) => markdown(itemFile('member', id), { body: text });

/** Sets a member's photo to the picture at `path`, or none. */
export const setPhoto = (id, path) => setPicture(itemFile('member', id), 'photo', path);

/** Removes a member, and their photo. */
export const removeMember = (id) => (files) => {
  const file = itemFile('member', id);
  const photo = picturePath(file, settingsOf(files, file)?.photo);
  return withoutUnused(withFile(files, file, undefined), [photo]);
};

/** The alumni entry named `name`, in an alumni.yaml Document. */
const alumnusNode = (doc, name) => doc.contents?.items?.find((node) => isMap(node) && node.get('name') === name);

/** Adds someone to the alumni, at the end of the list (the People page sorts it); nothing when the name is listed. */
export const addAlumnus = ({ name, now }) =>
  yaml(FILES.alumni, (doc) => {
    if (!name.trim() || alumnusNode(doc, name.trim())) return;
    const entry = { name: name.trim(), ...(orUnset(now) ? { now: orUnset(now) } : {}) };
    if (!doc.contents) doc.contents = doc.createNode([]);
    doc.contents.items.push(doc.createNode(entry));
  });

/**
 * Changes an alumnus: `patch` sets name (not one another alumnus has), now (empty for unknown) or inMemoriam (true, or
 * false to remove it; it replaces `now`, as the page shows one or the other).
 */
export const setAlumnus = (name, patch) =>
  yaml(FILES.alumni, (doc) => {
    const node = alumnusNode(doc, name);
    if (!node) return;
    const rename = patch.name?.trim();
    if (rename && !alumnusNode(doc, rename)) setSetting(doc, 'name', rename, node);
    if ('now' in patch) setSetting(doc, 'now', orUnset(patch.now), node);
    if ('inMemoriam' in patch) setSetting(doc, 'inMemoriam', patch.inMemoriam ? true : undefined, node);
  });

/** Removes an alumnus. */
export const removeAlumnus = (name) =>
  yaml(FILES.alumni, (doc) => {
    const node = alumnusNode(doc, name);
    if (node) doc.contents.items = doc.contents.items.filter((item) => item !== node);
  });

/** Moves a member to the alumni, with where they are now: their file and photo go, and they join alumni.yaml. */
export const moveToAlumni = (id, now) => (files) => {
  const name = settingsOf(files, itemFile('member', id))?.name;
  if (!name) return files;
  return all(addAlumnus({ name: String(name), now }), removeMember(id))(files);
};

// ---------- research ----------

/** The items of a kind (theme or project) whose settings pass `keep`, each { id, path, data }, by their `order`. */
export function ordered(files, kind, keep = () => true) {
  const { folder } = KINDS[kind];
  return Object.keys(files)
    .filter((path) => isItemFile(path, folder))
    .map((path) => ({ id: idOf(path, folder), path, data: settingsOf(files, path) ?? {} }))
    .filter(keep)
    .sort((a, b) => (Number(a.data.order) || 0) - (Number(b.data.order) || 0) || a.id.localeCompare(b.id));
}

/** The projects of a theme, by their `order`. */
const projectsIn = (files, theme) => ordered(files, 'project', (item) => item.data.theme === theme);

/**
 * The `order` that puts an item after all of `items`. Numbers need not run without gaps (removing an item leaves
 * one), so it is one more than the largest, not than how many there are.
 */
const after = (items) => Math.max(0, ...items.map((item) => Number(item.data.order) || 0)) + 1;

/**
 * Moves the item `id` of `items` `by` places. It trades its `order` with the item it passes, so only those two files
 * change; where the numbers can't tell them apart (both the same), every item is numbered 1, 2, 3… instead.
 */
function move(files, items, id, by) {
  const at = items.findIndex((item) => item.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= items.length) return files;
  const [a, b] = [items[at], items[to]];
  if (Number(a.data.order) !== Number(b.data.order) && [a, b].every((item) => Number.isFinite(Number(item.data.order)))) {
    return all(
      markdown(a.path, { settings: { order: Number(b.data.order) } }),
      markdown(b.path, { settings: { order: Number(a.data.order) } }),
    )(files);
  }
  const list = items.toSpliced(at, 1).toSpliced(to, 0, a);
  return list.reduce(
    (next, item, i) =>
      Number(item.data.order) === i + 1 ? next : markdown(item.path, { settings: { order: i + 1 } })(next),
    files,
  );
}

/** Adds a theme, last. */
export const addTheme = (id, name) => (files) => {
  if (files[itemFile('theme', id)] !== undefined) return files;
  const yamlText = editYaml('', (doc) => {
    setSetting(doc, 'name', name.trim());
    setSetting(doc, 'order', after(ordered(files, 'theme')));
  });
  return withFile(files, itemFile('theme', id), writeMarkdown(yamlText, ''));
};

/** Renames a theme. */
export const setThemeName = (id, name) => markdown(itemFile('theme', id), { settings: { name: name.trim() } });

/** Writes a theme's summary (Markdown). */
export const setThemeSummary = (id, text) => markdown(itemFile('theme', id), { body: text });

/** Moves a theme `by` places on the Home and Research pages. */
export const moveTheme = (id, by) => (files) => move(files, ordered(files, 'theme'), id, by);

/** Removes a theme that has no projects; the other themes keep their numbers. */
export const removeTheme = (id) => (files) =>
  projectsIn(files, id).length ? files : withFile(files, itemFile('theme', id), undefined);

/** Adds a project, last in its theme. */
export const addProject =
  (id, { theme, title }) =>
  (files) => {
    if (files[itemFile('project', id)] !== undefined) return files;
    const yamlText = editYaml('', (doc) => {
      setSetting(doc, 'title', title.trim());
      setSetting(doc, 'theme', theme);
      setSetting(doc, 'order', after(projectsIn(files, theme)));
      setSetting(doc, 'caption', '');
      setSetting(doc, 'keyPapers', []);
    });
    return withFile(files, itemFile('project', id), writeMarkdown(yamlText, ''));
  };

/** Sets a project's title or figure caption. */
export const setProject = (id, field, value) =>
  markdown(itemFile('project', id), { settings: { [field]: field === 'caption' ? value : value.trim() } });

/** Moves a project to another theme, last there; the projects of both keep their numbers. */
export const setProjectTheme = (id, theme) => (files) => {
  const from = settingsOf(files, itemFile('project', id))?.theme;
  if (!from || from === theme || files[itemFile('theme', theme)] === undefined) return files;
  return markdown(itemFile('project', id), { settings: { theme, order: after(projectsIn(files, theme)) } })(files);
};

/** Writes a project's description (Markdown). */
export const setProjectBody = (id, text) => markdown(itemFile('project', id), { body: text });

/** Sets a project's figure to the picture at `path`, or none. */
export const setProjectFigure = (id, path) => setPicture(itemFile('project', id), 'figure', path);

/** Sets a project's key papers (PMIDs, in order). */
export const setKeyPapers = (id, pmids) => markdown(itemFile('project', id), { settings: { keyPapers: asPmids(pmids) } });

/** Moves a project `by` places within its theme. */
export const moveProject = (id, by) => (files) =>
  move(files, projectsIn(files, settingsOf(files, itemFile('project', id))?.theme), id, by);

/** Removes a project, and its figure; the rest of its theme keep their numbers. */
export const removeProject = (id) => (files) => {
  const file = itemFile('project', id);
  const data = settingsOf(files, file);
  if (!data) return files;
  return withoutUnused(withFile(files, file, undefined), [picturePath(file, data.figure)]);
};

// ---------- the home and contact pages ----------

/** Writes the mission (the text of content/pages/home.md). */
export const setMission = (text) => markdown(FILES.home, { body: text });

/** The slides of the home page's gallery as written, each { image, caption } (image as its setting, ./x.jpg). */
export function slidesOf(files) {
  const gallery = settingsOf(files, FILES.home)?.gallery;
  return Array.isArray(gallery)
    ? gallery.map((slide) => ({ image: String(slide?.image ?? ''), caption: String(slide?.caption ?? '') }))
    : [];
}

/**
 * Writes the gallery as `edit(slides)` leaves a copy of its slides, removing any picture no slide (nor anything
 * else) shows any more. A slide's own settings are written image first, then caption, as content/pages/home.md has.
 */
const editSlides = (edit) => (files) => {
  const before = slidesOf(files);
  const after = edit(before.map((slide) => ({ ...slide })));
  const next = markdown(FILES.home, {
    settings: { gallery: after.map(({ image, caption }) => (image ? { image, caption } : { caption })) },
  })(files);
  return withoutUnused(
    next,
    before.map((slide) => picturePath(FILES.home, slide.image)),
  );
};

/** Adds a slide showing the picture at `path`, at the end of the gallery, its caption still to write. */
export const addSlide = (path) =>
  editSlides((slides) => [...slides, { image: pictureSetting(FILES.home, path), caption: '' }]);

/** Shows the picture at `path` on the slide at `i` instead of the one it showed. */
export const setSlidePicture = (i, path) =>
  editSlides((slides) => (slides[i] && (slides[i].image = pictureSetting(FILES.home, path)), slides));

/** Sets the caption of the slide at `i`. */
export const setSlideCaption = (i, caption) => editSlides((slides) => (slides[i] && (slides[i].caption = caption), slides));

/** Takes the slide at `i` out of the gallery. */
export const removeSlide = (i) => editSlides((slides) => slides.filter((_, at) => at !== i));

/** Moves the slide at `i` `by` places (−1 earlier, 1 later); nothing past either end. */
export const moveSlide = (i, by) =>
  editSlides((slides) => {
    const to = i + by;
    if (!slides[i] || to < 0 || to >= slides.length) return slides;
    slides.splice(to, 0, ...slides.splice(i, 1));
    return slides;
  });

/** Sets the featured papers (PMIDs, in order); none shows the most recent instead. */
export const setFeatured = (pmids) => markdown(FILES.home, { settings: { featuredPapers: asPmids(pmids) } });

/** Sets one contact detail: name, email, phone or directionsUrl (empty leaves an optional one out), or address (lines). */
export const setContact = (field, value) =>
  markdown(FILES.contact, {
    settings: {
      [field]:
        field === 'address'
          ? value.map((line) => line.trim()).filter(Boolean)
          : field === 'email'
            ? value.trim()
            : orUnset(value),
    },
  });

/** Writes "Joining the lab" (the text of content/pages/contact.md). */
export const setJoining = (text) => markdown(FILES.contact, { body: text });

// ---------- pictures ----------

/** Adds a picture that is already in the Draft (uploaded, edit/draft.js), so the files know of it. */
export const addPicture = (path, sha) => (files) => withFile(files, path, { sha });

/**
 * Removes the pictures among `paths` that nothing shows: one uploaded whose change was never made (the site was going
 * live, or the change failed) would otherwise go out with the next Publish. Made just before publishing, on the
 * paths the Draft changes, so a picture on the site that nothing shows yet is left alone.
 */
export const removeUnusedPictures = (paths) => (files) => withoutUnused(files, paths);

// ---------- saying what changed ----------

/**
 * What a changed file is, in words, for the Editor's bar: "Joshua Huang", "the home page", "alumni". An item no
 * longer in `files` is named as `before` (the site as it is) has it, and said to be removed. null for a picture,
 * which counts with what shows it.
 */
export function describeChange(path, files, before = {}) {
  const what = kindOfFile(path);
  if (!what) return null;
  const { title, called } = KINDS[what.kind];
  if (what.id === undefined) return called;
  const gone = typeof files[path] !== 'string';
  const name = settingsOf(gone ? before : files, path)?.[title] ?? what.id;
  return gone ? `${name} (removed)` : String(name);
}

/** The changed files in words, each once. */
export function describeChanges(paths, files, before = {}) {
  return [...new Set(paths.map((path) => describeChange(path, files, before)).filter(Boolean))];
}
