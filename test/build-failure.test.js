// A build that fails must leave the last good build in place: the site served from dist/ (`npm run dev`) and the
// Editor's tests start from it, and a picture sharp cannot read is found only after the content has been checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/build.js';

const real = fileURLToPath(new URL('..', import.meta.url));

test('a picture that cannot be read stops the build, names the file, and leaves the last build as it was', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'lab-build-failure-'));
  try {
    for (const folder of ['content', 'data', 'assets', 'public', 'styles', 'browser'])
      cpSync(join(real, folder), join(scratch, folder), { recursive: true });
    writeFileSync(join(scratch, 'content/people/current/photos/not-a-picture.jpg'), 'this is not a picture');
    const outDir = join(scratch, 'dist');
    cpSync(join(real, 'public'), outDir, { recursive: true });
    writeFileSync(join(outDir, 'last-good-build.txt'), 'kept');

    await assert.rejects(
      build({ root: scratch, outDir, editor: false, log: () => {} }),
      /content\/people\/current\/photos\/not-a-picture\.jpg/,
    );
    assert.ok(existsSync(join(outDir, 'last-good-build.txt')), 'dist/ was emptied before the build failed');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
