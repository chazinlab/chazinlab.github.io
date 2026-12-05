// Where the pages drawn in the Editor find their pictures, fonts and icons: the Assets the renderer is handed
// (lib/render/components.js), as the build hands in its own. The build points at resized copies it makes with sharp;
// the Editor has no sharp, so it shows each picture itself, from the Draft, at the same size on the page: it measures
// each picture once, so the renderer writes the same width and height on it as the build does, and the page lays out
// the same. Fonts, logos and icons are the site's own, at the addresses the build published them at (editor:site).

import { files as published, publicFiles } from 'editor:site';
import { LOGOS } from '../lib/render/layout.js';
import { isPicture } from './changes.js';

/** A picture's address: in the Draft by its blob, which never changes; a logo where the site publishes it. */
export function pictureUrl(files, path) {
  const value = files[path];
  if (isPicture(value)) return `/api/media?sha=${value.sha}&type=${path.split('.').pop()}`;
  return published[path];
}

/** The size a picture shows at while it can't be measured (gone, or not loaded): a wide figure. */
const UNKNOWN = { width: 1600, height: 900 };

export function createAssets() {
  /** Each picture's size, by its address. */
  const sizes = new Map();
  let files = {};

  function measure(url) {
    if (sizes.has(url)) return sizes.get(url);
    const measuring = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => resolve(UNKNOWN);
      image.src = url;
    }).then((size) => (sizes.set(url, size), size));
    sizes.set(url, measuring);
    return measuring;
  }

  return {
    /** Measures the pictures at `paths` among `files` (the Draft's), so the pages can be drawn with them. */
    async ready(newFiles, paths) {
      files = newFiles;
      await Promise.all(paths.map((path) => measure(pictureUrl(files, path))));
    },

    /** @type {import('../lib/render/components.js').Assets['picture']} */
    picture(path, sizing) {
      const src = pictureUrl(files, path);
      const size = sizes.get(src);
      const { width, height } = sizing(size && !(size instanceof Promise) ? size : UNKNOWN);
      return { src, width, height };
    },

    file: (path) => published[path],
    publicFile: (path) => publicFiles[path],
  };
}

/** Every picture the content shows, as paths under the site: the logos, the home page's gallery, figures and photos. */
export function picturesOf(content) {
  return [
    ...Object.values(LOGOS),
    ...content.home.gallery.map((slide) => slide.image),
    ...content.projects.map((project) => project.figure),
    ...content.members.map((member) => member.photo),
  ].filter(Boolean);
}
