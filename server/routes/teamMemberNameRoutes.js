import { rateLimit } from 'express-rate-limit';
import { isValidRaterId } from '../../utils/actionImpact.js';
import { cleanMemberName, isMemberNameTaken, isNameTime } from '../../utils/memberName.js';
import { NO_OP_LIVE_SESSION_PATCH } from '../services/liveSessionRename.js';

/**
 * One person's own name (AGENTS.md, *Avatars*, "Your own name").
 *
 * The name lives on the member row, and `/members` replaces the rows
 * wholesale with whatever roster a client cached: a stale tab, or a join from
 * a roster loaded before the rename, would put the old name back. So this
 * route dates each rename with the server's clock (`nameAt` on the row, never
 * before the date it replaces), and it is the only writer of that date:
 * `/members` and `/update` keep the stored name and date over a copy that
 * does not carry exactly the stored date, and store no date a copy brings
 * (`keepRenamedNames`). A copy carrying the stored date is the latest word,
 * so the Dashboard's member edit, which sends the row it holds, works as it
 * always has.
 *
 * The team credential is the whole authorisation, as for the avatar route:
 * every person of a team holds the same one, and `/members` already lets it
 * rewrite any row. Not a privileged action, so it writes no security event.
 */

// A session id as the store keys it (`session:{id}`). Ignored, not refused,
// when it is anything else: the rename itself is still valid.
const SESSION_ID_MAX_LENGTH = 128;
const isSessionId = (value) => typeof value === 'string' && value.length > 0 && value.length <= SESSION_ID_MAX_LENGTH;

// How far ahead of this pod's clock a date another pod wrote can be: the
// difference between two pods' clocks, with room to spare.
const STAMP_CLOCK_SLACK_MS = 5 * 60 * 1000;

const isRow = (value) => value !== null && typeof value === 'object' && typeof value.id === 'string';

/**
 * Both stored member lists of `team`, the active one first: what a roster
 * copy is checked against, since a stale roster can move a member from one
 * list to the other.
 */
const storedMemberRows = (team) => [
  ...(Array.isArray(team?.members) ? team.members : []),
  ...(Array.isArray(team?.archivedMembers) ? team.archivedMembers : [])
];

/**
 * `{ team, name, nameAt }`, the team after `memberId` was renamed `name` at
 * `now` (a new team, list and row; the others are kept), or `{ error }` with
 * `'member_not_found'` (the active roster does not list them) or
 * `'name_taken'` (another member holds it, active or archived: a session
 * never drops a participant, so a former member is still listed there).
 * Pure: it runs inside the team's update, under the row lock.
 */
const renameMember = (team, memberId, name, now) => {
  const members = Array.isArray(team.members) ? team.members : [];
  const index = members.findIndex((member) => isRow(member) && member.id === memberId);
  if (index === -1) return { error: 'member_not_found' };
  if (isMemberNameTaken(storedMemberRows(team), memberId, name)) return { error: 'name_taken' };

  // Never dated before the rename it replaces, whatever this pod's clock says
  // against the pod that wrote it. The largest date a number counts exactly
  // has no next one: the rename is then dated by this clock alone.
  const current = members[index];
  const after = isNameTime(current.nameAt) ? current.nameAt + 1 : now;
  const nameAt = isNameTime(after) ? Math.max(now, after) : now;
  const nextMembers = [...members];
  nextMembers[index] = { ...current, name, nameAt };
  return { team: { ...team, members: nextMembers }, name, nameAt };
};

/**
 * The live session with `memberId`'s participant copy renamed `name` and
 * dated `nameAt`, or `null` when there is nothing to change: no such
 * participant (nobody is added here: the roster lists whoever joins), a copy
 * renamed later than this rename (two renames' patches landing out of order),
 * or a copy that already carries it. The team check is the patch's own
 * (`createLiveSessionPatch`).
 *
 * A participant entry is data: every client of the session writes it, its
 * date included. A date far ahead of both `now` and this rename is not one
 * this route wrote, and does not outrank it.
 */
const renameParticipant = (session, memberId, name, nameAt, now = Date.now()) => {
  if (!session || !Array.isArray(session.participants)) return null;
  const index = session.participants.findIndex((participant) => isRow(participant) && participant.id === memberId);
  if (index === -1) return null;
  const participant = session.participants[index];
  const listedAt = isNameTime(participant.nameAt) ? participant.nameAt : 0;
  const writtenHere = listedAt <= Math.max(now, nameAt) + STAMP_CLOCK_SLACK_MS;
  if (writtenHere && (listedAt > nameAt || (listedAt === nameAt && participant.name === name))) return null;
  const participants = [...session.participants];
  participants[index] = { ...participant, name, nameAt };
  return { ...session, participants };
};

/**
 * `incoming`, one roster list as `/members` or `/update` received it, with no
 * date this route did not write. A row the stored record dated keeps the
 * stored name and date, unless the copy carries exactly that date: it is
 * then the latest word (the Dashboard's member edit) and comes out as sent.
 * A row the record never dated keeps the copy's name and loses any date it
 * carries. Anything that is not a row comes out as it was sent, and so does
 * the list itself when nothing changes. `storedRows` is both stored lists
 * (`storedMemberRows`): a member a stale roster moves to the archived list
 * keeps the name there too.
 */
const keepRenamedNames = (incoming, storedRows) => {
  if (!Array.isArray(incoming)) return incoming;
  const dated = new Map();
  for (const row of Array.isArray(storedRows) ? storedRows : []) {
    if (!isRow(row) || typeof row.name !== 'string' || !isNameTime(row.nameAt)) continue;
    const known = dated.get(row.id);
    if (!known || known.nameAt < row.nameAt) dated.set(row.id, row);
  }

  let changed = false;
  const next = incoming.map((row) => {
    if (!isRow(row)) return row;
    const stored = dated.get(row.id);
    if (!stored) {
      if (!Object.prototype.hasOwnProperty.call(row, 'nameAt')) return row;
      changed = true;
      const { nameAt: _nameAt, ...undated } = row;
      return undated;
    }
    if (row.nameAt === stored.nameAt) return row;
    changed = true;
    return { ...row, name: stored.name, nameAt: stored.nameAt };
  });
  return changed ? next : incoming;
};

const registerTeamMemberNameRoutes = ({ app, authenticateTeam, atomicUpdateTeam, liveSessionPatch = NO_OP_LIVE_SESSION_PATCH }) => {
  // Created here, like every route module's own limiter (see the template
  // routes for why it is not passed in). Same budget as the team writes.
  const nameWriteLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false
  });

  app.post('/api/team/:teamId/member/name', nameWriteLimiter, async (req, res) => {
    try {
      const { teamId } = req.params;
      const { password, sessionToken, memberId, name, sessionId } = req.body || {};

      // The credential first, so an anonymous caller learns nothing about
      // which ids or names exist.
      const { error } = await authenticateTeam(teamId, password, sessionToken, { needsTeam: false });
      if (error) {
        return res.status(401).json({ error });
      }

      if (!isValidRaterId(memberId)) {
        return res.status(400).json({ error: 'invalid_member' });
      }
      const cleaned = cleanMemberName(name);
      if (!cleaned.ok) {
        return res.status(400).json({ error: 'invalid_name' });
      }

      let renamed = null;
      let refusal = null;
      const result = await atomicUpdateTeam(teamId, (currentTeam) => {
        const outcome = renameMember(currentTeam, memberId, cleaned.name, Date.now());
        if (outcome.error) {
          refusal = outcome.error;
          renamed = null;
          return null;
        }
        refusal = null;
        renamed = outcome;
        return outcome.team;
      });

      if (!result.success) {
        return res.status(500).json({ error: result.error });
      }
      if (refusal) {
        return res.status(refusal === 'name_taken' ? 409 : 404).json({ error: refusal });
      }

      const { name: storedName, nameAt } = renamed;
      res.json({ success: true, name: storedName, nameAt });

      // After the answer, best-effort, in its own catch (a handler must not
      // throw once it has answered): the session the rename came from shows
      // it now, to everyone in it, and keeps it. The person's own client
      // joins again under the new name too, so the roster says it as well.
      if (isSessionId(sessionId)) {
        Promise.resolve()
          .then(() => liveSessionPatch({
            teamId,
            sessionId,
            purpose: 'Name',
            mutate: (current) => renameParticipant(current, memberId, storedName, nameAt)
          }))
          .catch((patchErr) => {
            console.warn('[Server] Failed to carry a member name into the live session', patchErr);
          });
      }
    } catch (err) {
      console.error('[Server] Failed to rename member', err);
      if (!res.headersSent) res.status(500).json({ error: 'failed_to_update' });
    }
  });
};

export { registerTeamMemberNameRoutes, renameMember, renameParticipant, keepRenamedNames, storedMemberRows };
