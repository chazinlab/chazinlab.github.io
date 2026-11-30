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
import { FILES, FOLDERS, idOf, isItemFile } from '../lib/content.js';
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

/** The picture path a setting points at, from the folder of the file that names it: ./photos/x.jpg → content/…/photos/x.jpg */
export function picturePath(fromFile, setting) {
  if (typeof setting !== 'string' || !setting) return null;
  const parts = fromFile.split('/').slice(0, -1);
  for (const part of setting.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part) parts.push(part);
  }
  return parts.join('/');
}

/** Every picture a content file still points at. */
function picturesInUse(files) {
  const used = new Set();
  for (const [path, text] of Object.entries(files)) {
    if (typeof text !== 'string' || !path.endsWith('.md')) continue;
    const data = settingsOf(files, path);
    for (const key of ['photo', 'figure']) {
      const picture = picturePath(path, data?.[key]);
      if (picture) used.add(picture);
    }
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

/** The roles, in order (content/people/roles.yaml). */
export function rolesOf(files) {
  try {
    const roles = parseYaml(files[FILES.roles] ?? '');
    return Array.isArray(roles) ? roles.filter((role) => typeof role === 'string') : [];
  } catch {
    return [];
  }
}

/** The alumni, as alumni.yaml lists them (not sorted). */
export function alumniOf(files) {
  try {
    const alumni = parseYaml(files[FILES.alumni] ?? '');
    return Array.isArray(alumni) ? alumni.filter((entry) => entry && typeof entry.name === 'string') : [];
  } catch {
    return [];
  }
}

/** Adds a role at the end of the list (the bottom of the People page). */
export const addRole = (role) =>
  yaml(FILES.roles, (doc) => {
    if (!role.trim() || (doc.toJS() ?? []).includes(role.trim())) return;
    doc.contents.items.push(doc.createNode(role.trim()));
  });

/** Renames a role, and every member who has it. */
export const renameRole = (from, to) => (files) => {
  const name = to.trim();
  if (!name || name === from || rolesOf(files).includes(name)) return files;
  let next = yaml(FILES.roles, (doc) => {
    const item = doc.contents.items.find((node) => node.value === from);
    if (item) item.value = name;
  })(files);
  for (const path of Object.keys(next)) {
    if (isItemFile(path, FOLDERS.members) && settingsOf(next, path)?.role === from)
      next = markdown(path, { settings: { role: name } })(next);
  }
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
  const inUse = Object.keys(files).some(
    (path) => isItemFile(path, FOLDERS.members) && settingsOf(files, path)?.role === role,
  );
  if (inUse) return files;
  return yaml(FILES.roles, (doc) => {
    doc.contents.items = doc.contents.items.filter((node) => node.value !== role);
  })(files);
};

// ---------- members and alumni ----------

const memberFile = (id) => `${FOLDERS.members}${id}.md`;

/** Adds a member (their file named `id`, from newId) with a name and role; the rest is set afterwards. */
export const addMember =
  (id, { name, role }) =>
  (files) =>
    files[memberFile(id)] === undefined
      ? withFile(
          files,
          memberFile(id),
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
  markdown(memberFile(id), { settings: { [field]: field === 'email' ? orUnset(value) : value.trim() } });

/** Writes a member's bio (Markdown). */
export const setBio = (id, text) => markdown(memberFile(id), { body: text });

/** Sets a member's photo to the picture at `path`, or none. */
export const setPhoto = (id, path) => setPicture(memberFile(id), 'photo', path);

/** Removes a member, and their photo. */
export const removeMember = (id) => (files) => {
  const file = memberFile(id);
  const photo = picturePath(file, settingsOf(files, file)?.photo);
  return withoutUnused(withFile(files, file, undefined), [photo]);
};

/** Adds someone to the alumni, at the end of the list (the People page sorts it). */
export const addAlumnus = ({ name, now }) =>
  yaml(FILES.alumni, (doc) => {
    if (!name.trim()) return;
    const entry = { name: name.trim(), ...(orUnset(now) ? { now: orUnset(now) } : {}) };
    if (!doc.contents) doc.contents = doc.createNode([]);
    doc.contents.items.push(doc.createNode(entry));
  });

/** The alumni entry named `name`, in an alumni.yaml Document. */
const alumnusNode = (doc, name) => doc.contents?.items?.find((node) => isMap(node) && node.get('name') === name);

/**
 * Changes an alumnus (the first one of that name): `patch` sets name, now (empty for unknown) or inMemoriam (true, or
 * false to remove it; it replaces `now`, as the page shows one or the other).
 */
export const setAlumnus = (name, patch) =>
  yaml(FILES.alumni, (doc) => {
    const node = alumnusNode(doc, name);
    if (!node) return;
    if ('name' in patch && patch.name.trim()) setSetting(doc, 'name', patch.name.trim(), node);
    if ('now' in patch) setSetting(doc, 'now', orUnset(patch.now), node);
    if ('inMemoriam' in patch) setSetting(doc, 'inMemoriam', patch.inMemoriam ? true : undefined, node);
  });

/** Removes an alumnus (the first one of that name). */
export const removeAlumnus = (name) =>
  yaml(FILES.alumni, (doc) => {
    const node = alumnusNode(doc, name);
    if (node) doc.contents.items = doc.contents.items.filter((item) => item !== node);
  });

/** Moves a member to the alumni, with where they are now: their file and photo go, and they join alumni.yaml. */
export const moveToAlumni = (id, now) => (files) => {
  const name = settingsOf(files, memberFile(id))?.name;
  if (!name) return files;
  return all(addAlumnus({ name: String(name), now }), removeMember(id))(files);
};

// ---------- research ----------

const themeFile = (id) => `${FOLDERS.themes}${id}.md`;
const projectFile = (id) => `${FOLDERS.projects}${id}.md`;

/** The items in `folder` whose settings pass `keep`, each { id, path, data }, by their `order`. */
function ordered(files, folder, keep = () => true) {
  return Object.keys(files)
    .filter((path) => isItemFile(path, folder))
    .map((path) => ({ id: idOf(path, folder), path, data: settingsOf(files, path) ?? {} }))
    .filter(keep)
    .sort((a, b) => (Number(a.data.order) || 0) - (Number(b.data.order) || 0) || a.id.localeCompare(b.id));
}

/** Writes `order` 1, 2, 3… on `items` in the order given, changing only those whose number changes. */
function renumber(files, items) {
  return items.reduce(
    (next, item, i) =>
      Number(item.data.order) === i + 1 ? next : markdown(item.path, { settings: { order: i + 1 } })(next),
    files,
  );
}

/** Moves the item `id` of `items` `by` places, and renumbers them. */
function move(files, items, id, by) {
  const at = items.findIndex((item) => item.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= items.length) return files;
  const list = [...items];
  const [item] = list.splice(at, 1);
  list.splice(to, 0, item);
  return renumber(files, list);
}

/** Adds a theme, last. */
export const addTheme = (id, name) => (files) => {
  if (files[themeFile(id)] !== undefined) return files;
  const order = ordered(files, FOLDERS.themes).length + 1;
  const yamlText = editYaml('', (doc) => {
    setSetting(doc, 'name', name.trim());
    setSetting(doc, 'order', order);
  });
  return withFile(files, themeFile(id), writeMarkdown(yamlText, ''));
};

/** Renames a theme. */
export const setThemeName = (id, name) => markdown(themeFile(id), { settings: { name: name.trim() } });

/** Writes a theme's summary (Markdown). */
export const setThemeSummary = (id, text) => markdown(themeFile(id), { body: text });

/** Moves a theme `by` places on the Home and Research pages. */
export const moveTheme = (id, by) => (files) => move(files, ordered(files, FOLDERS.themes), id, by);

/** Removes a theme that has no projects. */
export const removeTheme = (id) => (files) => {
  if (ordered(files, FOLDERS.projects, (item) => item.data.theme === id).length) return files;
  return renumber(
    withFile(files, themeFile(id), undefined),
    ordered(withFile(files, themeFile(id), undefined), FOLDERS.themes),
  );
};

/** Adds a project, last in its theme. */
export const addProject =
  (id, { theme, title }) =>
  (files) => {
    if (files[projectFile(id)] !== undefined) return files;
    const order = ordered(files, FOLDERS.projects, (item) => item.data.theme === theme).length + 1;
    const yamlText = editYaml('', (doc) => {
      setSetting(doc, 'title', title.trim());
      setSetting(doc, 'theme', theme);
      setSetting(doc, 'order', order);
      setSetting(doc, 'caption', '');
      setSetting(doc, 'keyPapers', []);
    });
    return withFile(files, projectFile(id), writeMarkdown(yamlText, ''));
  };

/** Sets a project's title or figure caption. */
export const setProject = (id, field, value) =>
  markdown(projectFile(id), { settings: { [field]: field === 'caption' ? value : value.trim() } });

/** Moves a project to another theme, last there; both themes are renumbered. */
export const setProjectTheme = (id, theme) => (files) => {
  const from = settingsOf(files, projectFile(id))?.theme;
  if (!from || from === theme || files[themeFile(theme)] === undefined) return files;
  const last = ordered(files, FOLDERS.projects, (item) => item.data.theme === theme).length + 1;
  const next = markdown(projectFile(id), { settings: { theme, order: last } })(files);
  return renumber(
    next,
    ordered(next, FOLDERS.projects, (item) => item.data.theme === from),
  );
};

/** Writes a project's description (Markdown). */
export const setProjectBody = (id, text) => markdown(projectFile(id), { body: text });

/** Sets a project's figure to the picture at `path`, or none. */
export const setProjectFigure = (id, path) => setPicture(projectFile(id), 'figure', path);

/** Sets a project's key papers (PMIDs, in order). */
export const setKeyPapers = (id, pmids) => markdown(projectFile(id), { settings: { keyPapers: asPmids(pmids) } });

/** Moves a project `by` places within its theme. */
export const moveProject = (id, by) => (files) => {
  const theme = settingsOf(files, projectFile(id))?.theme;
  return move(
    files,
    ordered(files, FOLDERS.projects, (item) => item.data.theme === theme),
    id,
    by,
  );
};

/** Removes a project, and its figure; the rest of its theme is renumbered. */
export const removeProject = (id) => (files) => {
  const file = projectFile(id);
  const data = settingsOf(files, file);
  if (!data) return files;
  const next = withoutUnused(withFile(files, file, undefined), [picturePath(file, data.figure)]);
  return renumber(
    next,
    ordered(next, FOLDERS.projects, (item) => item.data.theme === data.theme),
  );
};

// ---------- the home and contact pages ----------

/** Writes the mission (the text of content/pages/home.md). */
export const setMission = (text) => markdown(FILES.home, { body: text });

/** Sets the home figure's caption. */
export const setHomeCaption = (caption) => markdown(FILES.home, { settings: { caption } });

/** Sets the home figure to the picture at `path`, or none. */
export const setHomeFigure = (path) => setPicture(FILES.home, 'figure', path);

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

// ---------- saying what changed ----------

/** What a changed file is, in words, for the Editor's bar: "Joshua Huang", "the home page", "alumni". */
export function describeChange(path, files) {
  if (path === FILES.site) return 'site settings';
  if (path === FILES.roles) return 'roles';
  if (path === FILES.alumni) return 'alumni';
  if (path === FILES.home) return 'the home page';
  if (path === FILES.contact) return 'contact details';
  for (const [folder, key] of [
    [FOLDERS.members, 'name'],
    [FOLDERS.themes, 'name'],
    [FOLDERS.projects, 'title'],
  ]) {
    if (isItemFile(path, folder)) return String(settingsOf(files, path)?.[key] ?? idOf(path, folder));
  }
  return null;
}

/** The changed files in words, each once; a picture counts with what shows it. */
export function describeChanges(paths, files) {
  return [...new Set(paths.map((path) => describeChange(path, files)).filter(Boolean))];
}
