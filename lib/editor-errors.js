/**
 * What the Editor's Worker (worker/) and its page (edit/) say to each other when something can't be done: every answer
 * that is not as asked is JSON, { error, message, … }, `error` one of these codes and `message` words for the person
 * editing. The page shows the words; the codes it acts on are marked "acted on", and say how.
 *
 * Pure, with nothing from Node or the browser, so both sides share it.
 */
export const ERROR = Object.freeze({
  /** Acted on: someone else saved first (409). The page reads the Draft again and makes its changes again on it. */
  MOVED: 'moved',
  /** Acted on: the site is going live (423), with `publishing`. The Editor holds still until it is live. */
  PUBLISHING: 'publishing',
  /** Acted on: a Publish found files also changed on the site meanwhile (409), with `paths`, which the page names. */
  CLASH: 'clash',
  /** Acted on: the sign-in is being renewed by another request at the same moment (401). The page asks again. */
  RENEWING: 'renewing',
  /** Acted on: no one is signed in, or GitHub no longer lets them change the site (401). */
  SIGNED_OUT: 'signed-out',
  /** Acted on, made by the page itself: no connection. A Publish still goes, once the changes are saved. */
  OFFLINE: 'offline',
  /** Too many saves at once, or the site changed while publishing (409): try again. */
  BUSY: 'busy',
  /** Undo publish asked for a publish that is no longer the newest (409). */
  TOO_LATE: 'too-late',
  /** A request the page would never send (400). */
  BODY: 'body',
  /** A file the Editor does not change (400). */
  PATH: 'path',
  /** Nothing to publish, or an empty picture (400). */
  EMPTY: 'empty',
  /** A picture larger than the Worker takes (413). */
  LARGE: 'large',
  /** A picture of a kind the Editor does not keep (415). */
  TYPE: 'type',
  /** A picture that did not arrive as base64 (400). */
  NOT_BASE64: 'not-base64',
  /** A change sent from anywhere but the Editor's own page (403). */
  ELSEWHERE: 'elsewhere',
  /** GitHub asked for fewer calls (503). */
  SLOW_DOWN: 'slow-down',
  /** The Worker's settings are not all there yet (503). */
  NOT_SET_UP: 'not-set-up',
  /** No such address (404). */
  MISSING: 'missing',
  /** Anything else that went wrong (502). */
  FAILED: 'failed',
});
