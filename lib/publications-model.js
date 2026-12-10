/**
 * What a publication is and how the site lists, cites and searches publications.
 * Shared by the website and scripts/fetch-publications.js.
 */

/**
 * One paper in data/publications.json, written by scripts/fetch-publications.js.
 * @typedef {object} Publication
 * @property {string} id  PubMed ID (PMID)
 * @property {string} title
 * @property {string[]} authors  in PubMed citation style, e.g. "Chazin WJ"
 * @property {string} journal  PubMed's abbreviation, without dots, e.g. "J Biol Chem"
 * @property {string} [journalTitle]  the journal's full name; lists saved before it was kept have none
 * @property {string} date  YYYY-MM-DD
 * @property {string} volume
 * @property {string} issue
 * @property {string} pages
 * @property {string | null} doi
 * @property {string | null} pmcid
 */

/** What is wrong with `value` as a Publication, one line each; empty when nothing is. */
export function publicationProblems(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['is not a publication'];
  const problems = [];
  for (const field of ['id', 'title', 'journal', 'volume', 'issue', 'pages']) {
    if (typeof value[field] !== 'string') problems.push(`${field} must be text`);
  }
  if (!Array.isArray(value.authors) || !value.authors.every((author) => typeof author === 'string')) {
    problems.push('authors must be a list of names');
  }
  if (typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date) || Number.isNaN(Date.parse(value.date))) {
    problems.push('date must be a day, written YYYY-MM-DD');
  }
  if (value.journalTitle !== undefined && typeof value.journalTitle !== 'string') {
    problems.push('journalTitle must be text');
  }
  for (const field of ['doi', 'pmcid']) {
    if (value[field] !== null && typeof value[field] !== 'string') problems.push(`${field} must be text or null`);
  }
  return problems;
}

/** How many recent publications the home page shows until featured papers are chosen. */
const HOME_COUNT = 5;

/**
 * Sort comparator: newest first; same-day papers by PMID, newest first.
 * @param {Publication} a
 * @param {Publication} b
 */
export const newestFirst = (a, b) => b.date.localeCompare(a.date) || Number(b.id) - Number(a.id);

/** @param {Publication} pub */
export const yearOf = (pub) => Number(pub.date.slice(0, 4));

/**
 * Publications grouped by year, newest year first and newest first within a year.
 * @param {readonly Publication[]} publications
 * @returns {{ year: number, publications: Publication[] }[]}
 */
export function groupByYear(publications) {
  const groups = Map.groupBy(publications.toSorted(newestFirst), yearOf);
  return [...groups].map(([year, group]) => ({ year, publications: group }));
}

/**
 * @callback FindByPmid  Give it PMIDs, get the publications in that order.
 * @param {readonly string[]} pmids
 * @returns {Publication[]}
 */

/**
 * A lookup of publications by PMID. Every PMID a content file lists is one in the list: lib/content.js readContent
 * turns down any other (almost always a typo) before a page is made.
 * @param {readonly Publication[]} publications
 * @returns {FindByPmid}
 */
export function findByPmid(publications) {
  const byId = new Map(publications.map((pub) => [pub.id, pub]));
  return (pmids) => pmids.map((pmid) => byId.get(pmid));
}

/**
 * The home-page list: the featured papers, or the most recent ones until any are chosen.
 * @param {readonly Publication[]} publications
 * @param {readonly string[]} featuredPmids
 * @returns {{ heading: string, publications: Publication[] }}
 */
export function featured(publications, featuredPmids) {
  return featuredPmids.length > 0
    ? { heading: 'Featured Publications', publications: findByPmid(publications)(featuredPmids) }
    : { heading: 'Recent Publications', publications: publications.toSorted(newestFirst).slice(0, HOME_COUNT) };
}

/**
 * Whether an author, as written in a PubMed author list, is the PI (shown in bold in citations): only the exact name
 * the site settings give (content/site.yaml piPubmedName) counts.
 * @param {string} author
 * @param {string} piPubmedName
 */
export const isPi = (author, piPubmedName) => author === piPubmedName;

/**
 * Year, volume, issue and pages in PubMed's citation style, e.g. "2024;300(4):105-12." (parts are left out when
 * PubMed has none).
 * @param {Publication} pub
 */
export function citationSource(pub) {
  let source = String(yearOf(pub));
  if (pub.volume || pub.issue) source += `;${pub.volume}`;
  if (pub.issue) source += `(${pub.issue})`;
  if (pub.pages) source += `:${pub.pages}`;
  return source + '.';
}

/**
 * An author as Nature writes one: "Chazin WJ" becomes "Chazin, W. J.", and "George AL Jr" becomes
 * "George, A. L. Jr". A name without initials (a group of authors) is left as it is.
 * @param {string} author  in PubMed citation style
 */
export function natureAuthor(author) {
  const match = author.match(/^(.+?) (\p{Lu}(?:-?\p{Lu})*)( (?:Jr|Sr|\d+(?:st|nd|rd|th)))?$/u);
  if (!match) return author;
  const [, surname, initials, suffix = ''] = match;
  return `${surname}, ${initials.replace(/\p{Lu}/gu, '$&.').replace(/\.(?=\p{Lu})/gu, '. ')}${suffix}`;
}

/** Nature names every author of a paper with up to this many, and only the first of a paper with more. */
const NATURE_AUTHORS = 5;

/**
 * The authors a Nature citation names, as PubMed writes them, and whether "et al." stands for the rest.
 * @param {readonly string[]} authors
 */
export const natureAuthors = (authors) =>
  authors.length > NATURE_AUTHORS ? { named: authors.slice(0, 1), etAl: true } : { named: [...authors], etAl: false };

/**
 * A journal's abbreviation with the dots Nature puts after each shortened word: "J Biol Chem" becomes
 * "J. Biol. Chem.". A word that is whole in the journal's full name ("Cell", "ACS") gets none. Without the full
 * name there is no telling which is which, so the abbreviation is left as it is.
 * @param {Publication} pub
 */
export function natureJournal({ journal, journalTitle }) {
  if (!journalTitle) return journal;
  const words = (text) => text.match(/\p{L}+/gu) ?? [];
  const whole = new Set(words(journalTitle.toLowerCase()));
  return journal.replace(/\p{L}+/gu, (word) => (whole.has(word.toLowerCase()) ? word : `${word}.`));
}

/**
 * Pages as Nature writes them: an en dash, and the last page in full ("105-12" becomes "105–112").
 * @param {string} pages
 */
export function naturePages(pages) {
  return pages.replace(/\b([A-Z]?)(\d+)-([A-Z]?)(\d+)/g, (_, prefix, first, lastPrefix, last) => {
    const full = last.length < first.length ? first.slice(0, first.length - last.length) + last : last;
    return `${prefix}${first}–${lastPrefix || prefix}${full}`;
  });
}

/**
 * Everything the Publications page search matches against, in lower case.
 * @param {Publication} pub
 */
export const searchText = (pub) => [pub.title, ...pub.authors, pub.journal, yearOf(pub), pub.id].join(' ').toLowerCase();
