/**
 * The site and its Editor on this computer, served as Cloudflare serves them, without touching the real repository or
 * the live site: the Editor edits a throwaway copy of the site as it is here (the files committed and staged), through
 * a stand-in for GitHub, signed in as a lab member.
 * A Publish "goes live" a few seconds later. Everything is thrown away when it stops.
 *
 * Run with: npm run edit   (then open http://localhost:8790/edit/; the site itself is at http://localhost:8790/)
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyOfRepository, startEditor } from '../test/editor/local-editor.js';
import { build } from './build.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'lab-editor-'));
const siteDir = join(scratch, 'dist');
await build({ root, outDir: siteDir, minify: false });
const repoDir = copyOfRepository(root, scratch);
const editor = await startEditor({
  siteDir,
  repoDir,
  port: Number(process.env.PORT) || 8790,
  finishRunsAfter: 4000,
});
console.log(
  `The Editor is at ${editor.url}/edit/ and the site at ${editor.url}/ (a throwaway copy; nothing here reaches GitHub).`,
);

const stop = async () => {
  await editor.close();
  rmSync(scratch, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
