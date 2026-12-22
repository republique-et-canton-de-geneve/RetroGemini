/**
 * Kudos: the rules the session screens, the meeting export and the
 * Dashboard share (docs/agents/session-tools.md).
 *
 * A kudos is one participant's thanks to another, given in a retrospective or
 * a health check: a kind, a recipient and an optional short message, stored
 * in the session's `kudos` list. Every client writes that list, so everything
 * stored is read as data until checked here: an older or hand-edited record
 * must never break a screen.
 *
 * The facilitator can turn kudos off for one session
 * (`settings.kudosDisabled`, facilitator-only in server/services/sessionGuard.js);
 * the kudos already given stay readable.
 */

import { isAgreementId, oneLine } from './agreements.js';
import { cutCodeUnits } from './textCut.js';

/** The six kinds, in the order the form offers them. */
export const KUDOS_KINDS = Object.freeze(['thanks', 'greatJob', 'proud', 'congrats', 'impressive', 'happy']);

/** A message is one short line; the field shows the same limit. */
export const KUDOS_MESSAGE_MAX_LENGTH = 140;

/** Kudos one sender may give one recipient in one session. */
export const KUDOS_PER_RECIPIENT_MAX = 3;

/** Kudos one session holds, so the record stays small. */
export const KUDOS_PER_SESSION_MAX = 300;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** An id as sessions store one, a person's or a card's: a short non-empty string. */
const isStoredId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128;

export const isKudosKind = (value) => KUDOS_KINDS.includes(value);

/**
 * A message as stored and shown: one line (control characters and half
 * characters removed, whitespace collapsed), cut at the limit without halving
 * an emoji. Anything but text is no message.
 *
 * @returns {string}
 */
export const cleanKudosMessage = (value) =>
  (typeof value === 'string' ? cutCodeUnits(oneLine(value), KUDOS_MESSAGE_MAX_LENGTH).trim() : '');

const isKudos = (value) =>
  isPlainObject(value)
  && isAgreementId(value.id)
  && isKudosKind(value.kind)
  && isStoredId(value.fromId)
  && isStoredId(value.toId)
  && value.fromId !== value.toId
  && (value.message === undefined || typeof value.message === 'string')
  && typeof value.createdAt === 'number'
  && Number.isFinite(value.createdAt);

/**
 * The well-formed kudos of a session, in their stored order. Filtered, never
 * rewritten: a write that keeps the list keeps everyone's entries as they
 * were, and a screen cleans a message as it shows it (`cleanKudosMessage`).
 */
export const readKudos = (value) => (Array.isArray(value) ? value.filter(isKudos) : []);

/**
 * The card a kudos was written with, which draws it (docs/agents/session-tools.md,
 * *Written with the card*). Null for a kudos sent from the side panel or a
 * card's tools, and for an id that is not one: the kudos is still read, and
 * shows in the side panel only.
 *
 * @returns {string | null}
 */
export const kudosCardId = (kudos) => (isPlainObject(kudos) && isStoredId(kudos.ticketId) ? kudos.ticketId : null);

/** Whether the facilitator turned kudos off for this session (absent means on). */
export const kudosDisabled = (session) =>
  isPlainObject(session) && isPlainObject(session.settings) && session.settings.kudosDisabled === true;

/** How many kudos `fromId` has given `toId` in this list. */
export const kudosSentCount = (kudos, fromId, toId) =>
  readKudos(kudos).filter((entry) => entry.fromId === fromId && entry.toId === toId).length;

/**
 * Why `fromId` may not give `toId` a kudos now, or null when they may:
 * `self` (never oneself), `limit` (three already), `full` (the session holds
 * its maximum).
 *
 * @returns {'self' | 'limit' | 'full' | null}
 */
export const kudosRefusal = (kudos, fromId, toId) => {
  if (fromId === toId) return 'self';
  if (kudosSentCount(kudos, fromId, toId) >= KUDOS_PER_RECIPIENT_MAX) return 'limit';
  if (readKudos(kudos).length >= KUDOS_PER_SESSION_MAX) return 'full';
  return null;
};

/**
 * How many kudos each person received across a team's stored sessions,
 * retrospectives and health checks alike: what the Dashboard's Members tab
 * shows. Read-only, computed from the sessions the team record holds.
 *
 * @returns {Map<string, number>}
 */
export const kudosReceivedCounts = (team) => {
  const counts = new Map();
  if (!isPlainObject(team)) return counts;
  const sessions = [
    ...(Array.isArray(team.retrospectives) ? team.retrospectives : []),
    ...(Array.isArray(team.healthChecks) ? team.healthChecks : [])
  ];
  for (const session of sessions) {
    if (!isPlainObject(session)) continue;
    for (const entry of readKudos(session.kudos)) counts.set(entry.toId, (counts.get(entry.toId) ?? 0) + 1);
  }
  return counts;
};
