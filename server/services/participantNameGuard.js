import { isNameTime } from '../../utils/memberName.js';

// The dates of participants' names on a live session write (AGENTS.md,
// *Avatars*, "Your own name").
//
// A participant entry's `nameAt` makes its name win: the roster merge keeps a
// dated name over the name a socket joined under
// (components/session/sessionRoster.ts), and the retrospective's first-state
// reconcile keeps it over an older team record (utils/memberName.js →
// reconciledNameAndDate). Only the own-name route is meant to give a name that
// weight: it dates the member's row with the server's clock, then the live
// session's copy with the same date. But every client of a session writes the
// whole participant list, dates included, so any of them could date a name of
// its choosing onto someone else's entry, and that name would then outlast
// every roster merge and every reconcile for as long as the session lasts.
//
// So `update-session` keeps a date only when the server can vouch for it:
//   - the stored session already holds that entry with that very name and
//     date (the route's patch, or a write this check let through), which needs
//     no read; or
//   - the team record's row for that member, active or archived, holds the
//     same name and date: a client took the record's later rename (the roster
//     merge, the reconcile) before the route's patch reached the session. The
//     record's dates are the route's alone: `/members` and `/update` store no
//     date a client sends (teamMemberNameRoutes.js → keepRenamedNames).
// Any other date is dropped and the name kept. A name without a date is what
// every participant entry was before 48.0, and the roster and the record put
// it right as they always have. Fails closed: when the member rows cannot be
// read, a date the stored session does not hold is dropped.

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// One key per id, name and date. JSON keeps any two different triples apart,
// whatever characters a name holds.
const entryKey = (entry) => JSON.stringify([entry.id, entry.name, entry.nameAt]);

const isDated = (entry) => isObject(entry) && isNameTime(entry.nameAt);

const participantsOf = (blob) => (isObject(blob) && Array.isArray(blob.participants) ? blob.participants : null);

// The dated entries the stored session holds, as keys.
const heldKeys = (authoritative) => new Set((participantsOf(authoritative) ?? []).filter(isDated).map(entryKey));

/**
 * True when `incoming` carries a dated participant entry that `authoritative`
 * (the stored session, or null) does not hold as it is: it can only be vouched
 * for against the team's member rows, which the caller then reads.
 */
const needsMemberRows = (incoming, authoritative) => {
  const participants = participantsOf(incoming);
  if (!participants) return false;
  const held = heldKeys(authoritative);
  return participants.some((entry) => isDated(entry) && !held.has(entryKey(entry)));
};

/**
 * `{ blob, dropped }`: `incoming` with the date taken off every participant
 * entry the server cannot vouch for, and the ids of those entries. `members`
 * is the team record's member rows, active and archived, or null when they
 * could not be read. When nothing is dropped, `blob` is `incoming` itself.
 * Pure: neither blob nor any row is changed.
 */
const vouchParticipantNames = (incoming, authoritative, members) => {
  const participants = participantsOf(incoming);
  if (!participants) return { blob: incoming, dropped: [] };

  const held = heldKeys(authoritative);
  const recorded = new Set(
    (Array.isArray(members) ? members : [])
      .filter((row) => isDated(row) && typeof row.id === 'string' && typeof row.name === 'string')
      .map(entryKey)
  );

  const dropped = [];
  const vouched = participants.map((entry) => {
    if (!isDated(entry)) return entry;
    const key = entryKey(entry);
    if (held.has(key) || recorded.has(key)) return entry;
    dropped.push(entry.id);
    const { nameAt: _nameAt, ...undated } = entry;
    return undated;
  });

  return dropped.length > 0 ? { blob: { ...incoming, participants: vouched }, dropped } : { blob: incoming, dropped };
};

export { needsMemberRows, vouchParticipantNames };
