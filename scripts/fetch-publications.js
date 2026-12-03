/**
 * Refreshes data/publications.json from PubMed: every paper with the PI as an author (the PubMed name in
 * content/site.yaml).
 * Run with: npm run publications
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';
import { FILES } from '../lib/content.js';
import { checkRefresh, fetchPublications } from './publications/pubmed.js';

const root = new URL('..', import.meta.url);
const { piPubmedName } = parseYaml(await readFile(new URL(FILES.site, root), 'utf8'));
if (!piPubmedName) throw new Error(`${FILES.site} has no piPubmedName, so there is nothing to search PubMed for.`);
const query = `${piPubmedName}[Author]`;

const file = new URL(FILES.publications, root);
const publications = await fetchPublications(query);

// A hiccup at PubMed (an empty or partial answer) must never replace a good list: keep the existing one.
const previous = JSON.parse(await readFile(file, 'utf8').catch(() => '[]'));
const refused = checkRefresh(previous, publications);
if (refused) throw new Error(`${refused} Existing list left unchanged.`);

// written beside the list and moved onto it, so an interrupted write never leaves half a list
await writeFile(`${file.pathname}.tmp`, JSON.stringify(publications, null, 2) + '\n');
await rename(`${file.pathname}.tmp`, file);
console.log(`Saved ${publications.length} publications (newest: ${publications[0].date}).`);
