/**
 * Front matter: the settings between two `---` lines at the top of a Markdown content file, and the text after them;
 * read for the build and the Editor, and written by the Editor's changes (edit/changes.js) so that a change shows in
 * git as just what was edited. Pure, with nothing from Node, so the Editor reads the Draft with the same code.
 */
import { isScalar, isSeq, parse as parseYaml, parseDocument } from 'yaml';

const OPENING = /^---[ \t]*\r?\n/;
const CLOSING = /^---[ \t]*$/m;

/**
 * The parts of a Markdown file's text: `yaml` the settings as written, `body` the text after the closing ---.
 * A file without settings is all body.
 */
export function splitFrontMatter(text) {
  // an editor may save a byte-order mark first, which would hide the opening --- line
  text = text.replace(/^\uFEFF/, '');
  const opening = text.match(OPENING);
  if (!opening) return { yaml: '', body: text };
  const rest = text.slice(opening[0].length);
  // The closing line may be the very next one (no settings).
  const closing = rest.match(CLOSING);
  if (!closing) throw new Error('the settings at the top have no closing --- line');
  return {
    yaml: rest.slice(0, closing.index),
    body: rest.slice(closing.index + closing[0].length).replace(/^\r?\n/, ''),
  };
}

/** A Markdown file's settings (`data`, {} when it has none) and the text below them (`body`). Throws if the settings can't be read. */
export function readFrontMatter(text) {
  const { yaml, body } = splitFrontMatter(text);
  const data = yaml.trim() ? parseYaml(yaml) : {};
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('the settings at the top must be written as name: value, one per line');
  }
  return { data, body };
}

/**
 * A YAML text with `change(doc)` made to it, through the yaml library's Document, so everything the change doesn't
 * touch stays as it was written: comments, the order of settings, quotes.
 * @param {string} text
 * @param {(doc: import('yaml').Document) => void} change
 */
export function editYaml(text, change) {
  const doc = parseDocument(text);
  if (doc.errors.length) throw doc.errors[0];
  change(doc);
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false, singleQuote: true });
}

/**
 * Sets the setting `key` of a YAML document to `value`, keeping how it was written where it can: a value written in
 * quotes stays in quotes, a list written [1, 2] stays that way. `undefined` removes the setting. A new list of
 * numbers (PubMed IDs) is written on one line, [38500596, 38466836]; a new list of text one item per line.
 * @param {import('yaml').Document | import('yaml').YAMLMap} target
 */
export function setSetting(doc, key, value, target = doc) {
  if (value === undefined) {
    target.delete(key);
    return;
  }
  const existing = target.get(key, true);
  if (isScalar(existing) && !Array.isArray(value) && (typeof value !== 'object' || value === null)) {
    existing.value = value;
    return;
  }
  const node = doc.createNode(value);
  if (isSeq(node)) node.flow = isSeq(existing) ? Boolean(existing.flow) : value.every((item) => typeof item === 'number');
  target.set(key, node);
}

/**
 * A Markdown file's text with its settings and text changed: `settings` maps each setting to its new value
 * (undefined removes it, see setSetting), and `body`, when given, replaces the text below the settings.
 * @param {string} text
 * @param {{ settings?: Record<string, unknown>, body?: string }} changes
 */
export function editMarkdown(text, { settings = {}, body } = {}) {
  const parts = splitFrontMatter(text);
  const yaml = editYaml(parts.yaml, (doc) => {
    for (const [key, value] of Object.entries(settings)) setSetting(doc, key, value);
  });
  return writeMarkdown(yaml, body === undefined ? parts.body : body);
}

/**
 * A Markdown file's text from its settings (YAML) and the text below them, laid out as the content files are: the
 * settings between --- lines, a blank line, then the text.
 */
export function writeMarkdown(yaml, body) {
  const settings = yaml.trim() ? `${yaml.trimEnd()}\n` : '';
  const text = body.trim();
  return `---\n${settings}---\n${text ? `\n${text}\n` : ''}`;
}
