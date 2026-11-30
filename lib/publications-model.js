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
 * @property {string} journal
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
const yearOf = (pub) => Number(pub.date.slice(0, 4));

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
 * @callback FindByPmid  Give it PMIDs and where they are listed, get the publications in that order.
 * @param {readonly string[]} pmids
 * @param {string} listedIn
 * @returns {Publication[]}
 */

/**
 * A lookup of publications by PMID. An unknown PMID throws, which stops the build: it is almost always a typo in a
 * content file.
 * @param {readonly Publication[]} publications
 * @returns {FindByPmid}
 */
export function findByPmid(publications) {
  const byId = new Map(publications.map((pub) => [pub.id, pub]));
  return (pmids, listedIn) =>
    pmids.map((pmid) => {
      const pub = byId.get(pmid);
      if (!pub) {
        throw new Error(
          `PMID ${pmid}, listed in ${listedIn}, is not in the publication list. Check for a typo, or run \`npm run publications\`.`,
        );
      }
      return pub;
    });
}

/**
 * The home-page list: the featured papers, or the most recent ones until any are chosen.
 * @param {readonly Publication[]} publications
 * @param {readonly string[]} featuredPmids
 * @param {string} listedIn  where the featured papers are chosen, for a message about one that is not in the list
 * @returns {{ heading: string, publications: Publication[] }}
 */
export function featured(publications, featuredPmids, listedIn) {
  return featuredPmids.length > 0
    ? {
        heading: 'Featured Publications',
        publications: findByPmid(publications)(featuredPmids, listedIn),
      }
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
 * Everything the Publications page search matches against, in lower case.
 * @param {Publication} pub
 */
export const searchText = (pub) => [pub.title, ...pub.authors, pub.journal, yearOf(pub), pub.id].join(' ').toLowerCase();
