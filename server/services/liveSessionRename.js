// Carries a team-record write into the live session.
//
// `/api/team/:teamId/retrospective/:id/name` (and its health-check twin) write
// the team record only. A retro being run at that moment also lives in
// `session:{id}` — the blob every participant's client syncs over the socket —
// and nothing ever told it. That divergence is where incident ISS began
// (2026-10-12): participants' clients kept the old name, the session kept it
// too, and the team record had the new one, so the title on screen depended on
// which copy a client had read last, and a client that "corrected" the session
// from its cached team record was writing a facilitator-only field.
//
// So after a rename lands, the live session is renamed through the same
// compare-and-swap every socket write goes through (`saveSessionState`, which
// bumps `_rev`), this pod's cache is updated, and the room is sent the saved
// state. It is best-effort by design: the team-record rename is what the
// facilitator asked for and has already succeeded, so a failure here is logged
// and never turns that answer into an error. The team-record `_rev` is still
// not touched (audit H35); the *session* revision has to move, because that is
// how every connected client learns the name changed.
//
// The rename is one use of a general patch (`createLiveSessionPatch`): any
// team-record write the live session must learn — a Jira issue key stamped on
// an action is the second — goes through the same loop, so the team check, the
// retries and the broadcast are written once.
//
// The patch builds on the newest state it can see, not on the row alone.
// Degraded mode (socketHandlers.js) accepts writes into this pod's cache while
// the store is down, and sends them to the room; once the store is back, the
// cache is ahead of the row until a client writes again. A patch landing in
// that window used to save the pre-outage row plus its change and send it to
// the room, so every screen lost what was written during the outage. Since
// 49.0 the AI check of each action runs this patch on its own after every
// action added, often across such a window. The cache also only ever moves
// forward here, and the room is never sent a state older than it.

import { valuesEqual } from './sessionGuard.js';

const DEFAULT_MAX_ATTEMPTS = 3;

const revOf = (state) => Number(state?._rev ?? 0);

// The registrars default to these so their test harnesses need no session
// store; `server.js` wires the real ones, and a source assertion in
// `__tests__/liveSessionRename.test.ts` checks that it does.
const NO_OP_LIVE_SESSION_RENAME = async () => 'disabled';
const NO_OP_LIVE_SESSION_PATCH = async () => 'disabled';

/**
 * Builds the patch: `({ teamId, sessionId, mutate, purpose })` reads the live
 * session, shows it to `mutate`, and saves what `mutate` returns through the
 * session compare-and-swap. What it shows is the stored row, or this pod's
 * cached copy when that copy is ahead of the row (writes accepted in degraded
 * mode), or holds a write the patch's own save lacks under the revision that
 * save took. `mutate(current)` returns the new session, or `null` when it has
 * nothing to change; it runs again on the newer state when a socket write
 * lands between the read and the save, so it must be a pure function of what
 * it is shown. `purpose` names the write in the log lines.
 *
 * Answers `'patched'`, `'no-session'` (not being run), `'other-team'`,
 * `'unchanged'` (`mutate` returned null), `'conflict'` (still changing after
 * `maxAttempts`) or `'failed'` (a store error, or `mutate` threw). Never throws.
 */
const createLiveSessionPatch = ({ dataStore, sessionCache, io, maxAttempts = DEFAULT_MAX_ATTEMPTS }) =>
  async ({ teamId, sessionId, mutate, purpose = 'Patch' }) => {
    try {
      // This pod's copy when it was found, after a save, at the revision that
      // save took but holding something else (below): built on once more.
      let unsaved = null;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const stored = await dataStore.loadSessionState(sessionId);
        // Not being run (never started, or its session state is gone): the
        // team record is the only copy, and it already has the write. A store
        // that does not answer reads the same: nothing is patched during an
        // outage.
        if (!stored) return 'no-session';
        // Writes this pod accepted while the store was down live in its cache
        // alone: building on the row would save, and send the room, the state
        // from before them.
        const cached = sessionCache.get(sessionId);
        const ahead = cached && (revOf(cached) > revOf(stored) || (cached === unsaved && revOf(cached) === revOf(stored)));
        const current = ahead ? cached : stored;
        // A session is only ever patched on behalf of the team that owns it,
        // the same rule `join-session` enforces (audit H1). `mutate` is not
        // even shown another team's session.
        if (stored.teamId !== teamId || current.teamId !== teamId) return 'other-team';

        // A copy built on once more that has nothing left to change (the
        // write it holds removed what the patch carried) is saved as it is:
        // the row must not keep, under the copy's revision, what the room no
        // longer has.
        const next = mutate(current) ?? (current === unsaved ? current : null);
        if (!next) return 'unchanged';

        // Built on the revision read above, whatever `mutate` put on its
        // answer: a dropped `_rev` would read as stale on every attempt, and a
        // raised one would overwrite a socket write that landed meanwhile.
        const result = await dataStore.saveSessionState(sessionId, { ...next, _rev: current._rev });
        if (result.success) {
          // A write this pod accepted while the store failed for it can have
          // moved its copy past what was just saved. Sending the saved state
          // would move the room back: build on that copy once more instead.
          const latest = sessionCache.get(sessionId);
          if (revOf(latest) > revOf(result.data)) continue;
          // Degraded mode stamps a write it accepts with the copy's revision
          // plus one: during this save, the revision the save took. The copy
          // then holds, under that one revision, a write the saved row lacks.
          if (revOf(latest) === revOf(result.data) && !valuesEqual(latest, result.data)) {
            unsaved = latest;
            continue;
          }
          sessionCache.set(sessionId, result.data);
          io.to(sessionId).emit('session-update', result.data);
          return 'patched';
        }
        // A socket write landed between the read and the save: read the newer
        // state and try again rather than overwrite it.
      }
      console.warn(`[Server] ${purpose} of ${JSON.stringify(sessionId)} not carried into its live session: it kept changing (${maxAttempts} attempts)`);
      return 'conflict';
    } catch (err) {
      console.warn(`[Server] ${purpose} of ${JSON.stringify(sessionId)} not carried into its live session`, err);
      return 'failed';
    }
  };

const createLiveSessionRename = ({ dataStore, sessionCache, io, maxAttempts = DEFAULT_MAX_ATTEMPTS }) => {
  const patch = createLiveSessionPatch({ dataStore, sessionCache, io, maxAttempts });
  return async ({ teamId, sessionId, name }) => {
    const outcome = await patch({
      teamId,
      sessionId,
      purpose: 'Rename',
      mutate: (current) => (current.name === name ? null : { ...current, name })
    });
    return outcome === 'patched' ? 'renamed' : outcome;
  };
};

export { createLiveSessionPatch, createLiveSessionRename, NO_OP_LIVE_SESSION_PATCH, NO_OP_LIVE_SESSION_RENAME };
