/**
 * Single sign-on: the rules of the links between a person and their teams
 * (`docs/agents/sso.md`). Pure — no store, no clock, no request — so the
 * routes and the tests read the same rules.
 *
 * ## The record
 *
 * One `oidc-identity:{id}` row per person who linked at least one team:
 *
 * ```json
 * { "v": 1, "issuer": "https://sso.example.org/realms/example", "subject": "…",
 *   "name": "Ada Lovelace", "email": "ada@example.org",
 *   "createdAt": "…", "lastSignInAt": "…",
 *   "teams": { "<teamId>": { "role": "facilitator" | "participant",
 *                            "memberId": "<member id>" (participant only),
 *                            "sessionEpoch": "<the team's epoch when linked>",
 *                            "linkedAt": "…" } } }
 * ```
 *
 * ## Why a link remembers the team's session epoch
 *
 * A link is made with the team's own access: its password (the facilitator's)
 * or an invitation link (a participant's). Changing the password gives the team
 * a new session epoch and revokes every session and every invitation link
 * (decision D3b); a link that outlived it would keep open a door the team just
 * closed. So a link opens the team only while the epoch it was made under is
 * still the team's, and is shown as revoked otherwise: the facilitator links
 * it again with the new password, a participant with a new invitation link.
 * A participant's link also needs their member to still be on the roster.
 */

import { createHash } from 'crypto';
import { isValidRaterId } from '../../utils/actionImpact.js';

export const SSO_RECORD_VERSION = 1;
export const SSO_ROLES = Object.freeze(['facilitator', 'participant']);

/**
 * The most teams one person's record links (the 47.0 review): every
 * `/session` reads each link's team, so a record cannot grow without end. No
 * person runs this many retrospective teams; a team already linked can always
 * be linked again.
 */
export const SSO_MAX_LINKS = 100;

/**
 * What an updater given to `dataStore.updateSsoIdentity` answers to remove the
 * row: the identity no longer opens any team, and a record of who signed in is
 * kept no longer than it serves.
 */
export const SSO_IDENTITY_DELETE = Symbol('sso-identity-delete');

// What a team id may be to become a key of `teams`. Wide enough for every id a
// release ever minted or an archive brought in, and never one that names a
// property every object has.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const TEAM_ID = /^[^\s\p{Cc}]{1,128}$/u;

export const isLinkableTeamId = (teamId) =>
  typeof teamId === 'string' && TEAM_ID.test(teamId) && !UNSAFE_KEYS.has(teamId);

/**
 * The id of a person's record: one digest of the provider's issuer and the
 * person's subject there. The subject is unique per issuer only, so both go
 * in; a digest keeps the key short and of one alphabet whatever a provider
 * uses as a subject.
 */
export const ssoIdentityId = (issuer, subject) =>
  createHash('sha256').update(`${issuer}\n${subject}`, 'utf8').digest('base64url');

const isPlainRecord = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

/** One stored link read as data, or null when it is not one. */
const readLink = (teamId, raw) => {
  if (!isLinkableTeamId(teamId) || !isPlainRecord(raw)) return null;
  const { role, memberId, sessionEpoch, linkedAt } = raw;
  if (!SSO_ROLES.includes(role)) return null;
  if (typeof sessionEpoch !== 'string' || sessionEpoch === '') return null;
  if (role === 'participant' && !isValidRaterId(memberId)) return null;
  return {
    teamId,
    role,
    memberId: role === 'participant' ? memberId : null,
    sessionEpoch,
    linkedAt: typeof linkedAt === 'string' ? linkedAt : null
  };
};

/** Every readable link of a record, in the record's order. */
export const readLinks = (record) => {
  if (!isPlainRecord(record) || !isPlainRecord(record.teams)) return [];
  return Object.entries(record.teams)
    .map(([teamId, raw]) => readLink(teamId, raw))
    .filter(Boolean);
};

/** One link of a record, or null. */
export const findLink = (record, teamId) => {
  if (!isLinkableTeamId(teamId) || !isPlainRecord(record) || !isPlainRecord(record.teams)) return null;
  return Object.hasOwn(record.teams, teamId) ? readLink(teamId, record.teams[teamId]) : null;
};

const storedLink = ({ role, memberId, sessionEpoch, linkedAt }) => (
  role === 'participant'
    ? { role, memberId, sessionEpoch, linkedAt }
    : { role, sessionEpoch, linkedAt }
);

/**
 * The record with `teamId` linked, and whether anything changed.
 *
 * A facilitator link is never replaced by a participant one while it is still
 * current: a facilitator who opens their own team's invitation link (to test
 * it, or to join from a phone) stays the team's facilitator. A revoked one is
 * replaced. A participant link follows the latest member chosen.
 *
 * @param {object | null} record the stored record, or null for a first link
 * @param {{ identity: { issuer: string, subject: string, name: string | null, email: string | null },
 *   teamId: string, role: 'facilitator' | 'participant', memberId?: string | null,
 *   sessionEpoch: string, now: string }} link
 * @returns {{ record: object, changed: boolean, role: 'facilitator' | 'participant' | null, refused?: 'limit' }}
 *   `refused: 'limit'` (and `role: null`) for a new team past `SSO_MAX_LINKS`.
 */
export const withLink = (record, { identity, teamId, role, memberId = null, sessionEpoch, now }) => {
  if (!isLinkableTeamId(teamId)) throw new TypeError('withLink: the team id cannot be linked');
  if (!SSO_ROLES.includes(role)) throw new TypeError('withLink: unknown role');
  if (role === 'participant' && !isValidRaterId(memberId)) throw new TypeError('withLink: a participant link needs a member id');
  if (typeof sessionEpoch !== 'string' || sessionEpoch === '') throw new TypeError('withLink: the session epoch is missing');

  const base = isPlainRecord(record)
    ? { ...record, teams: isPlainRecord(record.teams) ? { ...record.teams } : {} }
    : {
      v: SSO_RECORD_VERSION,
      issuer: identity.issuer,
      subject: identity.subject,
      name: identity.name ?? null,
      email: identity.email ?? null,
      createdAt: now,
      lastSignInAt: now,
      teams: {}
    };

  // A link already stored means a record was: these two answers write nothing.
  const current = findLink(base, teamId);
  if (current && current.role === 'facilitator' && role === 'participant' && current.sessionEpoch === sessionEpoch) {
    return { record: base, changed: false, role: 'facilitator' };
  }
  const unchanged = current
    && current.role === role
    && current.sessionEpoch === sessionEpoch
    && (role === 'facilitator' || current.memberId === memberId);
  if (unchanged) return { record: base, changed: false, role };
  if (!current && readLinks(base).length >= SSO_MAX_LINKS) {
    return { record: base, changed: false, role: null, refused: 'limit' };
  }

  // Defined, not assigned: whatever the key, it becomes an own property of
  // this record's map and never reaches a prototype.
  Object.defineProperty(base.teams, teamId, {
    value: storedLink({ role, memberId, sessionEpoch, linkedAt: now }),
    enumerable: true,
    writable: true,
    configurable: true
  });
  return { record: base, changed: true, role };
};

/**
 * The record without the links to `teamIds`, or null when nothing changes.
 * `empty: true` when no link is left: the caller removes the whole row.
 */
export const withoutLinks = (record, teamIds) => {
  if (!isPlainRecord(record) || !isPlainRecord(record.teams)) return null;
  const remove = new Set(teamIds.filter((teamId) => Object.hasOwn(record.teams, teamId)));
  if (remove.size === 0) return null;
  const teams = {};
  for (const [teamId, raw] of Object.entries(record.teams)) {
    if (!remove.has(teamId)) teams[teamId] = raw;
  }
  return { record: { ...record, teams }, empty: readLinks({ teams }).length === 0 };
};

/**
 * The record refreshed with what the provider said at this sign-in, or null
 * when there is no record (nobody is stored before their first link).
 */
export const withSignIn = (record, { name, email, now }) => {
  if (!isPlainRecord(record)) return null;
  return { ...record, name: name ?? null, email: email ?? null, lastSignInAt: now };
};

/**
 * Whether a link opens its team now.
 *
 * `authState` is `dataStore.loadTeamAuthState`'s answer; `members` the team's
 * active roster (a summary's or the record's), needed for a participant.
 * Answers 'team_not_found', 'revoked' (the team's password changed since the
 * link was made), 'member_removed' (the participant's member is no longer on
 * the roster, or has become the facilitator row) or 'ok'.
 */
export const linkStatus = (link, { authState, members }) => {
  if (!authState?.exists) return 'team_not_found';
  if (authState.sessionEpoch !== link.sessionEpoch) return 'revoked';
  if (link.role === 'participant') {
    const member = Array.isArray(members) ? members.find((candidate) => candidate && candidate.id === link.memberId) : null;
    if (!member || member.role === 'facilitator') return 'member_removed';
  }
  return 'ok';
};
