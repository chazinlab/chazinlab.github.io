/**
 * Writing HTML from JavaScript: the one way every page of the site is put together.
 *
 *   html`<p class="role">${member.role}</p>`
 *
 * Every value placed in an html`` template is escaped, so text from a content file can never become markup, unless
 * it is itself the result of html`` or raw() (rendered Markdown, a finished component). Arrays are joined, and
 * null, undefined and false leave nothing, so `${list.map(...)}` and `${cond && html`...`}` read naturally.
 *
 * A template's own text loses each line break and the indentation after it, so templates can be laid out over
 * several lines while the page comes out as compact as Astro wrote it. Where a space is meant at the end of a
 * line, write it before the line break: `${a}, ${b}` stays as it is. Values are never touched.
 *
 * Pure, with nothing from Node, so the Editor runs the same code in the browser.
 */

/** HTML that is already safe to place on a page as it is. */
class Html {
  /** @param {string} value */
  constructor(value) {
    this.value = value;
  }

  toString() {
    return this.value;
  }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** `text` with the five characters that mean something in HTML written as entities. */
export const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ESCAPES[char]);

/** Marks `markup` as finished HTML, to be placed on a page unescaped. Only for markup the site made itself. */
export const raw = (markup) => new Html(String(markup));

/** Whether `value` is finished HTML (made by html`` or raw()). */
export const isHtml = (value) => value instanceof Html;

/** @returns {string} */
function place(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof Html) return value.value;
  if (Array.isArray(value)) return value.map(place).join('');
  return escape(value);
}

/** Line breaks and the indentation after them, in a template's own text. */
const LAYOUT = /\n\s*/g;

/**
 * @param {TemplateStringsArray} strings
 * @param {...unknown} values
 * @returns {Html}
 */
export function html(strings, ...values) {
  let out = strings[0].replace(LAYOUT, '');
  values.forEach((value, i) => {
    out += place(value) + strings[i + 1].replace(LAYOUT, '');
  });
  return new Html(out);
}

/**
 * HTML attributes from an object, in its order: `<img${attrs({ src, alt, loading: 'lazy' })}>`.
 * An attribute whose value is null, undefined or false is left out; true writes it bare (`hidden`).
 */
export function attrs(attributes) {
  return raw(
    Object.entries(attributes)
      .filter(([, value]) => value !== null && value !== undefined && value !== false)
      .map(([name, value]) => (value === true ? ` ${name}` : ` ${name}="${escape(value)}"`))
      .join(''),
  );
}
