import type { Ticket } from '../types';
import { matchesSearch } from './boardView';

/**
 * Whether a topic of the Discuss step matches a search: the board's search
 * (utils/boardView.ts → matchesSearch, accents, case and word order aside)
 * applied to its title and, for a group, to each of its cards, as the board
 * finds a group. Every card is read in Discuss, so none is left out. The
 * search belongs to the person looking: nothing is written.
 */
export const topicMatchesSearch = (
  topic: { id: string; text: string; type: 'group' | 'ticket' },
  tickets: ReadonlyArray<Pick<Ticket, 'text' | 'groupId'>>,
  query: string,
): boolean =>
  matchesSearch(topic.text, query)
  || (topic.type === 'group' && tickets.some((ticket) => ticket.groupId === topic.id && matchesSearch(ticket.text, query)));
