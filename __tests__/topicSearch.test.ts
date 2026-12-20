import { describe, it, expect } from 'vitest';
import { topicMatchesSearch } from '../utils/topicSearch';

/**
 * The search of the Discuss topics (utils/topicSearch.ts): the board's search
 * (utils/boardView.ts → matchesSearch) applied to a topic, which is a card or
 * a group of cards. Every card is read in Discuss.
 */

const tickets = [
  { id: 't1', text: 'Flaky déploiements', groupId: 'g1' },
  { id: 't2', text: 'Slow rollbacks', groupId: 'g1' },
  { id: 't3', text: 'Too many meetings', groupId: null },
];

describe('topicMatchesSearch', () => {
  it('finds a card by its text, as the board finds it: accents, case and word order aside', () => {
    const card = { id: 't3', text: 'Too many meetings', type: 'ticket' as const };
    expect(topicMatchesSearch(card, tickets, 'MEETINGS too')).toBe(true);
    expect(topicMatchesSearch(card, tickets, 'rollbacks')).toBe(false);
  });

  it('finds a group by its title, or by any card in it', () => {
    const delivery = { id: 'g1', text: 'Delivery', type: 'group' as const };
    expect(topicMatchesSearch(delivery, tickets, 'deliv')).toBe(true);
    expect(topicMatchesSearch(delivery, tickets, 'deploiements')).toBe(true);
    expect(topicMatchesSearch(delivery, tickets, 'meetings')).toBe(false);
  });

  it('never finds a card through another topic', () => {
    const card = { id: 't1', text: 'Flaky déploiements', type: 'ticket' as const };
    expect(topicMatchesSearch(card, tickets, 'rollbacks')).toBe(false);
  });

  it('finds every topic with no search', () => {
    expect(topicMatchesSearch({ id: 't3', text: 'Too many meetings', type: 'ticket' }, tickets, '   ')).toBe(true);
  });
});
