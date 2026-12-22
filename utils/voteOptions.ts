import type { RetroSession, RetroSettings } from '../types';

/**
 * The vote options of a retrospective (docs/agents/session-shared.md → *Vote
 * options*): "I'm finished" waiting until every vote is placed, and the
 * facilitator's reset of everyone's votes. Read by every screen from the
 * session alone.
 */

/**
 * The votes a person must still place before "I'm finished" can be pressed:
 * every vote they can still place (`votesLeftToPlace`, or the budget's left)
 * while the facilitator asks for all of them, and 0 otherwise. Unlimited votes
 * have no "all", so nothing is asked then; nor when none can be placed.
 */
export const votesToPlaceBeforeFinishing = (
  settings: Pick<RetroSettings, 'mustCastAllVotes' | 'unlimitedVotes'>,
  votesLeft: number | null,
): number => {
  if (!settings.mustCastAllVotes || settings.unlimitedVotes) return 0;
  if (votesLeft === null || !Number.isFinite(votesLeft) || votesLeft <= 0) return 0;
  return votesLeft;
};

/**
 * How many times the facilitator reset everyone's votes. Absent on a retro
 * from before the reset, and written by any client: anything but a count of
 * 0 or more reads as 0.
 */
export const voteRoundOf = (session: Pick<RetroSession, 'voteRound'>): number => {
  const round = session.voteRound;
  return typeof round === 'number' && Number.isInteger(round) && round >= 0 ? round : 0;
};

/** Every vote placed on the cards and the groups, stacked votes one by one: what a reset takes back. */
export const countAllVotes = (session: Pick<RetroSession, 'tickets' | 'groups'>): number =>
  [...session.tickets, ...session.groups].reduce((total, item) => total + item.votes.length, 0);

/**
 * The facilitator's reset, as one write: every vote on the cards and the
 * groups taken back (a grouped card's own too), every "finished" mark
 * cleared, and the vote round moved on, which tells every screen's merge that
 * the votes went on purpose (boardOptions/voteResetLedger.ts). Mutates the
 * session, like the other session helpers.
 */
export const resetAllVotes = (session: RetroSession): void => {
  session.tickets.forEach((ticket) => { ticket.votes = []; });
  session.groups.forEach((group) => { group.votes = []; });
  session.finishedUsers = [];
  session.autoFinishedUsers = [];
  session.voteRound = voteRoundOf(session) + 1;
};
