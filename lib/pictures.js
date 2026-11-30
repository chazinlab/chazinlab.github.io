/**
 * How each kind of picture on the site is sized: which resized copies a page offers the browser, and the width and
 * height written on the <img>, so the browser reserves the picture's space before it loads.
 *
 * The rules are the ones Astro's <Image> used before the site left Astro, so pages look the same. The build makes
 * the copies with sharp (scripts/build/images.js); the Editor shows the original instead (it has no sharp), with
 * the same width and height, so its pages lay out the same.
 *
 * Pure, with nothing from Node, so the Editor shares it.
 */

/**
 * One resized copy of a picture, never enlarged: `width` wide or `height` tall, or with both, cut to exactly that
 * shape from the middle, or from the top with `top` (a headshot keeps the face).
 * @typedef {{ width?: number, height?: number, top?: true }} Copy
 */

/**
 * @typedef {object} Sizing  What a page asks for: the copy in `src`, those in `srcset` with their descriptors
 *   (800w, 2x), and the width and height written on the <img>.
 * @property {Copy} src
 * @property {{ copy: Copy, descriptor: string }[]} srcset
 * @property {number} width
 * @property {number} height
 */

/** The widths a figure is offered at: phones to a wide screen at twice the pixels. */
const FIGURE_WIDTHS = [480, 800, 1200, 1600];

/**
 * A figure (a project's figure, the home-page photo): offered at each of FIGURE_WIDTHS it is wide enough for, and at
 * its own width when it is narrower than the widest; written at its own size.
 * @param {{ width: number, height: number }} original
 * @returns {Sizing}
 */
export function figureSizing(original) {
  const widths = FIGURE_WIDTHS.filter((width) => width <= original.width);
  if (widths.length < FIGURE_WIDTHS.length) widths.push(original.width);
  // Each copy keeps the figure's shape, its height rounded to a whole pixel.
  const copy = (width) => ({ width, height: Math.round((width * original.height) / original.width) });
  return {
    src: copy(original.width),
    srcset: widths.map((width) => ({ copy: copy(width), descriptor: `${width}w` })),
    width: original.width,
    height: original.height,
  };
}

/** A member's headshot: one copy, cut to a 4 × 5 portrait from the top. */
const HEADSHOT = { width: 400, height: 500 };

/**
 * @returns {Sizing}
 */
export function headshotSizing() {
  return { src: { ...HEADSHOT, top: true }, srcset: [], width: HEADSHOT.width, height: HEADSHOT.height };
}

/**
 * A logo shown `height` pixels tall: one copy for each screen density in `densities`, each as many times as wide.
 * @param {{ width: number, height: number }} original
 * @param {number} height
 * @param {readonly number[]} densities
 * @returns {Sizing}
 */
export function logoSizing(original, height, densities = [1, 2, 3]) {
  const width = Math.round((height * original.width) / original.height);
  return {
    src: { width },
    srcset: densities.map((density) => ({ copy: { width: width * density }, descriptor: `${density}x` })),
    width,
    height,
  };
}
