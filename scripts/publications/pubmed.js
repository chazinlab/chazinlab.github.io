/**
 * PubMed adapter: turns a PubMed search into a clean, newest-first list of publications.
 * Uses NCBI E-utilities (esearch → esummary): https://www.ncbi.nlm.nih.gov/books/NBK25499/
 */
import { newestFirst, publicationProblems } from '../../lib/publications-model.js';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const BATCH_SIZE = 200;
/** Errata are corrections, not papers; preprints duplicate their published versions. */
const EXCLUDED_TYPES = ' NOT "published erratum"[pt] NOT preprint[pt]';

/**
 * Every publication matching `query`, newest first.
 * Throws if PubMed is unreachable or returns a malformed record, so a bad refresh never overwrites a good list.
 * @param {string} query
 * @param {{ fetch?: typeof globalThis.fetch, pauseMs?: number }} [options]  `pauseMs` is the pause between requests:
 *   NCBI allows 3 requests a second without an API key
 * @returns {Promise<import('../../lib/publications-model.js').Publication[]>}
 */
export async function fetchPublications(query, { fetch = globalThis.fetch, pauseMs = 400 } = {}) {
  const getJson = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`PubMed request failed (${response.status}): ${url}`);
    return response.json();
  };

  const search = await getJson(
    `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=10000&term=${encodeURIComponent(query + EXCLUDED_TYPES)}`,
  );
  const ids = search.esearchresult.idlist;

  // Batches run one after another (not in parallel) to stay within NCBI's rate limit.
  const publications = [];
  for (let start = 0; start < ids.length; start += BATCH_SIZE) {
    if (start > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    const batch = ids.slice(start, start + BATCH_SIZE);
    const summary = await getJson(`${EUTILS}/esummary.fcgi?db=pubmed&retmode=json&id=${batch.join(',')}`);
    for (const id of batch) {
      const record = summary.result[id];
      if (record) publications.push(toPublication(record));
    }
  }

  return publications.sort(newestFirst);
}

/**
 * One esummary record (keyed by PMID in its response; a withdrawn or unavailable PMID has none) as a Publication.
 * Its `sortpubdate` is written "2026/10/24 00:00".
 */
function toPublication(record) {
  const articleId = (type) => record.articleids?.find((a) => a.idtype === type)?.value ?? null;
  const publication = {
    id: record.uid,
    title: plainText(record.title ?? ''),
    authors: (record.authors ?? []).map((a) => a.name),
    journal: record.source,
    date: String(record.sortpubdate ?? '')
      .slice(0, 10)
      .replaceAll('/', '-'),
    volume: record.volume,
    issue: record.issue,
    pages: record.pages,
    doi: articleId('doi'),
    pmcid: articleId('pmc'),
  };
  const problems = publicationProblems(publication);
  if (problems.length) throw new Error(`PubMed record ${record.uid} is malformed:\n  ${problems.join('\n  ')}`);
  return publication;
}

/** Titles can contain markup such as <i>E. coli</i> or &amp; — keep only the text. */
function plainText(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .trim();
}
