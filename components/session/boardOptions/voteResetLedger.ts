import type { RetroSession } from '../../../types';
import { resetAllVotes, voteRoundOf } from '../../../utils/voteOptions';

/**
 * The facilitator's reset of everyone's votes in the own-change ledger
 * (mergeRemoteSession.ts, docs/agents/realtime.md).
 *
 * A reset is one write from one revision, like every click of the
 * facilitator's. A teammate's vote landing first had it refused, and the heal
 * put every vote back: the facilitator's client claims none of the teammates'
 * votes, so nothing re-applied the reset. The facilitator's client claims the
 * reset itself — the vote round it moved on (`voteRound`, facilitator-only in
 * sessionGuard.js) — and re-applies it whole until the server holds that
 * round. Every other screen reads a new round as the votes taken back on
 * purpose (`voteRoundMoved`): the merge then takes the server's votes, as when
 * the vote model tightens, and drops its own finished claim, as a phase
 * change does, rather than re-sending a vote or a mark the reset took back.
 */

/** The slice a reset claims: facilitator-only, so it ends with the role. */
export const VOTE_ROUND_KEY = 'voteRound';

/** Claims the facilitator's reset that one local change made. */
export const registerOwnVoteReset = (
  before: Pick<RetroSession, 'voteRound'>,
  after: Pick<RetroSession, 'voteRound'>,
  isFacilitator: boolean,
  claim: (key: string) => void,
) => {
  if (isFacilitator && voteRoundOf(before) !== voteRoundOf(after)) claim(VOTE_ROUND_KEY);
};

/**
 * Whether the two states lie on either side of a reset: the votes of the newer
 * were taken back on purpose. Both ways: a newer state at a lower round is a
 * reset this screen made that never landed, its claim ended, and the server's
 * votes replace the ones it took back here. An older state from before a reset
 * this screen has seen never gets here (`behindSeenVoteReset`).
 */
export const voteRoundMoved = (incoming: Pick<RetroSession, 'voteRound'>, prev: Pick<RetroSession, 'voteRound'>): boolean =>
  voteRoundOf(incoming) !== voteRoundOf(prev);

/**
 * Whether `incoming`, older than the state on screen (`isOlder`, by the
 * server's revision), is from before a reset this screen has already seen.
 * With two pods, a broadcast another pod sent before the reset can arrive
 * through the adapter after it (docs/agents/realtime.md). Such a state holds
 * nothing the screen lacks, and its votes and finished marks are the ones the
 * reset took back, so the merge ignores it whole. Read as a reset, it dropped
 * every claim and put the old votes and round back on screen, and the next
 * state moved the round on again: a vote cast since, and refused meanwhile, was
 * never re-sent. Merged as it came, it would settle the claim of a vote cast
 * again on a card voted on before the reset.
 */
export const behindSeenVoteReset = (
  incoming: Pick<RetroSession, 'voteRound'>,
  prev: Pick<RetroSession, 'voteRound'>,
  isOlder: boolean,
): boolean => isOlder && voteRoundOf(incoming) < voteRoundOf(prev);

/**
 * Re-applies the facilitator's own reset onto `merged` (built from the
 * broadcast) while the server has not reached its round. `wins(key, matches)`
 * is the ledger's own rule (`ownValueWins`): a broadcast at that round or past
 * it settles the claim — never is the round taken back below the server's.
 * Returns whether anything was re-applied.
 */
export const mergeOwnVoteReset = (
  merged: RetroSession,
  prev: Pick<RetroSession, 'voteRound'>,
  wins: (key: string, matches: boolean) => boolean,
): boolean => {
  if (!wins(VOTE_ROUND_KEY, voteRoundOf(merged) >= voteRoundOf(prev))) return false;
  merged.tickets = merged.tickets.map((ticket) => ({ ...ticket }));
  merged.groups = merged.groups.map((group) => ({ ...group }));
  resetAllVotes(merged);
  merged.voteRound = voteRoundOf(prev);
  return true;
};
