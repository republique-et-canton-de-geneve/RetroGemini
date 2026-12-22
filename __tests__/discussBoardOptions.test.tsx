import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DiscussPhase from '../components/session/DiscussPhase';
import { discussSelection, discussTopics } from '../components/session/discussTopics';
import LanguageProvider from '../i18n/LanguageProvider';
import type { Group, RetroSession, RetroSettings, Ticket, User } from '../types';

/**
 * What the Discuss step takes up (utils/discussScope.ts), and the search of
 * its topics (utils/topicSearch.ts). The facilitator's choice is stored in the
 * settings; the topics it leaves out stay listed after the others, said to be
 * set aside in words, and every topic keeps its number. The search is the
 * viewer's own: nothing is written.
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
  ...overrides,
});

const ticket = (id: string, text: string, votes: string[], groupId: string | null = null): Ticket => ({
  id, colId: 'col-1', text, authorId: 'p1', groupId, votes,
});
const group = (id: string, title: string, votes: string[]): Group => ({ id, title, colId: 'col-1', votes });

const session = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Retro',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  participants: [],
  icebreakerQuestion: '',
  columns: [
    { id: 'col-1', title: 'What Went Well', color: 'bg-emerald-500', border: 'border-emerald-500', icon: 'sentiment_satisfied', text: 'text-emerald-700', ring: 'ring-emerald-300' },
  ],
  settings: settings(),
  // In the Discuss order: Delivery (3), Flaky deploys (2), Too many meetings (1), No focus time (0).
  tickets: [
    ticket('t-flaky', 'Flaky deploys', ['a', 'b']),
    ticket('t-meet', 'Too many meetings', ['a']),
    ticket('t-focus', 'No focus time', []),
    ticket('t-roll', 'Slow rollbacks', ['a'], 'g-del'),
  ],
  groups: [group('g-del', 'Delivery', ['a', 'b', 'c'])],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides,
});

const participant: User = { id: 'p1', name: 'Alice', color: 'bg-rose-500', role: 'participant' };
const facilitator: User = { id: 'fac', name: 'Fran', color: 'bg-sky-500', role: 'facilitator' };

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
  ...overrides,
});

const topicCard = (id: string) => document.querySelector(`[data-topic-id="${id}"]`) as HTMLElement | null;
const drawnTopics = () => [...document.querySelectorAll<HTMLElement>('[data-topic-id]')].map((el) => el.dataset.topicId);
const numberOf = (id: string) => within(topicCard(id)!).getByTestId('topic-number').getAttribute('data-topic-number');

// The updater a control wrote, run on a copy of the session.
const written = (updateSession: ReturnType<typeof vi.fn>, retro: RetroSession) => {
  const draft = structuredClone(retro);
  for (const [updater] of updateSession.mock.calls) (updater as (s: RetroSession) => void)(draft);
  return draft;
};

describe('discussSelection: the topics the Discuss step takes up', () => {
  it('takes up every topic by default, and splits them by the stored choice', () => {
    expect(discussSelection(session()).setAside).toEqual([]);
    const voted = discussSelection(session({ settings: settings({ discussScope: 'voted' }) }));
    expect(voted.discussed.map((t) => t.id)).toEqual(['g-del', 't-flaky', 't-meet']);
    expect(voted.setAside.map((t) => t.id)).toEqual(['t-focus']);
    const top2 = discussSelection(session({ settings: settings({ discussScope: 'top', discussTopCount: 2 }) }));
    expect(top2.discussed.map((t) => t.id)).toEqual(['g-del', 't-flaky']);
  });
});

describe('DiscussPhase: the topics set aside', () => {
  it('lists every topic, with nothing set aside, as it always did', () => {
    render(<DiscussPhase {...props(session())} />);
    expect(drawnTopics()).toEqual(['g-del', 't-flaky', 't-meet', 't-focus']);
    expect(screen.queryByRole('heading', { name: /set aside/ })).toBeNull();
    expect(screen.queryByText('Set aside')).toBeNull();
  });

  it('lists the topics left out after the others, under a heading, each said to be set aside in words', () => {
    const retro = session({ settings: settings({ discussScope: 'top', discussTopCount: 2 }) });
    render(<DiscussPhase {...props(retro)} />);

    expect(drawnTopics()).toEqual(['g-del', 't-flaky', 't-meet', 't-focus']);
    const heading = screen.getByRole('heading', { name: '2 topics set aside' });
    expect(heading.compareDocumentPosition(topicCard('t-flaky')!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(heading.compareDocumentPosition(topicCard('t-meet')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(topicCard('t-meet')!).getByText('Set aside')).toBeTruthy();
    expect(within(topicCard('t-focus')!).getByText('Set aside')).toBeTruthy();
    expect(within(topicCard('t-flaky')!).queryByText('Set aside')).toBeNull();
    // Never by fading: a topic set aside is drawn as the others.
    expect(topicCard('t-meet')!.className).not.toMatch(/opacity|grayscale/);
  });

  it('keeps every topic’s number: the choice renumbers nothing', () => {
    const retro = session({ settings: settings({ discussScope: 'voted' }) });
    render(<DiscussPhase {...props(retro)} />);
    expect(['g-del', 't-flaky', 't-meet', 't-focus'].map(numberOf)).toEqual(['1', '2', '3', '4']);
  });

  it('says so when no topic has a vote yet', () => {
    const retro = session({
      settings: settings({ discussScope: 'voted' }),
      tickets: [ticket('t-x', 'Unvoted', [])],
      groups: [],
    });
    render(<DiscussPhase {...props(retro)} />);
    expect(screen.getByText('No topic has a vote yet, so every topic is set aside.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '1 topic set aside' })).toBeTruthy();
  });

  it('lets the facilitator focus a topic set aside, as any other', () => {
    const retro = session({ settings: settings({ discussScope: 'top', discussTopCount: 1 }) });
    const view = props(retro, { currentUser: facilitator, isFacilitator: true });
    render(<DiscussPhase {...view} />);
    fireEvent.click(within(topicCard('t-focus')!).getByText('No focus time'));
    expect(written(view.updateSession as ReturnType<typeof vi.fn>, retro).discussionFocusId).toBe('t-focus');
  });
});

describe('DiscussPhase: the facilitator’s choice of topics', () => {
  it('is offered to the facilitator alone, named by its visible label', () => {
    const { unmount } = render(<DiscussPhase {...props(session())} />);
    expect(screen.queryByRole('combobox', { name: 'Topics to discuss' })).toBeNull();
    unmount();

    render(<DiscussPhase {...props(session(), { currentUser: facilitator, isFacilitator: true })} />);
    const select = screen.getByRole('combobox', { name: 'Topics to discuss' }) as HTMLSelectElement;
    expect(select.value).toBe('all');
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'All', 'With votes', 'The most voted', 'The 2 most voted', 'The 3 most voted', 'The 4 most voted',
      'The 5 most voted', 'The 10 most voted', 'The 15 most voted', 'The 20 most voted',
    ]);
  });

  it('writes the choice to the settings, one write per change', async () => {
    const user = userEvent.setup();
    const retro = session();
    const view = props(retro, { currentUser: facilitator, isFacilitator: true });
    render(<DiscussPhase {...view} />);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Topics to discuss' }), 'The 3 most voted');
    expect(view.updateSession).toHaveBeenCalledTimes(1);
    expect(written(view.updateSession as ReturnType<typeof vi.fn>, retro).settings).toMatchObject({ discussScope: 'top', discussTopCount: 3 });
  });

  it('shows the stored choice', () => {
    const retro = session({ settings: settings({ discussScope: 'top', discussTopCount: 10 }) });
    render(<DiscussPhase {...props(retro, { currentUser: facilitator, isFacilitator: true })} />);
    expect((screen.getByRole('combobox', { name: 'Topics to discuss' }) as HTMLSelectElement).value).toBe('top-10');
  });
});

describe('DiscussPhase: searching the topics', () => {
  it('draws the topics whose text, or a card of whose group, matches, and says how many', async () => {
    const user = userEvent.setup();
    const view = props(session());
    render(<DiscussPhase {...view} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    await user.type(screen.getByRole('searchbox', { name: 'Search the topics' }), 'rollbacks');
    expect(drawnTopics()).toEqual(['g-del']);
    expect(status.textContent).toBe('1 result');

    await user.clear(screen.getByRole('searchbox', { name: 'Search the topics' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search the topics' }), 'zzz');
    expect(drawnTopics()).toEqual([]);
    expect(status.textContent).toBe('0 results');
    expect(view.updateSession).not.toHaveBeenCalled();
  });

  it('keeps each topic’s number while it filters', async () => {
    const user = userEvent.setup();
    render(<DiscussPhase {...props(session())} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search the topics' }), 'meetings');
    expect(drawnTopics()).toEqual(['t-meet']);
    expect(numberOf('t-meet')).toBe('3');
  });

  it('keeps the topic in focus on screen whatever the search finds, uncounted', async () => {
    const user = userEvent.setup();
    render(<DiscussPhase {...props(session(), { activeDiscussTicket: 't-flaky' })} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search the topics' }), 'meetings');
    expect(drawnTopics()).toEqual(['t-flaky', 't-meet']);
    expect(screen.getByRole('status').textContent).toBe('1 result');
  });

  it('is cleared by Escape, and every topic comes back', async () => {
    const user = userEvent.setup();
    render(<DiscussPhase {...props(session())} />);
    const search = screen.getByRole('searchbox', { name: 'Search the topics' });
    await user.type(search, 'meetings');
    await user.keyboard('{Escape}');
    expect((search as HTMLInputElement).value).toBe('');
    expect(drawnTopics()).toEqual(['g-del', 't-flaky', 't-meet', 't-focus']);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('heads the topics set aside it finds, and only when it finds some', async () => {
    const user = userEvent.setup();
    render(<DiscussPhase {...props(session({ settings: settings({ discussScope: 'top', discussTopCount: 2 }) }))} />);
    const search = screen.getByRole('searchbox', { name: 'Search the topics' });
    await user.type(search, 'flaky');
    expect(screen.queryByRole('heading', { name: /set aside/ })).toBeNull();
    await user.clear(search);
    await user.type(search, 'focus');
    expect(screen.getByRole('heading', { name: '2 topics set aside' })).toBeTruthy();
    expect(drawnTopics()).toEqual(['t-focus']);
  });
});

describe('DiscussPhase: the board options in French', () => {
  it('says the choice, the topics set aside and the search in French', () => {
    const retro = session({ settings: settings({ discussScope: 'top', discussTopCount: 2 }) });
    render(
      <LanguageProvider initialLanguage="fr">
        <DiscussPhase {...props(retro, { currentUser: facilitator, isFacilitator: true })} />
      </LanguageProvider>,
    );
    expect(screen.getByRole('combobox', { name: 'Sujets à discuter' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Les 2 plus votés' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2 sujets mis de côté' })).toBeTruthy();
    expect(within(topicCard('t-meet')!).getByText('Mis de côté')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Rechercher dans les sujets' })).toBeTruthy();
  });
});
