import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRefresh, fetchPublications } from './pubmed.js';

/**
 * A stand-in for PubMed: answers esearch and esummary from fixed data.
 * `ids` is what esearch reports; by default, every record's PMID.
 */
function fakePubMed(records, ids = Object.keys(records)) {
  const requests = [];
  const fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    const body = url.includes('esearch') ? { esearchresult: { idlist: ids } } : { result: records };
    return new Response(JSON.stringify(body));
  };
  return { fetch, requests };
}

const record = (uid, overrides = {}) => ({
  uid,
  title: 'A title.',
  authors: [{ name: 'Smith J' }, { name: 'Chazin WJ' }],
  source: 'J Biol Chem',
  fulljournalname: 'The Journal of biological chemistry',
  sortpubdate: '2024/03/15 00:00',
  volume: '300',
  issue: '4',
  pages: '105-12',
  articleids: [{ idtype: 'pubmed', value: uid }],
  ...overrides,
});

test('normalizes PubMed records into publications', async () => {
  const { fetch } = fakePubMed({
    111: record('111', {
      title: 'Zinc binding by <i>S100A9</i> &amp; calprotectin.',
      articleids: [
        { idtype: 'doi', value: '10.1000/xyz' },
        { idtype: 'pmc', value: 'PMC123' },
      ],
    }),
  });

  const [pub] = await fetchPublications('Chazin WJ[Author]', { fetch, pauseMs: 0 });

  assert.deepEqual(pub, {
    id: '111',
    title: 'Zinc binding by S100A9 & calprotectin.',
    authors: ['Smith J', 'Chazin WJ'],
    journal: 'J Biol Chem',
    journalTitle: 'The Journal of biological chemistry',
    date: '2024-03-15',
    volume: '300',
    issue: '4',
    pages: '105-12',
    doi: '10.1000/xyz',
    pmcid: 'PMC123',
  });
});

test('missing DOI and PMC links become null', async () => {
  const { fetch } = fakePubMed({ 111: record('111') });
  const [pub] = await fetchPublications('q', { fetch, pauseMs: 0 });
  assert.equal(pub.doi, null);
  assert.equal(pub.pmcid, null);
});

test('sorts newest first', async () => {
  const { fetch } = fakePubMed({
    1: record('1', { sortpubdate: '2019/01/01 00:00' }),
    2: record('2', { sortpubdate: '2025/06/01 00:00' }),
    3: record('3', { sortpubdate: '2021/01/01 00:00' }),
  });
  const pubs = await fetchPublications('q', { fetch, pauseMs: 0 });
  assert.deepEqual(
    pubs.map((p) => p.id),
    ['2', '3', '1'],
  );
});

test('excludes errata and preprints in the search itself', async () => {
  const { fetch, requests } = fakePubMed({});
  await fetchPublications('Chazin WJ[Author]', { fetch, pauseMs: 0 });
  const term = decodeURIComponent(new URL(requests[0]).searchParams.get('term') ?? '');
  assert.equal(term, 'Chazin WJ[Author] NOT "published erratum"[pt] NOT preprint[pt]');
});

test('skips PMIDs that PubMed returns no summary for (e.g. withdrawn papers)', async () => {
  const { fetch } = fakePubMed({ 111: record('111') }, ['111', '999']);
  const pubs = await fetchPublications('q', { fetch, pauseMs: 0 });
  assert.deepEqual(
    pubs.map((p) => p.id),
    ['111'],
  );
});

test('rejects a malformed record instead of saving bad data', async () => {
  const { fetch } = fakePubMed({ 111: record('111', { sortpubdate: '' }) });
  await assert.rejects(fetchPublications('q', { fetch, pauseMs: 0 }), /PubMed record 111 is malformed/);
});

test('requests summaries in batches of 200', async () => {
  const records = Object.fromEntries(Array.from({ length: 450 }, (_, i) => [String(i + 1), record(String(i + 1))]));
  const { fetch, requests } = fakePubMed(records);
  const pubs = await fetchPublications('q', { fetch, pauseMs: 0 });
  assert.equal(pubs.length, 450);
  assert.equal(requests.filter((url) => url.includes('esummary')).length, 3);
});

test('skips the record PubMed answers a withdrawn PMID with: an error, not a paper', async () => {
  const { fetch } = fakePubMed({ 111: record('111'), 999: { uid: '999', error: 'cannot get document summary' } }, [
    '111',
    '999',
  ]);
  const pubs = await fetchPublications('q', { fetch, pauseMs: 0 });
  assert.deepEqual(
    pubs.map((p) => p.id),
    ['111'],
  );
});

test('refuses a list that is missing several papers, rather than quietly saving fewer', async () => {
  const ids = ['1', '2', '3', '4', '5'];
  const { fetch } = fakePubMed({ 1: record('1') }, ids);
  await assert.rejects(fetchPublications('q', { fetch, pauseMs: 0 }), /no summary for 4 of the 5 papers/);
});

/** A PubMed that answers each request from `answers` in turn: a Response, or an Error to throw. */
function flaky(answers) {
  const calls = [];
  const fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const next = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (next instanceof Error) throw next;
    return next();
  };
  return { fetch, calls };
}
const search =
  (ids = []) =>
  () =>
    new Response(JSON.stringify({ esearchresult: { idlist: ids } }));

test('tries again when PubMed is busy, fails, or cannot be reached, and then succeeds', async () => {
  const { fetch, calls } = flaky([
    () => new Response('slow down', { status: 429 }),
    new TypeError('fetch failed'),
    () => new Response('oops', { status: 503 }),
    search(),
  ]);
  assert.deepEqual(await fetchPublications('q', { fetch, pauseMs: 0, retryMs: 0 }), []);
  assert.equal(calls.length, 4);
});

test('gives up after a few tries, naming what PubMed said', async () => {
  const { fetch, calls } = flaky([() => new Response('', { status: 500 })]);
  await assert.rejects(fetchPublications('q', { fetch, pauseMs: 0, retryMs: 0 }), /PubMed request failed \(500\)/);
  assert.equal(calls.length, 4);
});

test('does not retry a request PubMed refused for good', async () => {
  const { fetch, calls } = flaky([() => new Response('', { status: 400 })]);
  await assert.rejects(fetchPublications('q', { fetch, pauseMs: 0, retryMs: 0 }), /\(400\)/);
  assert.equal(calls.length, 1);
});

test('every request has a time limit, and says which tool asks', async () => {
  const { fetch, calls } = flaky([search()]);
  await fetchPublications('q', { fetch, pauseMs: 0 });
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.equal(new URL(calls[0].url).searchParams.get('tool'), 'chazin-lab-website');
});

test('says plainly when PubMed answers with something that is not a search result', async () => {
  for (const body of ['{"ERROR":"Unable to obtain query #1"}', '<html>Down for maintenance</html>']) {
    const { fetch } = flaky([() => new Response(body)]);
    await assert.rejects(
      fetchPublications('q', { fetch, pauseMs: 0, retryMs: 0 }),
      /PubMed answered something unexpected/,
      body,
    );
  }
});

test('a refresh may not quietly shrink the list', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
  assert.equal(checkRefresh(list(300), list(305)), null);
  assert.equal(checkRefresh(list(300), list(298)), null);
  assert.equal(checkRefresh([], list(5)), null);
  assert.match(checkRefresh(list(300), list(250)), /300 papers.*250/);
  assert.match(checkRefresh(list(300), []), /no papers/);
});
