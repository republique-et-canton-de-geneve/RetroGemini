// Server-side authorization for live session updates. Clients send full
// session blobs over `update-session`; the UI only hides the facilitator
// controls, so the server must be the one to stop a non-facilitator blob from
// altering facilitator-only state (phase navigation, reveal toggles, vote
// allocation, column/template structure...).
//
// It stops it by *restoring* those fields from the authoritative state and
// keeping the rest of the write (`restoreProtectedFields`), not by refusing the
// whole blob. Refusing was what turned one stale field into lost tickets
// (incident ISS, 2026-10-12): a participant's client still holding a retro's
// old name sent it with every write, every write was refused with the cards in
// it, the client re-sent the same blob forever, and each unconfirmed card left
// the author's screen when its pending-creation TTL ran out. The two are
// equally strict — after restoration `findProtectedFieldViolations` finds
// nothing, which `__tests__/sessionGuardRestore.test.ts` pins for every entry.

import { isFacilitatorIdValue } from '../../utils/sessionFacilitator.js';

// Top-level session fields only the facilitator may change. Covers both retro
// and health check sessions; fields absent from a session type simply never
// differ. "The facilitator" is the session's (51.0, utils/sessionFacilitator.js):
// the member it names, else the team's facilitator.
const PROTECTED_SESSION_FIELDS = [
  'phase',
  // The guided phase an open board resumes at when the facilitator turns it
  // back (utils/openBoard.ts). Written with `phase`, by the same gesture.
  'guidedPhase',
  'status',
  'name',
  'date',
  'columns',
  'icebreakerQuestion',
  // Who answers the icebreaker next (utils/speakerDraw.ts): drawn by the
  // facilitator, shown on every screen. A participant who could write it
  // would put another name there, or skip their own turn.
  'speakerDraw',
  'discussionFocusId',
  'reviewSummary',
  'templateId',
  'templateName',
  // The language the retro's template was created in. It decides which list
  // "Random" draws icebreaker questions from, so it is template structure like
  // `columns` — a participant flipping it would change the facilitator's
  // session content.
  'templateLanguage',
  // Which numbers of the retro's name go up in the next retro's proposed name
  // (utils/sessionName.ts). Chosen by the facilitator who started the retro.
  'nameIncrements',
  'dimensions',
  // Which closed actions this retro puts to the team. Facilitator-built, and
  // persisted with the retro as the record of what has already been asked — so
  // a participant who could write it could plant a false "already asked" marker
  // and silently drop actions from every future round. Unlike
  // `openActionsSnapshot` no client heals this one (see mergeRemoteSession),
  // which is what makes protecting it safe as well as correct.
  'closedActionsSnapshot',
  // Who facilitates this session (51.0, utils/sessionFacilitator.js). Its
  // facilitator hands it on; the team's facilitator may also take it back,
  // the one field the guard leaves them while another member facilitates
  // (`keep` below, socketHandlers.js).
  'facilitatorId',
  // The session's copy of the team's agreements, and the facilitator's
  // decisions on the proposals made in it (docs/agents/agreements.md). The
  // agreement routes write both through the session compare-and-swap, the
  // facilitator's client after them; proposals and votes stay everyone's.
  'teamAgreements',
  'agreementDecisions',
  // How many times the facilitator reset everyone's votes (utils/voteOptions.ts).
  // The merges read a new round as every vote taken back
  // (components/session/boardOptions/voteResetLedger.ts): a participant who
  // could move it would make every screen drop its own unconfirmed votes.
  'voteRound'
];

// settings.* keys reserved to the facilitator. Retrospectives and health checks
// share one timer (utils/sessionTimer.ts), so the timer rules below hold for
// both. The timer runtime fields
// (timerRunning, timerSeconds, timerStartedAt, timerAcknowledged) and
// participantsPanelCollapsed are intentionally NOT protected: every client
// legitimately writes them (timer-expiry sync, alarm acknowledgement, and the
// panel toggle that health-check clients predating the local panel state still
// send during a rolling update).
const PROTECTED_SETTINGS_FIELDS = [
  'isAnonymous',
  'maxVotes',
  'oneVotePerTicket',
  'revealBrainstorm',
  'revealHappiness',
  'revealRoti',
  // Impact votes stay hidden until the facilitator reveals them. A participant
  // who could flip this would expose everyone's rating of an action that names
  // a colleague — the very thing the hiding exists to prevent.
  'revealActionImpact',
  'colorBy',
  'showParticipantVotes',
  'timerInitial',
  // The duration the facilitator set for each phase, which entering the phase
  // again starts from (utils/sessionTimer.ts → phaseTimerSeconds): a timebox
  // is the facilitator's call, as the run length is.
  'timerPhaseSeconds',
  // The vote rules an open board adds (utils/voteBudget.ts, utils/boardView.ts):
  // a participant who could lift the budget, re-open voting or show the totals
  // would decide them for everyone.
  'unlimitedVotes',
  'votingDisabled',
  'voteCountHidden',
  // Whether the actions added in the session go to the AI on their own (49.0,
  // server/services/proposalReviews.js; absent means on): the facilitator's
  // call, in retros and health checks alike. A participant who could write it
  // would switch the check off for everyone, or on against that call.
  'aiActionReview',
  // "I'm finished" waits until every vote is placed (utils/voteOptions.ts), and
  // which topics the Discuss step takes up (utils/discussScope.ts): a
  // participant who could write them would finish with votes in hand, or
  // choose for the room what it discusses.
  'mustCastAllVotes',
  'discussScope',
  'discussTopCount',
  // The Welcome step's opening question (utils/moodQuestions.js; absent means
  // the sprint question). A participant who could write it would change the
  // question everyone is answering. The answers themselves are everyone's.
  'moodQuestion',
  // Kudos turned off for the session (docs/agents/session-tools.md; absent
  // means on): the facilitator's call, in retros and health checks alike. The
  // kudos and the polls themselves stay everyone's to write.
  'kudosDisabled'
];

// Deep structural equality, insensitive to object key order, with null and
// undefined treated as equivalent (clients round-trip blobs through JSON and
// optional fields flip between the two).
const valuesEqual = (a, b) => {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => valuesEqual(item, b[index]));
  }

  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (!valuesEqual(a[key], b[key])) return false;
  }
  return true;
};

// The stored state as the guard compares a write with it. A `facilitatorId` of
// another shape already stored names nobody (utils/sessionFacilitator.js) and
// is never written back (`keepValidFacilitatorId`), so it reads as absent: the
// next write drops it, whoever sends it.
const guardedState = (authoritative) => {
  if (!authoritative || typeof authoritative !== 'object' || isFacilitatorIdValue(authoritative.facilitatorId)) return authoritative;
  const { facilitatorId: _malformed, ...state } = authoritative;
  return state;
};

// Returns the list of facilitator-only field paths the incoming blob would
// change relative to the authoritative state (empty array = authorized for
// anyone). Pure and side-effect free so it can be unit-tested directly.
const findProtectedFieldViolations = (incoming, authoritative) => {
  const violations = [];
  if (!incoming || !authoritative) return violations;

  const stored = guardedState(authoritative);
  for (const field of PROTECTED_SESSION_FIELDS) {
    if (!valuesEqual(incoming[field], stored[field])) {
      violations.push(field);
    }
  }

  const incomingSettings = incoming.settings ?? {};
  const authoritativeSettings = authoritative.settings ?? {};
  for (const field of PROTECTED_SETTINGS_FIELDS) {
    if (!valuesEqual(incomingSettings[field], authoritativeSettings[field])) {
      violations.push(`settings.${field}`);
    }
  }

  // `leftUsers` (retros and health checks) takes the counters' denominators:
  // whoever is in it stops being waited for, on every completion and vote
  // counter. Only the facilitator marks someone as having left, so only the
  // facilitator may ADD an id. Removing one stays open to everyone, and must:
  // every client clears the mark of a participant who reconnects, and each
  // participant clears their own when they reopen the session — older clients
  // included, during a rolling update. A full field lock would refuse those.
  if (incoming.leftUsers != null && !Array.isArray(incoming.leftUsers)) {
    violations.push('leftUsers');
  } else {
    const alreadyLeft = new Set(Array.isArray(authoritative.leftUsers) ? authoritative.leftUsers : []);
    if ((incoming.leftUsers ?? []).some((id) => !alreadyLeft.has(id))) {
      violations.push('leftUsers');
    }
  }

  return violations;
};

const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// Sets `target[key]` to a private copy of `source[key]`, or removes it when the
// source has none. A copy, because the authoritative state is the pod's cached
// blob: sharing a nested object with it would let a later edit of the saved
// blob reach into the cache.
const restoreKey = (target, source, key) => {
  if (source && hasOwn(source, key) && source[key] !== undefined) {
    target[key] = structuredClone(source[key]);
  } else {
    delete target[key];
  }
};

// The participant-safe version of `incoming`: every facilitator-only field
// that differs from `authoritative` is put back to the authoritative value (or
// removed, when the authoritative state has none), and everything else —
// tickets, votes, happiness, the timer runtime fields — is kept as sent.
//
// Returns `{ blob, restored }`, where `restored` lists the field paths it put
// back in the same notation as `findProtectedFieldViolations` (`name`,
// `settings.maxVotes`, `leftUsers`), or `{ reject: 'malformed' }` for a shape
// that cannot be restored field by field (`leftUsers` that is not an array,
// `settings` that is not a plain object). Pure: neither input is mutated, and
// when nothing differs the incoming blob is returned as is.
//
// `keep` names top-level fields left as sent: the team's facilitator's choice
// of who facilitates a session another member facilitates (51.0).
const restoreProtectedFields = (incoming, authoritative, { keep = [] } = {}) => {
  if (!isPlainObject(incoming)) return { reject: 'malformed' };
  if (incoming.leftUsers != null && !Array.isArray(incoming.leftUsers)) return { reject: 'malformed' };
  if (incoming.settings != null && !isPlainObject(incoming.settings)) return { reject: 'malformed' };

  const auth = isPlainObject(authoritative) ? guardedState(authoritative) : {};
  const restored = [];
  const blob = { ...incoming };

  for (const field of PROTECTED_SESSION_FIELDS) {
    if (keep.includes(field)) continue;
    if (!valuesEqual(incoming[field], auth[field])) {
      restoreKey(blob, auth, field);
      restored.push(field);
    }
  }

  const authSettings = isPlainObject(auth.settings) ? auth.settings : {};
  const incomingSettings = incoming.settings ?? {};
  const settingsToRestore = PROTECTED_SETTINGS_FIELDS.filter(
    (field) => !valuesEqual(incomingSettings[field], authSettings[field])
  );
  if (settingsToRestore.length > 0) {
    // A fresh object: the incoming one belongs to the caller.
    const settings = { ...incomingSettings };
    for (const field of settingsToRestore) {
      restoreKey(settings, authSettings, field);
      restored.push(`settings.${field}`);
    }
    blob.settings = settings;
  }

  // Additions are dropped, removals kept — the same asymmetry the guard
  // applies (see `findProtectedFieldViolations`): clearing a mark is every
  // client's job, setting one is the facilitator's.
  if (Array.isArray(incoming.leftUsers)) {
    const alreadyLeft = new Set(Array.isArray(auth.leftUsers) ? auth.leftUsers : []);
    const kept = incoming.leftUsers.filter((id) => alreadyLeft.has(id));
    if (kept.length !== incoming.leftUsers.length) {
      blob.leftUsers = kept;
      restored.push('leftUsers');
    }
  }

  return { blob: restored.length > 0 ? blob : incoming, restored };
};

// A `facilitatorId` that names no member is put back to the stored one (or
// removed, when there is none), whoever sends it, the facilitator included:
// a session is facilitated by a member or by the team's facilitator, never by
// another value (51.0, utils/sessionFacilitator.js). Returns `{ blob,
// restored }` like `restoreProtectedFields`, the incoming blob as is when its
// value is one a session may store.
const keepValidFacilitatorId = (incoming, authoritative) => {
  if (!isPlainObject(incoming) || isFacilitatorIdValue(incoming.facilitatorId)) return { blob: incoming, restored: [] };
  const blob = { ...incoming };
  // The stored value only when it is one itself: a value of another shape
  // already stored is dropped too, never written back.
  const stored = isPlainObject(authoritative) && isFacilitatorIdValue(authoritative.facilitatorId) ? authoritative : {};
  restoreKey(blob, stored, 'facilitatorId');
  return { blob, restored: ['facilitatorId'] };
};

// Whether two session blobs hold the same content, ignoring the revision stamp
// and the save time the server adds. Used to tell a write that carried nothing
// but facilitator-only changes (restored away: there is nothing left to save)
// from one that also carried the participant's own data (save what remains).
const isSameSessionState = (a, b) => {
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const { _rev: _revA, _updatedAt: _updatedA, ...contentA } = a;
  const { _rev: _revB, _updatedAt: _updatedB, ...contentB } = b;
  return valuesEqual(contentA, contentB);
};

export {
  findProtectedFieldViolations,
  keepValidFacilitatorId,
  restoreProtectedFields,
  isSameSessionState,
  valuesEqual,
  PROTECTED_SESSION_FIELDS,
  PROTECTED_SETTINGS_FIELDS
};
