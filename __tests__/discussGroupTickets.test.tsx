import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import DiscussPhase from '../components/session/DiscussPhase';
import type { RetroSession, User } from '../types';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * A group topic in Discuss lists the cards gathered in it. They were lines of
 * grey text one under the other, and a card that wraps over two lines could
 * not be told from two cards (a facilitator's report, 46.0). Each card is now
 * an item of a list, drawn as its own small card: a reader sees where each one
 * starts and ends, and a screen reader says how many there are.
 */

const facilitator: User = { id: 'fac-1', name: 'Claire', color: 'bg-indigo-500', role: 'facilitator' };

const session = (): RetroSession => ({
  id: 's1', teamId: 'team-1', name: 'Sprint 189', date: '2026-11-30', status: 'IN_PROGRESS', phase: 'DISCUSS',
  participants: [facilitator], icebreakerQuestion: '',
  columns: [
    { id: 'bad', title: 'Went badly', color: 'bg-rose-50', border: 'border-rose-300', icon: 'sentiment_dissatisfied', text: 'text-rose-700', ring: 'ring-rose-200', customColor: '#F43F5E' },
    { id: 'ask', title: 'Puzzles us', color: 'bg-amber-50', border: 'border-amber-300', icon: 'help', text: 'text-amber-700', ring: 'ring-amber-200', customColor: '#F59E0B' }
  ],
  settings: { isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false, timerSeconds: 0, timerRunning: false, timerInitial: 0 },
  tickets: [
    { id: 't1', colId: 'bad', text: 'Too long to get the OpenShift environments for RVM', authorId: 'fac-1', groupId: 'g1', votes: [] },
    { id: 't2', colId: 'bad', text: 'Tedious to chase alerts to get use cases on the reference environment', authorId: 'fac-1', groupId: 'g1', votes: [] },
    { id: 't3', colId: 'bad', originColId: 'ask', text: 'How do we anticipate needs that depend on the pre-studies?', authorId: 'fac-1', groupId: 'g1', votes: [] },
    { id: 't4', colId: 'bad', text: 'A card of another topic', authorId: 'fac-1', groupId: null, votes: [] }
  ],
  groups: [{ id: 'g1', title: 'RVM', colId: 'bad', votes: [] }],
  actions: [], happiness: {}, roti: {}, finishedUsers: []
});

const renderDiscuss = () => {
  const current = session();
  return render(
    <DiscussPhase
      session={current}
      currentUser={facilitator}
      participantsCount={1}
      isFacilitator
      sortedItems={[{ id: 'g1', text: 'RVM', votes: 5, type: 'group', ref: current.groups[0] }]}
      activeDiscussTicket={null}
      setActiveDiscussTicket={vi.fn()}
      updateSession={vi.fn()}
      handleToggleNextTopicVote={vi.fn()}
      discussRefs={{ current: {} }}
      editingProposalId={null}
      editingProposalText=""
      setEditingProposalText={vi.fn()}
      handleSaveProposalEdit={vi.fn()}
      handleCancelProposalEdit={vi.fn()}
      handleStartEditProposal={vi.fn()}
      handleDeleteProposal={vi.fn()}
      handleVoteProposal={vi.fn()}
      handleAcceptProposal={vi.fn()}
      handleUndoAcceptProposal={vi.fn()}
      handleRejectProposal={vi.fn()}
      handleUndoRejectProposal={vi.fn()}
      handleAddProposal={vi.fn()}
      newProposalText=""
      setNewProposalText={vi.fn()}
      handleDirectAddAction={vi.fn()}
      setPhase={vi.fn()}
    />
  );
};

describe('Discuss: the cards of a group topic', () => {
  it('lists each card of the group as its own item, and only those', () => {
    const { container } = renderDiscuss();
    const topic = container.querySelector('[data-topic-id="g1"]') as HTMLElement;
    const list = within(topic).getByRole('list', { name: 'Cards in this group' });
    const items = within(list).getAllByRole('listitem');

    expect(items.map((item) => item.textContent)).toEqual([
      'Too long to get the OpenShift environments for RVM',
      'Tedious to chase alerts to get use cases on the reference environment',
      expect.stringContaining('How do we anticipate needs that depend on the pre-studies?')
    ]);
    expect(screen.queryByText('A card of another topic')).toBeNull();
  });

  it('draws each card with its own edge, and keeps the origin chip inside its card', () => {
    const { container } = renderDiscuss();
    const items = within(container.querySelector('[data-topic-id="g1"]') as HTMLElement).getAllByRole('listitem');

    for (const item of items) {
      // Its own box: a border all round and a background of its own, so two
      // cards never read as one, whatever the topic's tint.
      expect(item.className).toMatch(/(^|\s)border(\s|$)/);
      expect(item.className).toMatch(/(^|\s)rounded-lg(\s|$)/);
      expect(item.className).toMatch(/(^|\s)bg-white(\s|$)/);
      const pair = effectivePair(item);
      expect(pair.ratio, `card text: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
    }
    // The chip names the column the third card came from, inside that card.
    expect(within(items[2]).getByTestId('ticket-origin-badge')).toBeTruthy();
    expect(within(items[0]).queryByTestId('ticket-origin-badge')).toBeNull();
  });
});
