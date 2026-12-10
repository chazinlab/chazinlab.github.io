/**
 * PubMed adapter: turns a PubMed search into a clean, newest-first list of publications.
 * Uses NCBI E-utilities (esearch → esummary): https://www.ncbi.nlm.nih.gov/books/NBK25499/
 */
import { newestFirst, publicationProblems } from '../../lib/publications-model.js';

const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const BATCH_SIZE = 200;
/** Errata are corrections, not papers; preprints duplicate their published versions. */
const EXCLUDED_TYPES = ' NOT "published erratum"[pt] NOT preprint[pt]';

/** How many tries a request gets, how long each may take, and how many papers may be left out for want of a summary. */
const TRIES = 4;
const TIMEOUT_MS = 30_000;
const MAX_SKIPPED = 3;
/** Tells NCBI which tool asks, as its usage policy asks (no contact details are sent). */
const TOOL = 'chazin-lab-website';

/**
 * Whether PubMed answered with something worth asking again: busy (429), failing (5xx), or not reachable at all.
 * Anything else it refused (400, 404) would be refused again.
 */
const worthRetrying = (status) => status === 429 || status >= 500;

/**
 * Every publication matching `query`, newest first.
 * Throws if PubMed is unreachable, answers with something that is not a result, or returns a malformed record or
 * summaries for too few papers, so a bad refresh never overwrites a good list.
 * @param {string} query
 * @param {{ fetch?: typeof globalThis.fetch, pauseMs?: number, retryMs?: number }} [options]  `pauseMs` is the pause
 *   between requests: NCBI allows 3 requests a second without an API key. `retryMs` is the wait before the first
 *   retry, doubled for each after it.
 * @returns {Promise<import('../../lib/publications-model.js').Publication[]>}
 */
export async function fetchPublications(query, { fetch = globalThis.fetch, pauseMs = 400, retryMs = 1000 } = {}) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const getJson = async (url) => {
    url += `&tool=${TOOL}`;
    let failure;
    for (let attempt = 0; attempt < TRIES; attempt++) {
      if (attempt > 0) await wait(retryMs * 2 ** (attempt - 1));
      let response;
      try {
        response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (error) {
        failure = new Error(`PubMed could not be reached (${error.message}): ${url}`);
        continue;
      }
      if (!response.ok) {
        failure = new Error(`PubMed request failed (${response.status}): ${url}`);
        if (worthRetrying(response.status)) continue;
        throw failure;
      }
      try {
        return await response.json();
      } catch {
        throw new Error(`PubMed answered something unexpected (not JSON): ${url}`);
      }
    }
    throw failure;
  };

  const search = await getJson(
    `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&retmax=10000&term=${encodeURIComponent(query + EXCLUDED_TYPES)}`,
  );
  const ids = search?.esearchresult?.idlist;
  if (!Array.isArray(ids))
    throw new Error(`PubMed answered something unexpected to the search: ${JSON.stringify(search).slice(0, 200)}`);

  // Batches run one after another (not in parallel) to stay within NCBI's rate limit.
  const publications = [];
  for (let start = 0; start < ids.length; start += BATCH_SIZE) {
    if (start > 0) await wait(pauseMs);
    const batch = ids.slice(start, start + BATCH_SIZE);
    const summary = await getJson(`${EUTILS}/esummary.fcgi?db=pubmed&retmode=json&id=${batch.join(',')}`);
    if (!summary?.result)
      throw new Error(`PubMed answered something unexpected to the summaries: ${JSON.stringify(summary).slice(0, 200)}`);
    for (const id of batch) {
      const record = summary.result[id];
      // a withdrawn or unavailable PMID has no record, or one that is only an error ("cannot get document summary")
      if (record && !record.error) publications.push(toPublication(record));
    }
  }
  const skipped = ids.length - publications.length;
  if (skipped > MAX_SKIPPED) {
    throw new Error(
      `PubMed gave no summary for ${skipped} of the ${ids.length} papers it found, so the list would be incomplete.`,
    );
  }

  return publications.sort(newestFirst);
}

/**
 * Why a refresh should not replace `previous` with `next`, or null when it may. A list that has lost more than a few
 * papers (more than 2%, and more than 3) almost always means PubMed answered only in part, not that papers were removed.
 * @param {{ id: string }[]} previous
 * @param {{ id: string }[]} next
 */
export function checkRefresh(previous, next) {
  if (next.length === 0) return `PubMed returned no papers, where the list has ${previous.length}.`;
  const lost = previous.length - next.length;
  if (lost > MAX_SKIPPED && lost > previous.length * 0.02)
    return `The list has ${previous.length} papers and PubMed now returns ${next.length}: that many fewer is more likely a partial answer than papers removed.`;
  return null;
}

/**
 * One esummary record (keyed by PMID in its response) as a Publication.
 * Its `sortpubdate` is written "2026/10/24 00:00".
 */
function toPublication(record) {
  const articleId = (type) => record.articleids?.find((a) => a.idtype === type)?.value ?? null;
  const publication = {
    id: record.uid,
    title: plainText(record.title ?? ''),
    authors: (record.authors ?? []).map((a) => a.name),
    journal: record.source,
    journalTitle: record.fulljournalname,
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
