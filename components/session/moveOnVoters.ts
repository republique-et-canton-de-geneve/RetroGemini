import type { RetroSession } from '../../types';

/** The two fields of a session that say who wants to move on. */
type MoveOnState = Pick<RetroSession, 'discussionNextTopicVotes' | 'leftUsers'>;

/**
 * Who wants to move on from a Discuss topic: the people who pressed its
 * "Move On" and are not marked as having left the session. One count for the
 * topic's button (DiscussPhase) and the participants panel, so the two never
 * disagree.
 *
 * The topic id and the map come from the stored session, which any client
 * writes: an id the map does not hold as its own key, or a value that is not a
 * list, counts nobody.
 */
export const moveOnVoters = (session: MoveOnState, topicId: string): string[] => {
  const votes = session.discussionNextTopicVotes;
  const voters = votes && Object.prototype.hasOwnProperty.call(votes, topicId) ? votes[topicId] : undefined;
  if (!Array.isArray(voters)) return [];
  const left = new Set(session.leftUsers ?? []);
  return voters.filter((id) => !left.has(id));
};
