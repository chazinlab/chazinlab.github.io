// Asking the Editor's Worker (worker/index.js): every request the Editor's page makes goes through api(). It says the
// request comes from the Editor's page, sends JSON (or a picture, as base64 text), asks again while the sign-in is
// being renewed, and turns every answer that is not as asked into an ApiError carrying the Worker's code
// (lib/editor-errors.js) and its words for the person editing.

import { ERROR } from '../lib/editor-errors.js';

/** An answer that was not as asked: { status, data: { error, message, … } }. */
export class ApiError extends Error {
  constructor(status, data) {
    super(data?.message ?? `Error ${status}`);
    this.status = status;
    this.data = data ?? {};
  }
}

/** Whether `error` is the Worker's answer with the code `code`. */
export const isApiError = (error, code) => error instanceof ApiError && error.data.error === code;

// a sign-in renewed by another request at the same moment (worker/index.js): asked again this often, this many times
const RENEWING_WAIT = 1000;
const RENEWING_TRIES = 3;

// the most a request may send and still outlive the page (the browser's limit for keepalive is 64 KiB in all)
const KEEPALIVE_MAX = 48 * 1024;

const SIGNED_OUT = {
  error: ERROR.SIGNED_OUT,
  message: 'You were signed out. Reload the page to sign in again; your changes are kept.',
};

/** A picture's bytes as base64 text: what the Worker passes on to GitHub as it is (worker/repo.js blob). */
function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * A request to the Worker; resolves to its answer's JSON. `body` is JSON, or a picture (a Blob), sent as base64 text.
 * With `keepalive`, a request small enough goes on even once the page has gone, as a save made just before leaving
 * must.
 */
export async function api(method, path, body, { keepalive = false, tries = RENEWING_TRIES } = {}) {
  // says it comes from the Editor's page (worker/index.js)
  const init = { method, headers: { 'x-editor': '1' } };
  if (body instanceof Blob) init.body = new Blob([await asBase64(body)], { type: 'text/plain' });
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['content-type'] = 'application/json';
    if (keepalive && init.body.length <= KEEPALIVE_MAX) init.keepalive = true;
  }
  let response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, {
      error: ERROR.OFFLINE,
      message: 'No connection. Your changes are kept here and saved once you are back online.',
    });
  }
  // the Worker always answers in JSON; anything else is Cloudflare's own page, the site not answering for a moment
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new ApiError(response.status, {
      error: ERROR.FAILED,
      message: 'The site did not answer as it should. Your changes are kept here; try again in a moment.',
    });
  const data = await response.json();
  if (data?.error === ERROR.RENEWING) {
    if (tries <= 1) throw new ApiError(401, SIGNED_OUT);
    await new Promise((resolve) => setTimeout(resolve, RENEWING_WAIT));
    return api(method, path, body, { keepalive, tries: tries - 1 });
  }
  if (!response.ok) throw new ApiError(response.status, data);
  return data;
}
