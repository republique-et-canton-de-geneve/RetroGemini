import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import DiscussPhase from '../components/session/DiscussPhase';
import { discussTopics } from '../components/session/discussTopics';
import LanguageProvider from '../i18n/LanguageProvider';
import { effectivePair } from './helpers/tailwindTheme';
import type { ActionItem, Group, RetroSession, RetroSettings, Ticket, User } from '../types';

/**
 * The topics of the retrospective's Discuss phase carry a number, so the room
 * can say "topic 3" instead of reading a long card or group title aloud (a
 * facilitator's request, 50.0). The number is the topic's place in the order
 * every client sorts the same way (`discussTopics`), never a value stored on
 * the session.
 */

const settings = (overrides: Partial<RetroSettings> = {}): RetroSettings => ({
  isAnonymous: false,
  maxVotes: 5,
  oneVotePerTicket: false,
  revealBrainstorm: true,
  revealHappiness: false,
  revealRoti: false,
  timerSeconds: 0,
  timerRunning: false,
  timerInitial: 0,
  ...overrides
});

const session = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Retro',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  participants: [],
  icebreakerQuestion: '',
  columns: [
    { id: 'col-1', title: 'What Went Well', color: 'bg-emerald-500', border: 'border-emerald-500', icon: 'sentiment_satisfied', text: 'text-emerald-700', ring: 'ring-emerald-300' }
  ],
  settings: settings(),
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

const ticket = (id: string, votes: string[], groupId: string | null = null): Ticket => ({
  id,
  colId: 'col-1',
  text: `Card ${id}`,
  authorId: 'p1',
  groupId,
  votes
});

const group = (id: string, votes: string[]): Group => ({ id, title: `Group ${id}`, colId: 'col-1', votes });

const participant: User = { id: 'p1', name: 'Alice', color: 'bg-rose-500', role: 'participant' };

const props = (retro: RetroSession, overrides: Partial<React.ComponentProps<typeof DiscussPhase>> = {}): React.ComponentProps<typeof DiscussPhase> => ({
  session: retro,
  currentUser: participant,
  participantsCount: 3,
  isFacilitator: false,
  sortedItems: discussTopics(retro),
  activeDiscussTicket: null,
  setActiveDiscussTicket: vi.fn(),
  updateSession: vi.fn(),
  handleToggleNextTopicVote: vi.fn(),
  discussRefs: { current: {} },
  editingProposalId: null,
  editingProposalText: '',
  setEditingProposalText: vi.fn(),
  handleSaveProposalEdit: vi.fn(),
  handleCancelProposalEdit: vi.fn(),
  handleStartEditProposal: vi.fn(),
  handleDeleteProposal: vi.fn(),
  handleVoteProposal: vi.fn(),
  handleAcceptProposal: vi.fn(),
  handleUndoAcceptProposal: vi.fn(),
  handleRejectProposal: vi.fn(),
  handleUndoRejectProposal: vi.fn(),
  handleAddProposal: vi.fn(),
  newProposalText: '',
  setNewProposalText: vi.fn(),
  handleDirectAddAction: vi.fn(),
  setPhase: vi.fn(),
  ...overrides
});

const topicCard = (id: string) => document.querySelector(`[data-topic-id="${id}"]`) as HTMLElement;

describe('discussTopics: the order the topics are numbered in', () => {
  it('puts the most voted first and leaves out the cards a group holds', () => {
    const retro = session({
      tickets: [ticket('a', ['x']), ticket('b', ['x', 'y', 'z']), ticket('in-group', ['x', 'y', 'z', 'w'], 'g')],
      groups: [group('g', ['x', 'y'])]
    });
    expect(discussTopics(retro).map((topic) => topic.id)).toEqual(['b', 'g', 'a']);
  });

  // Every client numbers the topics from its own copy of the session: equal
  // votes must keep one order everyone computes, the board's.
  it('keeps the board order between topics with as many votes: the loose cards, then the groups', () => {
    const retro = session({
      tickets: [ticket('c1', ['x']), ticket('c2', ['y'])],
      groups: [group('g1', ['z']), group('g2', [])]
    });
    expect(discussTopics(retro).map((topic) => topic.id)).toEqual(['c1', 'c2', 'g1', 'g2']);
    // The same session read again, as another client reads it: the same order.
    expect(discussTopics(structuredClone(retro)).map((topic) => topic.id)).toEqual(['c1', 'c2', 'g1', 'g2']);
  });

  it('counts a participant\'s repeated votes, and the distinct voters apart', () => {
    const [topic] = discussTopics(session({ tickets: [ticket('a', ['x', 'x', 'y'])] }));
    expect(topic).toMatchObject({ votes: 3, uniqueVotes: 2, type: 'ticket', text: 'Card a' });
  });
});

describe('DiscussPhase: the number of each topic', () => {
  it('numbers every topic from 1 in the discussion order, for a participant too', () => {
    const retro = session({
      tickets: [ticket('low', ['x']), ticket('high', ['x', 'y', 'z'])],
      groups: [group('mid', ['x', 'y'])]
    });
    render(<DiscussPhase {...props(retro)} />);

    expect(within(topicCard('high')).getByTestId('topic-number')).toHaveAttribute('data-topic-number', '1');
    expect(within(topicCard('mid')).getByTestId('topic-number')).toHaveAttribute('data-topic-number', '2');
    expect(within(topicCard('low')).getByTestId('topic-number')).toHaveAttribute('data-topic-number', '3');
  });

  it('is read as "Topic N", never as a bare digit, and says it in French too', () => {
    const retro = session({ tickets: [ticket('a', ['x']), ticket('b', [])] });
    const { unmount } = render(<DiscussPhase {...props(retro)} />);

    const second = within(topicCard('b')).getByTestId('topic-number');
    expect(second).toHaveAttribute('title', 'Topic 2');
    expect(second.querySelector('[aria-hidden="true"]')?.textContent).toBe('2');
    expect(within(second).getByText('Topic 2')).toHaveClass('sr-only');
    unmount();

    render(
      <LanguageProvider initialLanguage="fr">
        <DiscussPhase {...props(retro)} />
      </LanguageProvider>
    );
    expect(within(topicCard('b')).getByTestId('topic-number')).toHaveAttribute('title', 'Sujet 2');
  });

  it('comes before the topic\'s title, so the room reads the number first', () => {
    const retro = session({ tickets: [ticket('a', ['x'])] });
    render(<DiscussPhase {...props(retro)} />);

    const badge = within(topicCard('a')).getByTestId('topic-number');
    const title = within(topicCard('a')).getByText('Card a');
    expect(badge.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // A topic's number and its proposals' numbers are on screen together once
  // the topic is open: two shapes, and two names for a screen reader.
  it('is told apart from the numbers of the topic\'s proposals', () => {
    const proposal: ActionItem = { id: 'p-1', text: 'Fix the pipeline', assigneeId: null, done: false, type: 'proposal', linkedTicketId: 'a', proposalVotes: {} };
    const retro = session({ tickets: [ticket('a', ['x'])], actions: [proposal] });
    render(<DiscussPhase {...props(retro, { activeDiscussTicket: 'a' })} />);

    const topicBadge = within(topicCard('a')).getByTestId('topic-number');
    const proposalBadge = within(topicCard('a')).getByTestId('proposal-number');
    expect(topicBadge).toHaveAttribute('title', 'Topic 1');
    expect(proposalBadge).toHaveAttribute('title', 'Proposal 1');
    expect(topicBadge.className).toMatch(/\brounded-lg\b/);
    expect(proposalBadge.className).toMatch(/\brounded-full\b/);
  });

  it('draws its digit at 4.5:1 or more, measured', () => {
    const retro = session({ tickets: [ticket('a', ['x'])] });
    render(<DiscussPhase {...props(retro)} />);

    const digit = within(topicCard('a')).getByTestId('topic-number').querySelector('[aria-hidden="true"]') as HTMLElement;
    const pair = effectivePair(digit);
    expect(pair.ratio, `${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it('writes nothing to the session: the number is derived', () => {
    const retro = session({ tickets: [ticket('a', ['x']), ticket('b', [])] });
    const view = props(retro);
    render(<DiscussPhase {...view} />);

    expect(screen.getAllByTestId('topic-number')).toHaveLength(2);
    expect(view.updateSession).not.toHaveBeenCalled();
  });
});
