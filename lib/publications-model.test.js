import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  citationSource,
  featured,
  findByPmid,
  groupByYear,
  isPi,
  natureAuthor,
  natureAuthors,
  natureJournal,
  naturePages,
  publicationProblems,
  searchText,
} from './publications-model.js';

const publication = (id, overrides = {}) => ({
  id,
  title: 'A title.',
  authors: ['Smith J', 'Chazin WJ'],
  journal: 'J Biol Chem',
  date: '2024-03-15',
  volume: '300',
  issue: '4',
  pages: '105-12',
  doi: null,
  pmcid: null,
  ...overrides,
});

const ids = (publications) => publications.map((pub) => pub.id);

test('groups publications by year, newest year and newest paper first', () => {
  const groups = groupByYear([
    publication('1', { date: '2023-06-01' }),
    publication('2', { date: '2024-01-10' }),
    publication('3', { date: '2024-11-30' }),
    publication('4', { date: '2022-02-02' }),
  ]);

  assert.deepEqual(
    groups.map((group) => [group.year, ids(group.publications)]),
    [
      [2024, ['3', '2']],
      [2023, ['1']],
      [2022, ['4']],
    ],
  );
});

test('finds publications by PMID in the order asked for', () => {
  const find = findByPmid([publication('1'), publication('2'), publication('3')]);

  assert.deepEqual(ids(find(['3', '1'])), ['3', '1']);
});

test('the home page shows the featured papers in the order chosen', () => {
  const list = featured([publication('1'), publication('2'), publication('3')], ['2', '3']);

  assert.equal(list.heading, 'Featured Publications');
  assert.deepEqual(ids(list.publications), ['2', '3']);
});

test('the home page shows the five most recent papers until any are featured', () => {
  const sixPapers = ['1', '2', '3', '4', '5', '6'].map((id) => publication(id, { date: `2024-01-0${id}` }));

  const list = featured(sixPapers, []);

  assert.equal(list.heading, 'Recent Publications');
  assert.deepEqual(ids(list.publications), ['6', '5', '4', '3', '2']);
});

test('only the PI, exactly as the site settings write the name, counts as the PI', () => {
  assert.equal(isPi('Chazin WJ', 'Chazin WJ'), true);
  assert.equal(isPi('Chazin W', 'Chazin WJ'), false);
  assert.equal(isPi('Smith J', 'Chazin WJ'), false);
});

test('writes the source in PubMed citation style, leaving out parts PubMed does not have', () => {
  assert.equal(citationSource(publication('1')), '2024;300(4):105-12.');
  assert.equal(citationSource(publication('1', { issue: '' })), '2024;300:105-12.');
  assert.equal(citationSource(publication('1', { volume: '', issue: '4' })), '2024;(4):105-12.');
  assert.equal(citationSource(publication('1', { volume: '', issue: '' })), '2024:105-12.');
  assert.equal(citationSource(publication('1', { volume: '', issue: '', pages: '' })), '2024.');
});

test('a publication from PubMed passes the publication rules; a malformed one is named field by field', () => {
  assert.deepEqual(publicationProblems(publication('1')), []);
  assert.deepEqual(publicationProblems(publication('1', { date: '2024/03/15', authors: 'Smith J', doi: 4 })), [
    'authors must be a list of names',
    'date must be a day, written YYYY-MM-DD',
    'doi must be text or null',
  ]);
});

test('search text holds the title, authors, journal, year and PMID in lower case', () => {
  assert.equal(searchText(publication('42')), 'a title. smith j chazin wj j biol chem 2024 42');
});

test('writes an author as Nature does', () => {
  assert.equal(natureAuthor('Chazin WJ'), 'Chazin, W. J.');
  assert.equal(natureAuthor('Jobson M-E'), 'Jobson, M.-E.');
  assert.equal(natureAuthor('George AL Jr'), 'George, A. L. Jr');
  assert.equal(natureAuthor('Palmer AG 3rd'), 'Palmer, A. G. 3rd');
  assert.equal(natureAuthor('van der Berg É'), 'van der Berg, É.');
  assert.equal(natureAuthor('New Collective Author'), 'New Collective Author');
});

test('names up to five authors, and only the first of more', () => {
  const five = ['A A', 'B B', 'C C', 'D D', 'E E'];
  assert.deepEqual(natureAuthors(five), { named: five, etAl: false });
  assert.deepEqual(natureAuthors([...five, 'F F']), { named: ['A A'], etAl: true });
});

test('dots the shortened words of a journal name, and no others', () => {
  const dotted = (journal, journalTitle) => natureJournal(publication('1', { journal, journalTitle }));
  assert.equal(dotted('J Biol Chem', 'The Journal of biological chemistry'), 'J. Biol. Chem.');
  assert.equal(dotted('Nat Struct Mol Biol', 'Nature structural & molecular biology'), 'Nat. Struct. Mol. Biol.');
  assert.equal(dotted('Nucleic Acids Res', 'Nucleic acids research'), 'Nucleic Acids Res.');
  assert.equal(dotted('DNA Repair (Amst)', 'DNA repair'), 'DNA Repair (Amst.)');
  assert.equal(dotted('Cell', 'Cell'), 'Cell');
  assert.equal(dotted('J Biol Chem', undefined), 'J Biol Chem');
});

test('writes page ranges in full, with an en dash', () => {
  assert.equal(naturePages('105-12'), '105–112');
  assert.equal(naturePages('322-333.e6'), '322–333.e6');
  assert.equal(naturePages('R105-R12'), 'R105–R112');
  assert.equal(naturePages('e0045426'), 'e0045426');
  assert.equal(naturePages(''), '');
});
