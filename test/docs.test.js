// The guides name the site where it is: the address in lib/site-url.js, and no other, so moving the site to a domain of
// its own (README, "Moving to a domain of its own") can't leave lab members with an old link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SITE_URL } from '../lib/site-url.js';

for (const file of ['README.md', 'HOW_TO_UPDATE.md']) {
  test(`${file} names the site at SITE_URL, and no other address for it`, () => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(text.includes(SITE_URL), `${file} does not name ${SITE_URL}`);
    const others = [...text.matchAll(/https:\/\/[a-z0-9.-]+\.workers\.dev/g)]
      .map(([address]) => address)
      .filter((address) => address !== SITE_URL);
    assert.deepEqual(others, []);
  });
}
