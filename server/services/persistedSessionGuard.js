import { findProtectedFieldViolations, keepValidFacilitatorId, restoreProtectedFields } from './sessionGuard.js';
import { sessionRoleOf } from '../../utils/sessionFacilitator.js';

/**
 * What the routes that persist a whole session into the team record
 * (`POST /api/team/:teamId/retrospective/:retroId`, `…/healthcheck/:hcId`)
 * store of the blob they are sent (docs/agents/data-persistence.md →
 * *Session persists*).
 *
 * The record's copy is not only an archive. The Dashboard and the Insights
 * tab read it (status, phase, reveals), the ratings round reads its
 * "already asked" markers (`closedActionsSnapshot`), the agreement routes its
 * named facilitator, the Jira builder and the summary e-mail its content —
 * and the facilitator's own client pushes it into the live session on
 * opening, the session's compare-and-swap accepting a higher stamp. So a
 * save is checked as a socket write is (docs/agents/realtime.md):
 *
 * - **Shape.** A known field holds the type the screens write: a list is a
 *   list, an object a plain object, a name, date, status or phase text.
 *   Anything else refuses the whole save (`invalid_session`).
 * - **Facilitator-only fields** (`sessionGuard.js`) changed by anyone but the
 *   session's facilitator are put back, the rest of the save kept, by the
 *   socket path's rule (`sessionRoleOf`): the member the session names, or
 *   the team's facilitator while it names nobody; the team's facilitator
 *   while it names someone else changes only who facilitates it. The baseline
 *   is the live session when there is one — the authority, which the record's
 *   copy lags by a save — else the record's copy. Identity is what the client
 *   says (`actorId`, decision D2), with one rule of the agreement routes: an
 *   invitation link never acts as the team's own facilitator. A save without
 *   an actor (a client of the release before) is the facilitator's when its
 *   credential opens the facilitator seat, a participant's otherwise.
 * - **Revision.** A `_rev` above the live session's is one the session never
 *   reached: it is brought down to the live one, so a copy cannot outrank
 *   the session it is pushed into.
 * - **What every screen reads.** The lists and maps a kind of session always
 *   holds (types.ts) are read without a check, the Dashboard's body on every
 *   render: a save that leaves one out stores it empty, and no list keeps an
 *   entry that is not an object (nor a health check's ratings a row that is
 *   not one). One POST from an invitation link stored a retro with no
 *   `actions`, and the Dashboard threw for every member of the team.
 *
 * Creating a session (no copy stored, no live session) has nothing to judge
 * against, as on the socket path: only the shape, the facilitator id's shape
 * and the lists every screen reads are checked.
 */

const LIST_FIELDS = [
  'columns', 'tickets', 'groups', 'actions', 'participants', 'finishedUsers', 'autoFinishedUsers', 'leftUsers',
  'dimensions', 'openActionsSnapshot', 'historyActionsSnapshot', 'closedActionsSnapshot', 'teamAgreements'
];
const OBJECT_FIELDS = ['settings', 'happiness', 'roti', 'ratings', 'agreementDecisions'];
const TEXT_FIELDS = ['name', 'date', 'status', 'phase'];

// The lists and maps each kind of session always holds (types.ts).
const ALWAYS_HELD = {
  retrospective: { lists: ['columns', 'tickets', 'groups', 'actions', 'finishedUsers'], maps: ['settings', 'happiness', 'roti'] },
  healthCheck: { lists: ['dimensions', 'actions', 'finishedUsers'], maps: ['settings', 'ratings', 'roti'] }
};
// The lists whose entries are objects.
const OBJECT_LISTS = [
  'columns', 'tickets', 'groups', 'actions', 'participants', 'dimensions',
  'openActionsSnapshot', 'historyActionsSnapshot', 'closedActionsSnapshot', 'teamAgreements'
];

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const present = (blob, field) => Object.prototype.hasOwnProperty.call(blob, field) && blob[field] !== undefined;

/**
 * The blob as every screen can read it: the lists and maps its kind always
 * holds are there, empty when the save left one out; no list holds an entry
 * that is not an object; a health check's ratings hold an object per person.
 *
 * @param {Record<string, unknown>} blob a blob of the session shape (`hasSessionShape`)
 * @param {'retrospective' | 'healthCheck'} kind
 */
export const withReadableLists = (blob, kind) => {
  const held = ALWAYS_HELD[kind] ?? { lists: [], maps: [] };
  const next = { ...blob };
  for (const field of held.lists) if (!present(next, field)) next[field] = [];
  for (const field of held.maps) if (!present(next, field)) next[field] = {};
  for (const field of OBJECT_LISTS) {
    if (Array.isArray(next[field])) next[field] = next[field].filter(isPlainObject);
  }
  if (isPlainObject(next.ratings)) {
    next.ratings = Object.fromEntries(Object.entries(next.ratings).filter(([, row]) => isPlainObject(row)));
  }
  return next;
};

/** Whether every known field of a session blob holds the type the screens write. */
export const hasSessionShape = (blob) =>
  isPlainObject(blob)
  && LIST_FIELDS.every((field) => !present(blob, field) || Array.isArray(blob[field]))
  && OBJECT_FIELDS.every((field) => !present(blob, field) || isPlainObject(blob[field]))
  && TEXT_FIELDS.every((field) => !present(blob, field) || typeof blob[field] === 'string');

const roleOf = ({ baseline, team, actorId, seat }) => {
  if (typeof actorId !== 'string' || !actorId) return seat ? 'facilitator' : 'participant';
  const member = (Array.isArray(team?.members) ? team.members : []).find((row) => row?.id === actorId);
  // An invitation link never acts for the team's own facilitator.
  const teamRole = member?.role === 'facilitator' && !seat ? 'participant' : member?.role;
  return sessionRoleOf({ session: baseline, userId: actorId, teamRole });
};

/**
 * @param {{ kind: 'retrospective' | 'healthCheck', incoming: unknown, stored: unknown, live: unknown, team: unknown, actorId: unknown, seat: boolean }} save
 *   `stored`: the record's copy, `live`: the live session of this team, each
 *   or `null`; `seat`: whether the credential opens the facilitator seat.
 * @returns {{ blob: Record<string, unknown>, restored: string[] } | { error: 'invalid_session' }}
 */
export const guardPersistedSession = ({ kind, incoming, stored, live, team, actorId, seat }) => {
  if (!hasSessionShape(incoming)) return { error: 'invalid_session' };
  const baseline = isPlainObject(live) ? live : (isPlainObject(stored) ? stored : null);
  const shape = keepValidFacilitatorId(incoming, baseline);
  let blob = shape.blob;
  let restored = [...shape.restored];
  if (baseline && findProtectedFieldViolations(blob, baseline).length > 0) {
    const role = roleOf({ baseline, team, actorId, seat });
    if (role !== 'facilitator') {
      const restoration = restoreProtectedFields(blob, baseline, { keep: role === 'team-facilitator' ? ['facilitatorId'] : [] });
      if (restoration.reject) return { error: 'invalid_session' };
      blob = restoration.blob;
      restored = [...new Set([...restored, ...restoration.restored])];
    }
  }
  const liveRev = isPlainObject(live) ? Number(live._rev) : NaN;
  if (Number.isFinite(liveRev) && Number(blob._rev) > liveRev) blob = { ...blob, _rev: liveRev };
  return { blob: withReadableLists(blob, kind), restored };
};
