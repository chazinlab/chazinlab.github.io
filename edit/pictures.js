// Pictures added in the Editor: made ready in the browser before they go into the Draft, so what reaches the
// repository is the right size and kind whatever was picked. A photo straight from a phone (4000 pixels, HEIC, its
// location in it) becomes a JPEG a little larger than the site ever shows, turned upright, with nothing but the
// picture in it. A PNG stays a PNG, as diagrams with text and sharp lines look best that way.

/** The longest side each kind of picture is kept at: twice the largest the site shows it, so it stays sharp. */
export const LONGEST_SIDE = { headshot: 1600, figure: 3200 };

/** What a file chooser offers: any picture, HEIC named, as some browsers do not count it as one. */
export const ACCEPT = 'image/*,.heic,.heif';

const isHeic = (file) => /\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/.test(file.type);

/** The picture in `file`, decoded and upright, as something a canvas can draw. HEIC is decoded here when the browser can't. */
async function decode(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (error) {
    if (!isHeic(file)) throw new Error(`${file.name} is not a picture the Editor can read. Try a JPG or PNG.`);
    // the decoder is large, so it loads only when a HEIC photo is picked in a browser that can't show one
    const { default: decodeHeic } = await import('heic-decode');
    const { width, height, data } = await decodeHeic({ buffer: new Uint8Array(await file.arrayBuffer()) });
    return createImageBitmap(
      new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height),
    );
  }
}

/**
 * `file` made ready for the site as `kind` (headshot or figure): { blob, extension, width, height }. Every picture is
 * drawn again, no larger than LONGEST_SIDE, and written as a JPEG (a PNG as a PNG), even one already small enough:
 * only drawing it again leaves out what else the file holds, such as where a phone photo was taken, which would
 * otherwise reach the public repository with it.
 */
export async function prepare(file, kind) {
  const bitmap = await decode(file);
  const longest = LONGEST_SIDE[kind];
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const extension = file.type === 'image/png' ? 'png' : 'jpg';
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  if (extension === 'jpg') {
    // a JPEG has no transparency: what was see-through becomes white, as on the page
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob(
    extension === 'png' ? { type: 'image/png' } : { type: 'image/jpeg', quality: 0.88 },
  );
  return { blob, extension, width, height };
}
