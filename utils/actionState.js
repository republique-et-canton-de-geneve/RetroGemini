/**
 * The copies of an action, and which one the team record keeps
 * (docs/agents/data-persistence.md → *Copies of an action*).
 *
 * An action lives in one place of the team record (the team's actions, a
 * retrospective's, a health check's), and its copies travel: the Dashboard's
 * Actions tab, a session's own list and its snapshots of the team's actions,
 * each browser's cache of the record. Two rules keep them from undoing each
 * other:
 *
 * - **A display copy stores nothing it only shows.** The Dashboard and the
 *   session screens add where an action comes from (`originRetro`,
 *   `originDate`) and the card it answers (`contextText`) to the copy they
 *   show; a write of that copy drops them (`withoutDisplayFields`), on the
 *   client and in the server's action route. A stored `contextText` would be
 *   quoted by the Jira builder once the card is gone, and would freeze what
 *   the Dashboard reads from the card.
 * - **The newer state wins.** Each change of an action's state (done, its
 *   assignee, its text) is stamped with when it was made, `stateChangedAt`,
 *   an additive ISO field. A copy imposes its state on another only when it
 *   is not older: the record's state stands unless the session's copy is
 *   newer, so a browser's cache from an hour ago no longer overrides an
 *   assignment made since in a session, and a session's stale copy no longer
 *   reverts a change made on the Dashboard. Neither stamped (both from before
 *   the stamp) keeps the record's, as before.
 *
 * Import-free, like the other rules the server and the screens share.
 */

/** The fields a screen adds to the copy of an action it shows; the record stores none. */
export const ACTION_DISPLAY_FIELDS = Object.freeze(['originRetro', 'originDate', 'contextText']);

/**
 * The action without the fields a screen adds for display. Anything that is
 * not an object is returned as it is.
 *
 * @template T
 * @param {T} action
 * @returns {T}
 */
export const withoutDisplayFields = (action) => {
  if (!action || typeof action !== 'object') return action;
  const stored = { ...action };
  for (const field of ACTION_DISPLAY_FIELDS) delete stored[field];
  return stored;
};

/** When a copy's state was last changed, or -Infinity for a copy with no readable stamp. */
const stampOf = (action) => {
  const value = action && typeof action === 'object' ? action.stateChangedAt : undefined;
  if (typeof value !== 'string') return -Infinity;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : -Infinity;
};

/**
 * Whether the record's copy of an action is to be imposed on a session's: it
 * is, unless the session's state was changed after the record's.
 *
 * @param {unknown} sessionAction
 * @param {unknown} recordAction
 * @returns {boolean}
 */
export const recordStateIsNewer = (sessionAction, recordAction) => stampOf(recordAction) >= stampOf(sessionAction);

const sameState = (a, b) =>
  a.done === b.done && (a.assigneeId ?? null) === (b.assigneeId ?? null) && a.text === b.text;

/**
 * The action `next`, stamped with `now` when its state differs from
 * `previous`, its earlier copy, or when there is none; returned as it is
 * otherwise, and when it is not an object.
 *
 * @template T
 * @param {unknown} previous
 * @param {T} next
 * @param {string} now
 * @returns {T}
 */
export const stampActionStateChange = (previous, next, now) => {
  if (!next || typeof next !== 'object') return next;
  if (previous && typeof previous === 'object' && sameState(previous, next)) return next;
  return { ...next, stateChangedAt: now };
};

/**
 * Stamps, with `now`, each action of `next` whose state differs from its copy
 * in `previous`, and each one `previous` does not hold, unless `additions` is
 * false; the others are returned as they are. A `next` that is not a list is
 * returned as it is.
 *
 * An action new to a list is a creation in a session's own list, but a copy
 * in a snapshot of the team's actions, built from the browser's cache: its
 * state did not change in that write, and stamped with it, a copy of an older
 * cache would outrank the record's newer change. Such a list passes
 * `additions: false`, and a copy keeps the stamp it carries.
 *
 * @template {object} T
 * @param {unknown} previous
 * @param {T[] | undefined} next
 * @param {string} now
 * @param {{ additions?: boolean }} [options]
 * @returns {T[] | undefined}
 */
export const stampActionStateChanges = (previous, next, now, { additions = true } = {}) => {
  if (!Array.isArray(next)) return next;
  const before = new Map(
    (Array.isArray(previous) ? previous : [])
      .filter((action) => action && typeof action === 'object')
      .map((action) => [action.id, action])
  );
  return next.map((action) => {
    const earlier = action && typeof action === 'object' ? before.get(action.id) : undefined;
    if (!earlier && !additions) return action;
    return stampActionStateChange(earlier, action, now);
  });
};
