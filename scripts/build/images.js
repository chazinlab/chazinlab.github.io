/**
 * The resized copies of the site's pictures, made with sharp as the pages ask for them.
 *
 * Pages ask through picture() while they render (lib/render/components.js), which answers at once with the copies'
 * addresses; write() then makes every copy asked for. A copy's name carries a hash of its picture and of how it is
 * made, so a name never changes its content and browsers can keep it. Copies made once are kept in `cacheDir`, so a
 * build only encodes what is new.
 *
 * Copies are made the way Astro's image service made them before the site left Astro, so they look the same: turned
 * upright from the camera's orientation, never enlarged, cut to shape when given both a width and a height
 * (lib/pictures.js), and written as WebP at sharp's default quality.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { copyFile, rename, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, extname, join } from 'node:path';
import sharp from 'sharp';

/** Bump to give every copy a new name after changing how copies are made. */
const RECIPE = 'webp-1';

/** Where copies are published, under the built site. */
export const OUTPUT = 'assets';

/**
 * @param {string} root  the site's folder
 * @param {{ cacheDir?: string }} [options]
 */
export function createImages(root, { cacheDir = join(root, '.cache/images') } = {}) {
  /** Every copy asked for: its name → what it is made from. */
  const asked = new Map();
  let writes = 0;
  /** Each picture's bytes and upright size, read once. */
  const pictures = new Map();

  async function load(path) {
    if (pictures.has(path)) return;
    const bytes = readFileSync(join(root, path));
    let metadata;
    try {
      metadata = await sharp(bytes).metadata();
    } catch (error) {
      throw new Error(`${path} is not a picture that can be read (${error.message})`);
    }
    const { width, height } = metadata.autoOrient ?? metadata;
    pictures.set(path, { bytes, width, height, hash: createHash('sha256').update(bytes).digest('hex') });
  }

  /** The name a copy is published under: the picture's file name, how big, and a hash of what is in it. */
  function nameOf(path, copy) {
    const { hash } = pictures.get(path);
    const size = [copy.width && `w${copy.width}`, copy.height && `h${copy.height}`].filter(Boolean).join('');
    const fingerprint = createHash('sha256')
      .update(RECIPE)
      .update(JSON.stringify(copy))
      .update(hash)
      .digest('hex')
      .slice(0, 10);
    return `${basename(path, extname(path))}-${size}.${fingerprint}.webp`;
  }

  /** The address of one copy, noting it to be made. */
  function address(path, copy) {
    const name = nameOf(path, copy);
    asked.set(name, { path, copy });
    return `/${OUTPUT}/${name}`;
  }

  return {
    /** Reads the size of each picture in `paths`; every picture a page may ask for must be loaded first. */
    async load(paths) {
      for (const path of paths) await load(path);
    },

    /** @type {import('../../lib/render/components.js').Assets['picture']} */
    picture(path, sizing) {
      const picture = pictures.get(path);
      if (!picture) throw new Error(`${path} was not loaded before the pages were made`);
      const { src, srcset, width, height } = sizing(picture);
      return {
        src: address(path, src),
        srcset: srcset.length
          ? srcset.map(({ copy, descriptor }) => `${address(path, copy)} ${descriptor}`).join(', ')
          : undefined,
        width,
        height,
      };
    },

    /**
     * Makes every copy asked for into `outDir`/assets/, from the cache when it has them.
     * @returns {Promise<{ made: number, cached: number }>}
     */
    async write(outDir) {
      mkdirSync(join(outDir, OUTPUT), { recursive: true });
      mkdirSync(cacheDir, { recursive: true });
      const missing = [...asked].filter(([name]) => !existsSync(join(cacheDir, name)));
      // A few at a time: sharp is threaded itself.
      const queue = [...missing];
      const workers = Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const [name, { path, copy }] = next;
          // written under another name and moved into place, so a build running at the same time never copies half a file
          const temporary = join(cacheDir, `${name}.${process.pid}.${++writes}.tmp`);
          await writeFile(temporary, await makeCopy(pictures.get(path).bytes, copy));
          await rename(temporary, join(cacheDir, name));
        }
      });
      await Promise.all(workers);
      await Promise.all([...asked.keys()].map((name) => copyFile(join(cacheDir, name), join(outDir, OUTPUT, name))));
      return { made: missing.length, cached: asked.size - missing.length };
    },
  };
}

/**
 * One resized copy of a picture, as WebP.
 * @param {Buffer} bytes
 * @param {import('../../lib/pictures.js').Copy} copy
 */
export function makeCopy(bytes, { width, height, top }) {
  const image = sharp(bytes, { failOn: 'none', pages: -1 }).rotate();
  if (width && height)
    image.resize({ width, height, fit: 'cover', position: top ? 'top' : 'centre', withoutEnlargement: true });
  else image.resize({ width, height, withoutEnlargement: true });
  return image.webp().toBuffer();
}
