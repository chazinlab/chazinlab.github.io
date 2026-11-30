// A lab member's sign-in to the Editor, kept in their browser as a cookie sealed with AES-GCM under SESSION_KEY (a
// Worker secret): the browser holds their GitHub token but can neither read nor change it, and a cookie sealed under
// another key, or tampered with, opens as nothing. Uses only Web Crypto, which Workers and Node both have.
// Adapted from the Editor of an earlier site.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** base64url without padding, as cookies carry it. */
function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** The AES key `secret` names: its SHA-256, so any long random string serves as SESSION_KEY. */
async function keyFor(secret) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** `value` (anything JSON holds) sealed under `secret`: text for a cookie. */
export async function seal(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(secret), encoder.encode(JSON.stringify(value))),
  );
  const joined = new Uint8Array(iv.length + sealed.length);
  joined.set(iv);
  joined.set(sealed, iv.length);
  return toBase64Url(joined);
}

/** What `text` was sealed from under `secret`; null when it was sealed under another key, changed, or is not one. */
export async function open(text, secret) {
  try {
    const joined = fromBase64Url(text);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: joined.slice(0, 12) },
      await keyFor(secret),
      joined.slice(12),
    );
    return JSON.parse(decoder.decode(plain));
  } catch {
    return null;
  }
}

/** A random token for the sign-in's `state`, which ties GitHub's answer to the sign-in this browser started. */
export const randomState = () => toBase64Url(crypto.getRandomValues(new Uint8Array(24)));

/** The cookie `name` in `request`, or ''. */
export function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

/**
 * A Set-Cookie header for `name`: for the addresses under `path` (the sign-in's own under /auth; the session for the
 * whole Editor), never readable by a script, only over https (Chrome and Firefox count http://localhost as secure
 * too, for `npm run edit`), and not sent along when another site posts to this one. `maxAge` 0 removes it.
 */
export const cookie = (name, value, maxAge, path = '/auth') =>
  `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
