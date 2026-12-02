/**
 * The Markdown text of content files (the part below the ---), as HTML.
 *
 * Written the way Astro wrote it before the site left Astro, so pages look the same: GitHub-flavoured Markdown, smart
 * punctuation ("quotes" → “quotes”, -- → –), and an id on every heading made the way GitHub makes them, so a
 * heading can be linked to (#graduate-students).
 *
 * Pure, with nothing from Node, so the Editor renders the Draft with the same code.
 */
import GithubSlugger from 'github-slugger';
import { Marked } from 'marked';
import { markedSmartypants } from 'marked-smartypants';
import { escape, raw } from './html.js';

/** One Markdown text as HTML. Each text has its own heading ids: two pages may both have #graduate-students. */
export function renderMarkdown(text) {
  const slugger = new GithubSlugger();
  // the page's own <main id="main"> (the skip link's target) is taken
  slugger.slug('main');
  const marked = new Marked({ gfm: true, async: false }, markedSmartypants(), {
    renderer: {
      // HTML written in the text is shown as text: a script in a bio would run on the public pages, as whoever views them
      html: ({ text }) => escape(text),
      // a link or picture to anything but a web, mail, phone, relative or in-page address (javascript:, data:) is only its text
      link(token) {
        return isSafeAddress(token.href) ? false : this.parser.parseInline(token.tokens);
      },
      image(token) {
        return isSafeAddress(token.href) ? false : escape(token.text);
      },
      heading({ tokens, depth }) {
        const inline = this.parser.parseInline(tokens);
        // The id is made from the heading's text as it reads, as Astro made it: no markup, smart punctuation.
        // a heading with no letters or digits (only punctuation or an emoji) still has an id
        const id = slugger.slug(plainText(characters(inline))) || slugger.slug('section');
        return `<h${depth} id="${id}">${inline}</h${depth}>\n`;
      },
    },
  });
  return raw(characters(/** @type {string} */ (marked.parse(text))));
}

/** Schemes a link may use; an address with none is relative or in the page, and stays on the site. */
const SCHEMES = ['http', 'https', 'mailto', 'tel'];

/** Whether `href` goes somewhere a link may go. Browsers ignore spaces and control characters inside a scheme (java\tscript:). */
function isSafeAddress(href) {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(href.replace(/[\u0000-\u0020]/g, ''));
  return !scheme || SCHEMES.includes(scheme[1].toLowerCase());
}

/** The punctuation smart punctuation writes as numbered entities (&#8217;), and the character each stands for. */
const SMART = { 8211: '–', 8212: '—', 8216: '‘', 8217: '’', 8220: '“', 8221: '”', 8230: '…' };

/** `html` with smart punctuation written as characters, as Astro wrote it: The lab’s, not The lab&#8217;s. */
const characters = (html) => html.replace(/&#(8211|8212|8216|8217|8220|8221|8230);/g, (_, code) => SMART[code]);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

/** The text of a piece of HTML, without its markup. */
const plainText = (html) => html.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);
