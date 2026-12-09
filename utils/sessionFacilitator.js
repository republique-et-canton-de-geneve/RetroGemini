import { isValidRaterId } from './memberId.js';

/**
 * Who facilitates one retrospective or health check (51.0, *Session-shared*,
 * docs/agents/session-shared.md), written once for the server's guard
 * (`server/services/sessionGuard.js`, `socketHandlers.js`) and the screens.
 *
 * A session's `facilitatorId` names the member who facilitates it. A session
 * that names nobody is facilitated by the team's facilitator — the roster row
 * whose role is `facilitator`, which the team password and a single sign-on
 * facilitator link open — as every session was before. The choice holds for
 * that session only: the team's other sessions, and the roster, keep theirs.
 *
 * The team's facilitator may always choose again (to take the role back, or
 * to give it to someone else), and so may the member the session names (to
 * hand it on); nobody else may. While another member facilitates, the team's
 * facilitator facilitates nothing else of that session.
 */

/**
 * The member a session names as its facilitator, or `null` when it names
 * nobody: the team's facilitator then facilitates it. A value that is not a
 * member id names nobody.
 *
 * @param {unknown} session
 * @returns {string | null}
 */
export const sessionFacilitatorIdOf = (session) => {
  const value = session && typeof session === 'object' ? /** @type {{ facilitatorId?: unknown }} */ (session).facilitatorId : undefined;
  return isValidRaterId(value) ? /** @type {string} */ (value) : null;
};

/**
 * Whether a session may store `value` as its `facilitatorId`: nobody (`null`,
 * or no field) or a member id.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isFacilitatorIdValue = (value) => value === null || value === undefined || isValidRaterId(value);

/**
 * What a user is in one session:
 *  - `'facilitator'`: facilitates it;
 *  - `'team-facilitator'`: the team's facilitator while the session names
 *    another member, who may choose who facilitates it and nothing else;
 *  - `'participant'`.
 * `teamRole` is the user's role on the team's roster, which the server reads
 * from the team record and never from what a client says about itself.
 *
 * @param {{ session: unknown, userId: unknown, teamRole: unknown }} who
 * @returns {'facilitator' | 'team-facilitator' | 'participant'}
 */
export const sessionRoleOf = ({ session, userId, teamRole }) => {
  const named = sessionFacilitatorIdOf(session);
  const isTeamFacilitator = teamRole === 'facilitator';
  if (!named) return isTeamFacilitator ? 'facilitator' : 'participant';
  if (typeof userId === 'string' && userId === named) return 'facilitator';
  return isTeamFacilitator ? 'team-facilitator' : 'participant';
};

/**
 * Whether `user` (a roster row: `{ id, role }`) facilitates `session`.
 *
 * @param {unknown} session
 * @param {{ id?: unknown, role?: unknown } | null | undefined} user
 * @returns {boolean}
 */
export const isSessionFacilitator = (session, user) =>
  sessionRoleOf({ session, userId: user?.id, teamRole: user?.role }) === 'facilitator';

/**
 * Whether `user` may choose who facilitates `session`: the member who
 * facilitates it, or the team's facilitator.
 *
 * @param {unknown} session
 * @param {{ id?: unknown, role?: unknown } | null | undefined} user
 * @returns {boolean}
 */
export const mayChooseSessionFacilitator = (session, user) =>
  sessionRoleOf({ session, userId: user?.id, teamRole: user?.role }) !== 'participant';
