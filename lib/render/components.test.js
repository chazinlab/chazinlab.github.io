import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { citation } from './components.js';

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
