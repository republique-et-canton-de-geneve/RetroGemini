/**
 * The AI's check of an action (49.0), as the server and every screen read it.
 *
 * As soon as anyone adds an action in a session, the server asks the AI whether
 * it is one (`server/services/proposalReviews.js`) and stores the answer on the
 * action, in its `aiReview` field: in progress, done (a verdict and its reason)
 * or failed. Only the server writes that field. A verdict belongs to the text it
 * was given, so the field carries the key of that text: a screen draws a verdict
 * only while the action still reads the same (`currentActionCheck`), and the
 * server checks a text again once it changed. The key is a short hash, not the
 * text itself, because every action travels in every broadcast of the session.
 *
 * Plain JS because the browser and the server both use it, and must agree: a
 * screen that keyed a text differently from the server would draw no verdict at
 * all. `__tests__/actionCheck.test.ts` pins the key's values.
 */

import { cutCodeUnits } from './textCut.js';

/** What the AI says of an action, from best to worst. */
export const ACTION_CHECK_VERDICTS = Object.freeze(['concrete', 'vague', 'not_an_action']);

/** The longest reason stored, in UTF-16 code units. */
export const ACTION_CHECK_REASON_MAX_LENGTH = 300;

const CHECK_STATES = ['pending', 'done', 'failed'];
const KEY_FORM = /^[0-9a-f]{8}$/;

/**
 * Whether `value` is one of the three verdicts. Compared, never looked up, so
 * no key of Object.prototype passes.
 *
 * @param {unknown} value
 * @returns {value is 'concrete' | 'vague' | 'not_an_action'}
 */
export const isActionCheckVerdict = (value) =>
  value === 'concrete' || value === 'vague' || value === 'not_an_action';

/**
 * An action's text as its verdict reads it: trimmed, every run of white space
 * one space, accents composed (NFC). A text that changes only there keeps its
 * verdict. Anything that is not text reads as ''.
 *
 * @param {unknown} text
 * @returns {string}
 */
export const normaliseActionText = (text) =>
  typeof text === 'string' ? text.normalize('NFC').replace(/\s+/g, ' ').trim() : '';

/**
 * The key of an action's text: the 32-bit FNV-1a hash of the UTF-8 bytes of
 * its normalised form, as eight lowercase hex digits. Encoded here, code point
 * by code point, so it needs no TextEncoder and reads a lone surrogate (half an
 * emoji) as the three bytes of its code point instead of throwing.
 *
 * @param {unknown} text
 * @returns {string}
 */
export const actionTextKey = (text) => {
  let hash = 0x811c9dc5;
  const mix = (byte) => {
    hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  };
  for (const char of normaliseActionText(text)) {
    const point = char.codePointAt(0);
    if (point < 0x80) {
      mix(point);
    } else if (point < 0x800) {
      mix(0xc0 | (point >> 6));
      mix(0x80 | (point & 0x3f));
    } else if (point < 0x10000) {
      mix(0xe0 | (point >> 12));
      mix(0x80 | ((point >> 6) & 0x3f));
      mix(0x80 | (point & 0x3f));
    } else {
      mix(0xf0 | (point >> 18));
      mix(0x80 | ((point >> 12) & 0x3f));
      mix(0x80 | ((point >> 6) & 0x3f));
      mix(0x80 | (point & 0x3f));
    }
  }
  return hash.toString(16).padStart(8, '0');
};

/**
 * @typedef {{ state: 'pending', key: string, at: string | null, claim?: string }} PendingActionCheck
 * @typedef {{ state: 'done', key: string, at: string | null, verdict: 'concrete' | 'vague' | 'not_an_action', reason: string }} DoneActionCheck
 * @typedef {{ state: 'failed', key: string, at: string | null }} FailedActionCheck
 * @typedef {PendingActionCheck | DoneActionCheck | FailedActionCheck} ActionCheck
 */

/**
 * The stored `aiReview` field read as a check, or `null` for anything else.
 * The field is the server's, but a session can hold one an older pod or a
 * crafted client wrote during a rolling update, so it is read, never trusted:
 * a fresh plain object with only the fields of its state, a time that is not a
 * date read as none, a reason cut as stored.
 *
 * @param {unknown} value
 * @returns {ActionCheck | null}
 */
export const readActionCheck = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { state, key } = /** @type {Record<string, unknown>} */ (value);
  if (typeof state !== 'string' || !CHECK_STATES.includes(state)) return null;
  if (typeof key !== 'string' || !KEY_FORM.test(key)) return null;
  const rawAt = /** @type {Record<string, unknown>} */ (value).at;
  const at = typeof rawAt === 'string' && Number.isFinite(Date.parse(rawAt)) ? rawAt : null;

  if (state === 'pending') {
    const { claim } = /** @type {Record<string, unknown>} */ (value);
    return typeof claim === 'string' && claim ? { state, key, at, claim } : { state, key, at };
  }
  if (state === 'failed') return { state, key, at };

  const { verdict, reason } = /** @type {Record<string, unknown>} */ (value);
  if (!isActionCheckVerdict(verdict)) return null;
  return {
    state,
    key,
    at,
    verdict,
    reason: typeof reason === 'string' ? cutCodeUnits(reason, ACTION_CHECK_REASON_MAX_LENGTH) : ''
  };
};

/**
 * The check that belongs to `action` as it reads now: its stored check when it
 * was made for this text, else `null` (no check yet, or the text changed since,
 * or the action has no text).
 *
 * @param {unknown} action
 * @returns {ActionCheck | null}
 */
export const currentActionCheck = (action) => {
  if (!action || typeof action !== 'object' || Array.isArray(action)) return null;
  const { text, aiReview } = /** @type {Record<string, unknown>} */ (action);
  if (!normaliseActionText(text)) return null;
  const check = readActionCheck(aiReview);
  return check && check.key === actionTextKey(text) ? check : null;
};
