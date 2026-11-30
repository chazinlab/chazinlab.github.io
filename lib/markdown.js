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
import { raw } from './html.js';

/** One Markdown text as HTML. Each text has its own heading ids: two pages may both have #graduate-students. */
export function renderMarkdown(text) {
  const slugger = new GithubSlugger();
  const marked = new Marked({ gfm: true, async: false }, markedSmartypants(), {
    renderer: {
      heading({ tokens, depth }) {
        const inline = this.parser.parseInline(tokens);
        // The id is made from the heading's text as it reads, as Astro made it: no markup, smart punctuation.
        const id = slugger.slug(plainText(characters(inline)));
        return `<h${depth} id="${id}">${inline}</h${depth}>\n`;
      },
    },
  });
  return raw(characters(/** @type {string} */ (marked.parse(text))));
}

/** The punctuation smart punctuation writes as numbered entities (&#8217;), and the character each stands for. */
const SMART = { 8211: '–', 8212: '—', 8216: '‘', 8217: '’', 8220: '“', 8221: '”', 8230: '…' };

/** `html` with smart punctuation written as characters, as Astro wrote it: The lab’s, not The lab&#8217;s. */
const characters = (html) => html.replace(/&#(8211|8212|8216|8217|8220|8221|8230);/g, (_, code) => SMART[code]);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };

/** The text of a piece of HTML, without its markup. */
const plainText = (html) => html.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);
