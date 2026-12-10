import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { citation, keyPaperCitation } from './components.js';

const paper = (doi) => ({
  id: '1',
  title: 'A title.',
  authors: ['Chazin WJ'],
  journal: 'J Biol Chem',
  date: '2024-03-15',
  volume: '1',
  issue: '',
  pages: '',
  doi,
  pmcid: null,
});
const doiLink = (doi) => String(citation(paper(doi), 'Chazin WJ')).match(/href="(https:\/\/doi\.org\/[^"]*)"/)?.[1];

test('a DOI with characters that end or change a web address still links to its own paper', () => {
  assert.equal(doiLink('10.1000/a#b?c d%e'), 'https://doi.org/10.1000/a%23b%3Fc%20d%25e');
  assert.equal(doiLink('10.1002/(SICI)1097-0258<x>'), 'https://doi.org/10.1002/(SICI)1097-0258%3Cx%3E');
});

test('every DOI in the publication list links exactly as it is written', () => {
  const list = JSON.parse(readFileSync(new URL('../../data/publications.json', import.meta.url), 'utf8'));
  for (const { doi } of list.filter((pub) => pub.doi)) assert.equal(doiLink(doi), `https://doi.org/${doi}`, doi);
});

const keyPaper = (changes) => String(keyPaperCitation({ ...paper('10.1000/x'), ...changes }, 'Chazin WJ'));
/** What a reader sees. */
const text = (markup) => markup.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&');

test('a key paper reads as a Nature citation, with the PI in bold and the title linking to the paper', () => {
  const markup = keyPaper({
    authors: ['Smith J', 'Chazin WJ', 'Doe AB'],
    journalTitle: 'The Journal of biological chemistry',
    volume: '300',
    pages: '105-12',
  });
  assert.equal(text(markup), 'Smith, J., Chazin, W. J. & Doe, A. B. A title. J. Biol. Chem. 300, 105–112 (2024).');
  assert.match(markup, /<strong>Chazin, W\. J\.<\/strong>/);
  assert.match(markup, /<a href="https:\/\/doi\.org\/10\.1000\/x">A title\.<\/a>/);
});

test('a key paper with many authors, no volume or pages and no DOI is still a whole citation', () => {
  const markup = keyPaper({ authors: ['A A', 'B B', 'C C', 'D D', 'E E', 'Chazin WJ'], volume: '', doi: null });
  assert.equal(text(markup), 'A, A. et al. A title. J Biol Chem (2024).');
  assert.match(markup, /href="https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/1\/"/);
});
