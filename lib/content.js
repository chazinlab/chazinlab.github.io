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
  /** The home page: figure, featured papers, and the mission below the ---. */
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

/** The address a picture's setting points at, from the folder of the file that names it: ./photos/x.jpg → content/people/current/photos/x.jpg */
function resolvePath(fromFile, relative) {
  const parts = fromFile.split('/').slice(0, -1);
  for (const part of relative.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IMAGE = /\.(jpe?g|png|webp|avif|gif|tiff?)$/i;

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
        new URL(value);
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
      if (!IMAGE.test(value)) return void problem(field, `must be a picture (.jpg, .png or .webp): ${value}`);
      const path = resolvePath(file, value);
      if (!hasFile(path)) return void problem(field, `points to ${value}, but there is no such file next to it`);
      return path;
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
 * @property {{ figure?: string, caption: string, featuredPapers: string[], body: string }} home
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
  const itemFiles = (folder) =>
    [...files.keys()]
      .filter((path) => isItemFile(path, folder))
      .sort()
      .map((path) => ({ path, id: idOf(path, folder) }));

  // ---------- site settings and roles ----------
  const site = { name: '', affiliation: '', piPubmedName: '' };
  {
    const file = FILES.site;
    const text = textOf(file);
    const data = text === undefined ? undefined : yamlOf(file, text, problems);
    if (text !== undefined && !isObject(data)) {
      if (data !== undefined) problems.push({ file, message: 'must be settings written as name: value' });
    } else if (data) {
      const read = settingsOf(file, data, problems, context);
      site.name = read.text('name') ?? '';
      site.affiliation = read.text('affiliation') ?? '';
      site.piPubmedName = read.text('piPubmedName') ?? '';
      read.noOthers();
    }
  }

  /** @type {string[]} */
  let roles = [];
  {
    const file = FILES.roles;
    const text = textOf(file);
    const data = text === undefined ? undefined : yamlOf(file, text, problems);
    if (text !== undefined && data !== undefined) {
      if (!Array.isArray(data) || data.length === 0 || !data.every((role) => typeof role === 'string' && role.trim())) {
        problems.push({ file, message: 'must be a list of roles, one per line starting with "- "' });
      } else {
        const repeated = data.filter((role, i) => data.indexOf(role) !== i);
        if (repeated.length) problems.push({ file, message: `lists "${repeated[0]}" more than once` });
        roles = data;
      }
    }
  }

  // ---------- research ----------
  const themes = [];
  for (const { path: file, id } of itemFiles(FOLDERS.themes)) {
    const markdown = markdownOf(file, files.get(file), problems);
    if (!markdown) continue;
    const read = settingsOf(file, markdown.data, problems, context);
    const theme = { id, name: read.text('name'), order: read.number('order'), body: markdown.body };
    read.noOthers();
    themes.push(theme);
  }
  // Every theme file counts, even one with a problem of its own, so its projects aren't reported as well.
  const themeIds = itemFiles(FOLDERS.themes).map(({ id }) => id);

  const projects = [];
  for (const { path: file, id } of itemFiles(FOLDERS.projects)) {
    const markdown = markdownOf(file, files.get(file), problems);
    if (!markdown) continue;
    const read = settingsOf(file, markdown.data, problems, context);
    const project = {
      id,
      title: read.text('title'),
      theme: read.choice('theme', themeIds, `theme file names in ${FOLDERS.themes}`),
      order: read.number('order'),
      figure: read.image('figure'),
      caption: read.text('caption'),
      keyPapers: read.pmids('keyPapers'),
      body: markdown.body,
    };
    read.noOthers();
    projects.push(project);
  }

  // ---------- people ----------
  const members = [];
  for (const { path: file, id } of itemFiles(FOLDERS.members)) {
    const markdown = markdownOf(file, files.get(file), problems);
    if (!markdown) continue;
    const read = settingsOf(file, markdown.data, problems, context);
    const member = {
      id,
      name: read.text('name'),
      role: read.choice('role', roles, `roles in ${FILES.roles}`),
      photo: read.image('photo'),
      email: read.email('email', { optional: true }),
      body: markdown.body,
    };
    read.noOthers();
    members.push(member);
  }

  const alumni = [];
  {
    const file = FILES.alumni;
    const text = textOf(file);
    const data = text === undefined ? undefined : yamlOf(file, text, problems);
    if (text !== undefined && data !== undefined && !Array.isArray(data)) {
      problems.push({ file, message: 'must be a list, one person per "- name:" line' });
    } else if (data) {
      data.forEach((entry, i) => {
        const where = `${file} (person ${i + 1}${isObject(entry) && entry.name ? `, ${entry.name}` : ''})`;
        if (!isObject(entry)) return void problems.push({ file: where, message: 'must start with "- name:"' });
        const read = settingsOf(where, entry, problems, context);
        const alumnus = {
          name: read.text('name'),
          now: read.text('now', { optional: true }),
          inMemoriam: read.flag('inMemoriam'),
        };
        read.noOthers();
        alumni.push(alumnus);
      });
    }
  }

  // ---------- pages ----------
  const home = { caption: '', featuredPapers: [], body: '' };
  {
    const file = FILES.home;
    const text = textOf(file);
    const markdown = text === undefined ? undefined : markdownOf(file, text, problems);
    if (markdown) {
      const read = settingsOf(file, markdown.data, problems, context);
      Object.assign(home, {
        figure: read.image('figure'),
        caption: read.text('caption'),
        featuredPapers: read.pmids('featuredPapers'),
        body: markdown.body,
      });
      read.noOthers();
    }
  }

  const contact = { email: '', address: [], body: '' };
  {
    const file = FILES.contact;
    const text = textOf(file);
    const markdown = text === undefined ? undefined : markdownOf(file, text, problems);
    if (markdown) {
      const read = settingsOf(file, markdown.data, problems, context);
      Object.assign(contact, {
        name: read.text('name', { optional: true }),
        email: read.email('email'),
        phone: read.text('phone', { optional: true }),
        address: read.lines('address', { min: 1 }),
        directionsUrl: read.url('directionsUrl', { optional: true }),
        body: markdown.body,
      });
      read.noOthers();
    }
  }

  // ---------- publications ----------
  let publications = [];
  {
    const file = FILES.publications;
    const text = textOf(file);
    if (text !== undefined) {
      let data;
      try {
        data = JSON.parse(text);
      } catch (error) {
        problems.push({ file, message: `can't be read: ${error.message}` });
      }
      if (data !== undefined && !Array.isArray(data)) problems.push({ file, message: 'must be a list of publications' });
      else if (data) {
        data.forEach((pub, i) => {
          for (const message of publicationProblems(pub)) {
            problems.push({ file, field: `publication ${pub?.id ?? i + 1}:`, message });
          }
        });
        publications = data;
      }
    }
  }

  // Every paper a page lists must be in the publication list: an unknown PMID is almost always a typo.
  if (publications.length) {
    const known = new Set(publications.map((pub) => pub.id));
    const unknown = (pmids, file, field) => {
      for (const pmid of pmids) {
        if (!known.has(pmid)) {
          problems.push({
            file,
            field,
            message: `lists PMID ${pmid}, which is not in the publication list (check for a typo, or run \`npm run publications\`)`,
          });
        }
      }
    };
    for (const project of projects) unknown(project.keyPapers, `${FOLDERS.projects}${project.id}.md`, 'keyPapers');
    unknown(home.featuredPapers, FILES.home, 'featuredPapers');
  }

  if (problems.length) throw new ContentError(problems);
  return /** @type {Content} */ ({ site, roles, themes, projects, members, alumni, home, contact, publications });
}

// ---------- what the Editor may change ----------

/** The folders the Editor puts pictures in: members' photos, project figures, the home figure. */
export const PICTURE_FOLDERS = ['content/people/current/photos/', 'content/research/figures/', 'content/pages/'];

/** The kinds of picture the site's files are, by extension (the Editor turns anything else into a JPEG first). */
export const PICTURE_TYPES = ['jpg', 'jpeg', 'png', 'webp'];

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

/** Whether `path` is where the Editor may keep a picture: in one of PICTURE_FOLDERS, plainly named, of PICTURE_TYPES. */
export function isPicturePath(path) {
  return PICTURE_FOLDERS.some(
    (folder) =>
      path.startsWith(folder) && new RegExp(`^${NAME}\\.(?:${PICTURE_TYPES.join('|')})$`).test(path.slice(folder.length)),
  );
}
