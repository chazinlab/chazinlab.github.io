/**
 * The site's content: where each kind of content file lives, what each must contain, and the content read from them.
 *
 * readContent() is the only reader of content files, for the build and for the Editor alike. It checks every file
 * against the rules below and, if any breaks one, throws a ContentError that lists each problem with its file and
 * setting, so a mistake stops the build instead of reaching the live site.
 *
 * Pure, with nothing from Node: it is handed the files' text, so the Editor reads the Draft with the same code.
 */
import { parse as parseYaml } from 'yaml';
import { readFrontMatter } from './front-matter.js';
import { publicationProblems } from './publications-model.js';

/** The single-file content, by what it holds. */
export const FILES = {
  /** The lab's name and affiliation, and the PI's name as PubMed writes it. */
  site: 'content/site.yaml',
  /** Every role, in the order the People page shows them. */
  roles: 'content/people/roles.yaml',
  /** Every former member, in one list. */
  alumni: 'content/people/alumni.yaml',
  /** The home page: the gallery, featured papers, and the mission below the ---. */
  home: 'content/pages/home.md',
  /** Contact details, and "Joining the lab" below the ---. */
  contact: 'content/pages/contact.md',
  /** Written by `npm run publications`; never edited by hand. */
  publications: 'data/publications.json',
};

/** The folders with one Markdown file per item, named for it (its id). */
export const FOLDERS = {
  themes: 'content/themes/',
  projects: 'content/research/',
  members: 'content/people/current/',
};

/** The id of an item kept in `folder`, from its file's path: content/themes/genome-maintenance.md → genome-maintenance */
export const idOf = (path, folder) => path.slice(folder.length, -'.md'.length);

/** Whether `path` is one item's Markdown file directly inside `folder`. */
export const isItemFile = (path, folder) =>
  path.startsWith(folder) && path.endsWith('.md') && !path.slice(folder.length).includes('/');

/**
 * Each kind of content, as the Editor knows it: the key a piece of it is marked with on the page (member:jane-doe,
 * home:mission, contact), the file it lives in (or the folder, one file per item, named for its id), the setting that
 * titles an item, the settings that name a picture (and the setting that lists slides, each naming a picture as its
 * `image`), the page of the site that shows it, and what it is called in words. The one place each of these is said:
 * readContent below reads the same settings.
 * @type {Record<string, { file?: string, folder?: string, title?: string, pictures?: string[], slides?: string,
 *   page: string | null, called?: string }>}
 */
export const KINDS = {
  site: { file: FILES.site, page: null, called: 'site settings' },
  roles: { file: FILES.roles, page: '/people/', called: 'roles' },
  alumnus: { file: FILES.alumni, page: '/people/', called: 'alumni' },
  home: { file: FILES.home, slides: 'gallery', page: '/', called: 'the home page' },
  contact: { file: FILES.contact, page: '/contact/', called: 'contact details' },
  theme: { folder: FOLDERS.themes, title: 'name', page: '/research/' },
  project: { folder: FOLDERS.projects, title: 'title', pictures: ['figure'], page: '/research/' },
  member: { folder: FOLDERS.members, title: 'name', pictures: ['photo'], page: '/people/' },
};

/**
 * The settings, as written, with which a file of `kind` names its pictures (./photos/jane-doe.jpg), from its settings
 * `data`: its picture settings, then each slide's `image`. Empty and malformed ones are left for readContent to report.
 */
export function pictureSettingsOf(kind, data) {
  const { pictures = [], slides } = KINDS[kind] ?? {};
  if (!isObject(data)) return [];
  const listed = slides && Array.isArray(data[slides]) ? data[slides].map((slide) => isObject(slide) && slide.image) : [];
  return [...pictures.map((key) => data[key]), ...listed].filter((setting) => typeof setting === 'string' && setting);
}

/** The file of the item `id` of a kind kept one file per item: itemFile('member', 'jane-doe') → content/people/current/jane-doe.md */
export const itemFile = (kind, id) => `${KINDS[kind].folder}${id}.md`;

/** What a content file holds: { kind, id } for an item's file, { kind } for a single file, or null for anything else. */
export function kindOfFile(path) {
  for (const [kind, { file, folder }] of Object.entries(KINDS)) {
    if (file === path) return { kind };
    if (folder && isItemFile(path, folder)) return { kind, id: idOf(path, folder) };
  }
  return null;
}

/** The key a piece of content is marked with on the page, for the Editor: editKey('member', 'jane-doe') → member:jane-doe */
export const editKey = (kind, id) => (id === undefined ? kind : `${kind}:${id}`);

/** A key read back: member:jane-doe → { kind: 'member', id: 'jane-doe' }. An id may hold a colon (an alumnus's name). */
export function readEditKey(key) {
  const at = key.indexOf(':');
  return at < 0 ? { kind: key, id: undefined } : { kind: key.slice(0, at), id: key.slice(at + 1) };
}

/** A problem with one content file: which file, which setting (when it is about one), and what is wrong. */
export class ContentError extends Error {
  /** @param {{ file: string, field?: string, message: string }[]} problems */
  constructor(problems) {
    super(
      `${problems.length === 1 ? 'A content file has a problem' : `${problems.length} problems in content files`}:\n` +
        problems.map(({ file, field, message }) => `  ${file}: ${field ? `${field} ` : ''}${message}`).join('\n'),
    );
    this.name = 'ContentError';
    this.problems = problems;
  }
}

/** The kinds of picture the site shows, by extension, with the type a browser is told each is. */
export const PICTURE_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

/** Whether `path` names a picture of one of PICTURE_TYPES (in any case: NER-figure.JPG is one). */
export const isPictureName = (path) => Object.hasOwn(PICTURE_TYPES, path.slice(path.lastIndexOf('.') + 1).toLowerCase());

/**
 * The path a picture setting points at, from the folder of the file that names it: ./photos/x.jpg in
 * content/people/current/jane-doe.md → content/people/current/photos/x.jpg. null when the setting is empty.
 */
export function picturePath(fromFile, setting) {
  if (typeof setting !== 'string' || !setting) return null;
  const parts = fromFile.split('/').slice(0, -1);
  for (const part of setting.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Reads one file's settings against its rules, collecting what is wrong into `problems`.
 * Each reader returns the value when it is right, and undefined (after noting the problem) when it is not.
 */
function settingsOf(file, data, problems, { hasFile }) {
  const seen = new Set();
  const problem = (field, message) => problems.push({ file, field, message });
  const get = (field) => (seen.add(field), data[field]);
  const missing = (field) => data[field] === undefined || data[field] === null;

  const read = {
    /** Text, required unless `optional`. Numbers are read as the text they are written as. */
    text(field, { optional = false } = {}) {
      const value = get(field);
      if (missing(field)) return optional ? undefined : void problem(field, 'is missing');
      if (typeof value === 'number') return String(value);
      if (typeof value !== 'string') return void problem(field, 'must be text');
      return value;
    },
    number(field) {
      const value = get(field);
      if (missing(field)) return void problem(field, 'is missing');
      if (typeof value !== 'number' || !Number.isFinite(value)) return void problem(field, 'must be a number');
      return value;
    },
    email(field, options) {
      const value = read.text(field, options);
      if (value !== undefined && !EMAIL.test(value)) return void problem(field, `is not an email address: ${value}`);
      return value;
    },
    url(field, options) {
      const value = read.text(field, options);
      if (value === undefined) return undefined;
      try {
        // only a web address: a javascript: link would run on the page
        if (!['http:', 'https:'].includes(new URL(value).protocol)) throw new Error();
        return value;
      } catch {
        return void problem(field, `is not a web address: ${value}`);
      }
    },
    /** One of `choices`, written exactly. */
    choice(field, choices, where) {
      const value = read.text(field);
      if (value !== undefined && !choices.includes(value)) {
        return void problem(field, `must be one of the ${where} (it is "${value}")`);
      }
      return value;
    },
    /** A picture next to the file, e.g. ./photos/jane-doe.jpg: resolved to its path under the site. */
    image(field) {
      const value = read.text(field, { optional: true });
      if (value === undefined) return undefined;
      if (!isPictureName(value)) {
        return void problem(field, `must be a picture (.${Object.keys(PICTURE_TYPES).join(', .')}): ${value}`);
      }
      const path = picturePath(file, value);
      // climbing out with ../ would name a file the build never loads
      if (!path.startsWith('content/')) return void problem(field, `must stay inside the content folder: ${value}`);
      if (!hasFile(path)) return void problem(field, `points to ${value}, but there is no such file next to it`);
      return path;
    },
    /**
     * A list of slides, each a picture next to the file and the caption that describes it:
     *   - image: ./radx-structure.jpg
     *     caption: 'Cryo-EM structure of RADX.'
     * Missing is the same as none.
     */
    slides(field) {
      const value = get(field);
      if (missing(field)) return [];
      if (!Array.isArray(value)) return void problem(field, 'must be a list of slides, each starting with "- image:"');
      let wrong = false;
      const slides = value.map((slide, i) => {
        const where = `${field}, slide ${i + 1}:`;
        if (!isObject(slide)) return void ((wrong = true), problem(where, 'must be an image and a caption'));
        const count = problems.length;
        const one = settingsOf(file, slide, problems, { hasFile });
        // a slide without its picture would show nothing
        if (slide.image === undefined || slide.image === null)
          problems.push({ file, field: 'image', message: 'is missing' });
        const read = { image: one.image('image'), caption: one.text('caption') };
        one.noOthers();
        // name the slide, not just the setting inside it
        for (const found of problems.slice(count)) found.field = `${where} ${found.field}`;
        if (problems.length > count) wrong = true;
        return read;
      });
      return wrong ? undefined : slides;
    },
    /** A list of text, at least `min` long. */
    lines(field, { min = 0 } = {}) {
      const value = get(field);
      if (!Array.isArray(value) || !value.every((line) => typeof line === 'string' || typeof line === 'number')) {
        return void problem(field, 'must be a list of lines');
      }
      if (value.length < min) return void problem(field, `must have at least ${min} line${min === 1 ? '' : 's'}`);
      return value.map(String);
    },
    /** PubMed IDs, written as plain numbers: [38500596, 38466836]. Missing is the same as []. */
    pmids(field) {
      const value = get(field);
      if (missing(field)) return [];
      if (!Array.isArray(value) || !value.every((id) => /^\d+$/.test(String(id)))) {
        return void problem(field, 'must be a list of PubMed IDs, e.g. [38500596, 38466836]');
      }
      return value.map(String);
    },
    /** Exactly `true`, or left out. */
    flag(field) {
      const value = get(field);
      if (missing(field)) return undefined;
      if (value !== true) return void problem(field, 'must be true, or left out');
      return true;
    },
    /** Notes every setting none of the readers above asked for: almost always a misspelt name. */
    noOthers() {
      for (const field of Object.keys(data)) {
        if (!seen.has(field)) problem(field, 'is not a setting this file has (check the spelling)');
      }
    },
  };
  return read;
}

/** A YAML file's value, or undefined after noting why it can't be read. */
function yamlOf(file, text, problems) {
  try {
    return parseYaml(text);
  } catch (error) {
    problems.push({ file, message: `can't be read: ${String(error.message).split('\n')[0]}` });
    return undefined;
  }
}

/** A Markdown file's settings (between the --- lines) and text, or undefined after noting why it can't be read. */
function markdownOf(file, text, problems) {
  try {
    const { data, body } = readFrontMatter(text);
    return { data, body };
  } catch (error) {
    problems.push({ file, message: `has settings that can't be read: ${String(error.message).split('\n')[0]}` });
    return undefined;
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * @typedef {object} Content
 * @property {{ name: string, affiliation: string, piPubmedName: string }} site
 * @property {string[]} roles
 * @property {{ id: string, name: string, order: number, body: string }[]} themes
 * @property {{ id: string, title: string, theme: string, order: number, figure?: string, caption: string,
 *   keyPapers: string[], body: string }[]} projects
 * @property {{ id: string, name: string, role: string, photo?: string, email?: string, body: string }[]} members
 * @property {{ name: string, now?: string, inMemoriam?: true }[]} alumni
 * @property {{ gallery: { image: string, caption: string }[], featuredPapers: string[], body: string }} home
 * @property {{ name?: string, email: string, phone?: string, address: string[], directionsUrl?: string,
 *   body: string }} contact
 * @property {import('./publications-model.js').Publication[]} publications
 */

/**
 * Reads and checks all of the site's content.
 * Picture settings come back as the picture's path under the site, e.g. content/pages/lab-photo-2025.jpg.
 * @param {ReadonlyMap<string, string>} files  the text of every content file (content/**.md and .yaml, and
 *   data/publications.json), by its path under the site
 * @param {{ hasFile: (path: string) => boolean }} options  whether a file such as a picture exists
 * @returns {Content}
 * @throws {ContentError}
 */
export function readContent(files, { hasFile }) {
  /** @type {{ file: string, field?: string, message: string }[]} */
  const problems = [];
  const context = { hasFile };
  const textOf = (file) => {
    const text = files.get(file);
    if (text === undefined) problems.push({ file, message: 'is missing' });
    return text;
  };
  /** A single YAML file's value, or undefined after noting why there is none. */
  const yamlFile = (file) => {
    const text = textOf(file);
    return text === undefined ? undefined : yamlOf(file, text, problems);
  };
  /** A single Markdown file's settings and text, or undefined after noting why there are none. */
  const markdownFile = (file) => {
    const text = textOf(file);
    return text === undefined ? undefined : markdownOf(file, text, problems);
  };
  /** Each item of a kind kept one file per item, read with `read(settings, id)`, by file name; one that can't be read is left out. */
  const items = (kind, read) =>
    [...files.keys()]
      .filter((path) => isItemFile(path, KINDS[kind].folder))
      .sort()
      .flatMap((file) => {
        const markdown = markdownOf(file, files.get(file), problems);
        if (!markdown) return [];
        const settings = settingsOf(file, markdown.data, problems, context);
        const item = read(settings, idOf(file, KINDS[kind].folder), markdown.body);
        settings.noOthers();
        return [item];
      });

  // ---------- site settings and roles ----------
  const site = { name: '', affiliation: '', piPubmedName: '' };
  const siteData = yamlFile(FILES.site);
  if (siteData !== undefined && !isObject(siteData)) {
    problems.push({ file: FILES.site, message: 'must be settings written as name: value' });
  } else if (siteData) {
    const read = settingsOf(FILES.site, siteData, problems, context);
    site.name = read.text('name') ?? '';
    site.affiliation = read.text('affiliation') ?? '';
    site.piPubmedName = read.text('piPubmedName') ?? '';
    read.noOthers();
  }

  /** @type {string[]} */
  let roles = [];
  const rolesData = yamlFile(FILES.roles);
  if (rolesData !== undefined) {
    if (
      !Array.isArray(rolesData) ||
      !rolesData.length ||
      !rolesData.every((role) => typeof role === 'string' && role.trim())
    ) {
      problems.push({ file: FILES.roles, message: 'must be a list of roles, one per line starting with "- "' });
    } else {
      const repeated = rolesData.find((role, i) => rolesData.indexOf(role) !== i);
      if (repeated) problems.push({ file: FILES.roles, message: `lists "${repeated}" more than once` });
      roles = rolesData;
    }
  }

  // ---------- research ----------
  const themes = items('theme', (read, id, body) => ({ id, name: read.text('name'), order: read.number('order'), body }));
  // Every theme file counts, even one with a problem of its own, so its projects aren't reported as well.
  const themeIds = [...files.keys()]
    .filter((path) => isItemFile(path, FOLDERS.themes))
    .map((path) => idOf(path, FOLDERS.themes));
  const projects = items('project', (read, id, body) => ({
    id,
    title: read.text('title'),
    theme: read.choice('theme', themeIds, `theme file names in ${FOLDERS.themes}`),
    order: read.number('order'),
    figure: read.image('figure'),
    caption: read.text('caption'),
    keyPapers: read.pmids('keyPapers'),
    body,
  }));

  // ---------- people ----------
  const members = items('member', (read, id, body) => ({
    id,
    name: read.text('name'),
    role: read.choice('role', roles, `roles in ${FILES.roles}`),
    photo: read.image('photo'),
    email: read.email('email', { optional: true }),
    body,
  }));

  const alumni = [];
  const alumniData = yamlFile(FILES.alumni);
  if (alumniData !== undefined && alumniData !== null && !Array.isArray(alumniData)) {
    problems.push({ file: FILES.alumni, message: 'must be a list, one person per "- name:" line' });
  } else if (alumniData) {
    alumniData.forEach((entry, i) => {
      const where = `${FILES.alumni} (person ${i + 1}${isObject(entry) && entry.name ? `, ${entry.name}` : ''})`;
      if (!isObject(entry)) return void problems.push({ file: where, message: 'must start with "- name:"' });
      const read = settingsOf(where, entry, problems, context);
      alumni.push({
        name: read.text('name'),
        now: read.text('now', { optional: true }),
        inMemoriam: read.flag('inMemoriam'),
      });
      read.noOthers();
    });
    // a name is how the Editor finds an alumnus, so two of one name could not be told apart
    const names = alumni.map((alumnus) => alumnus.name).filter(Boolean);
    const repeated = names.find((name, i) => names.indexOf(name) !== i);
    if (repeated) problems.push({ file: FILES.alumni, message: `lists "${repeated}" more than once` });
  }

  // ---------- pages ----------
  const home = { gallery: [], featuredPapers: [], body: '' };
  const homeFile = markdownFile(FILES.home);
  if (homeFile) {
    const read = settingsOf(FILES.home, homeFile.data, problems, context);
    Object.assign(home, {
      gallery: read.slides('gallery') ?? [],
      featuredPapers: read.pmids('featuredPapers'),
      body: homeFile.body,
    });
    read.noOthers();
  }

  const contact = { email: '', address: [], body: '' };
  const contactFile = markdownFile(FILES.contact);
  if (contactFile) {
    const read = settingsOf(FILES.contact, contactFile.data, problems, context);
    Object.assign(contact, {
      name: read.text('name', { optional: true }),
      email: read.email('email'),
      phone: read.text('phone', { optional: true }),
      address: read.lines('address', { min: 1 }),
      directionsUrl: read.url('directionsUrl', { optional: true }),
      body: contactFile.body,
    });
    read.noOthers();
  }

  // ---------- publications ----------
  let publications = [];
  let publicationsRead = false;
  const publicationsText = textOf(FILES.publications);
  if (publicationsText !== undefined) {
    let data;
    try {
      data = JSON.parse(publicationsText);
    } catch (error) {
      problems.push({ file: FILES.publications, message: `can't be read: ${error.message}` });
    }
    if (data !== undefined && !Array.isArray(data)) {
      problems.push({ file: FILES.publications, message: 'must be a list of publications' });
    } else if (data) {
      data.forEach((pub, i) => {
        for (const message of publicationProblems(pub)) {
          problems.push({ file: FILES.publications, field: `publication ${pub?.id ?? i + 1}:`, message });
        }
      });
      publications = data;
      publicationsRead = true;
    }
  }

  // Every paper a page lists must be in the publication list: an unknown PMID is almost always a typo.
  // (even when the list is empty: then every paper a page lists is unknown)
  if (publicationsRead) {
    const known = new Set(publications.map((pub) => pub.id));
    const unknown = (pmids, file, field) => {
      for (const pmid of pmids.filter((pmid) => !known.has(pmid))) {
        problems.push({
          file,
          field,
          message: `lists PMID ${pmid}, which is not in the publication list (check for a typo, or run \`npm run publications\`)`,
        });
      }
    };
    for (const project of projects) unknown(project.keyPapers, itemFile('project', project.id), 'keyPapers');
    unknown(home.featuredPapers, FILES.home, 'featuredPapers');
  }

  if (problems.length) throw new ContentError(problems);
  return /** @type {Content} */ ({ site, roles, themes, projects, members, alumni, home, contact, publications });
}

// ---------- what the Editor may change ----------

/** The folders the Editor puts pictures in: members' photos, project figures, the home page's gallery. */
export const PICTURE_FOLDERS = {
  photos: `${FOLDERS.members}photos/`,
  figures: `${FOLDERS.projects}figures/`,
  pages: 'content/pages/',
};

const NAME = '[a-z0-9][a-z0-9-]*';

/**
 * Whether the Editor may write `path` as text: one of the content files, or an item's file in its folder, named in
 * plain lower-case letters, digits and - so that no path leads anywhere else.
 */
export function isEditableText(path) {
  if (Object.values(FILES).includes(path)) return path !== FILES.publications;
  return Object.values(FOLDERS).some(
    (folder) => path.startsWith(folder) && new RegExp(`^${NAME}\\.md$`).test(path.slice(folder.length)),
  );
}

/**
 * Whether `path` is where the Editor may put a new picture: in one of PICTURE_FOLDERS, named in plain lower-case
 * letters, digits and -, of PICTURE_TYPES.
 */
export function isPicturePath(path) {
  const types = Object.keys(PICTURE_TYPES).join('|');
  return Object.values(PICTURE_FOLDERS).some(
    (folder) => path.startsWith(folder) && new RegExp(`^${NAME}\\.(?:${types})$`).test(path.slice(folder.length)),
  );
}

/**
 * Whether `path` is a picture the content may show, wherever under content/ and however it is named, which the Editor
 * may therefore remove: one put there by hand (NER-figure.jpg) goes as surely as one the Editor added.
 */
export function isPictureFile(path) {
  const parts = path.split('/');
  return parts[0] === 'content' && parts.every((part) => part && part !== '.' && part !== '..') && isPictureName(path);
}
