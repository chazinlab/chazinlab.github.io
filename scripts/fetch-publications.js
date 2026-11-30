/**
 * Refreshes data/publications.json from PubMed: every paper with the PI as an author (the PubMed name in
 * content/site.yaml).
 * Run with: npm run publications
 */
import { readFile, writeFile } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';
import { FILES } from '../lib/content.js';
import { fetchPublications } from './publications/pubmed.js';

const root = new URL('..', import.meta.url);
const { piPubmedName } = parseYaml(await readFile(new URL(FILES.site, root), 'utf8'));
if (!piPubmedName) throw new Error(`${FILES.site} has no piPubmedName, so there is nothing to search PubMed for.`);
const query = `${piPubmedName}[Author]`;

const publications = await fetchPublications(query);

// An empty result almost always means PubMed had a hiccup; keep the existing list.
if (publications.length === 0) {
  throw new Error(`PubMed returned no results for "${query}". Existing list left unchanged.`);
}

await writeFile(new URL(FILES.publications, root), JSON.stringify(publications, null, 2) + '\n');
console.log(`Saved ${publications.length} publications (newest: ${publications[0].date}).`);
