/**
 * The shape a member id must have before it is used as a map key, written
 * once for the server and the screens. It imports nothing on purpose:
 * `jira.js` keys each member's Jira user by member id and `actionImpact.js`
 * imports `jira.js`, so the check lives here for both and the shared modules
 * form no import cycle (`__tests__/utilsImportCycles.test.ts`).
 * `actionImpact.js` re-exports it for the modules that import it from there.
 */

/**
 * Keys that are not data on a plain object.
 *
 * `impactRatings` is a map keyed by a *caller-supplied* user id, so a request
 * naming `__proto__` would change the object's prototype instead of storing a
 * vote, and `constructor` / `prototype` shadow machinery the rest of the code
 * assumes is intact (CodeQL js/remote-property-injection). None of the three is
 * ever a real participant id.
 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * The shape a participant id has to have before it is used as a map key.
 *
 * Same conservative charset as the `X-Request-Id` guard in
 * `server/services/logContext.js`, and for the same second reason: the value is
 * caller-controlled, so it needs a bound as well as a shape — nothing should be
 * able to persist a megabyte key into a team record. Real ids are 9 base36
 * characters from `utils/randomId.ts`; the allowance is wider so a member id
 * minted by some other path is not rejected retroactively.
 */
const VALID_RATER_ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * True when `userId` may be used as a key in `impactRatings`.
 *
 * The charset test alone is not enough: `__proto__` matches it. Both halves are
 * load-bearing.
 *
 * @param {unknown} userId
 * @returns {boolean}
 */
export const isValidRaterId = (userId) =>
  typeof userId === 'string' && VALID_RATER_ID.test(userId) && !UNSAFE_KEYS.has(userId);
