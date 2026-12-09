import type { Group, RetroSession, Ticket } from '../../types';

/** One topic of the retrospective's Discuss phase: a card no group holds, or a group. */
export interface DiscussTopic {
  id: string;
  text: string;
  /** Every vote placed on it, a participant's repeated votes included. */
  votes: number;
  /** The distinct participants who voted on it. */
  uniqueVotes: number;
  type: 'group' | 'ticket';
  ref: Ticket | Group;
}

/**
 * The topics of the Discuss phase, in the order the room works through them:
 * the most voted first.
 *
 * The order is also each topic's number (`TopicNumber`), which the room uses
 * to name a topic aloud, so every client must compute the same one. It is
 * read from the session alone — every client holds the same — and the sort is
 * stable (ES2019): topics with as many votes keep the board's order, the
 * loose cards in `tickets` order, then the groups in `groups` order. Nothing
 * that differs between clients (a clock, a random draw, the reader) takes part.
 */
export const discussTopics = (session: Pick<RetroSession, 'tickets' | 'groups'>): DiscussTopic[] => {
  const topics: DiscussTopic[] = [];
  for (const ticket of session.tickets) {
    if (ticket.groupId) continue;
    topics.push({ id: ticket.id, text: ticket.text, votes: ticket.votes.length, uniqueVotes: new Set(ticket.votes).size, type: 'ticket', ref: ticket });
  }
  for (const group of session.groups) {
    topics.push({ id: group.id, text: group.title, votes: group.votes.length, uniqueVotes: new Set(group.votes).size, type: 'group', ref: group });
  }
  return topics.sort((a, b) => b.votes - a.votes);
};
