// What stays at the site's old address (scripts/build-forwarding.js): every page of the built site sends its visitor
// on to the same page at the new address, and any other address does too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { buildForwarding } from '../scripts/build-forwarding.js';

const NEW = 'https://new.example';

test('each page of the site, but the Editor, forwards to the same page at the new address', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'lab-forwarding-'));
  try {
    const siteDir = join(scratch, 'dist');
    for (const file of ['index.html', 'people/index.html', 'research/index.html', '404.html', 'edit/index.html'])
      (mkdirSync(dirname(join(siteDir, file)), { recursive: true }), writeFileSync(join(siteDir, file), ''));
    const outDir = join(scratch, 'forwarding');
    assert.deepEqual(buildForwarding({ siteDir, outDir, siteUrl: NEW }), ['/', '/people/', '/research/']);

    const people = readFileSync(join(outDir, 'people/index.html'), 'utf8');
    assert.ok(people.includes(`<link rel="canonical" href="${NEW}/people/">`));
    assert.ok(people.includes(`<meta http-equiv="refresh" content="0; url=${NEW}/people/">`));
    assert.ok(readFileSync(join(outDir, 'index.html'), 'utf8').includes(`url=${NEW}/"`));

    // any other address: the 404 page sends the browser to the same path, query and fragment
    const notFound = readFileSync(join(outDir, '404.html'), 'utf8');
    const script = notFound.match(/<script>([\s\S]*?)<\/script>/)[1];
    let went = null;
    const location = { pathname: '/old/page', search: '?q=1', hash: '#x', replace: (to) => (went = to) };
    vm.runInNewContext(script, { location });
    assert.equal(went, `${NEW}/old/page?q=1#x`);
    assert.match(readFileSync(join(outDir, 'robots.txt'), 'utf8'), new RegExp(`Sitemap: ${NEW}/sitemap-index.xml`));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
