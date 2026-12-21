import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Session from '../components/Session';
import { RetroSession, Team, User } from '../types';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';

/**
 * A Discuss topic's tools (docs/agents/session-tools.md, *Tools from a card*):
 * each topic draws the card's tools button, revealed by the topic's hover
 * (`group/topic`) and lifted above the facilitator's stretched focus button.
 * A single card hands its words and its author, a group its title. As on the
 * board, the dialog closes once its card is hidden from its reader (the retro
 * taken back to Brainstorm, its cards never shown) or its group is gone.
 */

let sessionUpdateListener: ((session: RetroSession) => void) | null = null;

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    getSessionToken: vi.fn(() => null),
    getAuthenticatedPassword: vi.fn(() => null),
    toggleGlobalAction: vi.fn(),
    updateGlobalAction: vi.fn(),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(),
    onSessionUpdate: vi.fn((listener: (session: RetroSession) => void) => {
      sessionUpdateListener = listener;
      return () => {};
    }),
    onMemberJoined: vi.fn(() => () => {}),
    onMemberLeft: vi.fn(() => () => {}),
    onRoster: vi.fn(() => () => {}),
    onActivity: vi.fn(() => () => {}),
    sendActivity: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
    onJoinDenied: vi.fn(() => () => {}),
    onUpdateRefused: vi.fn(() => () => {}),
    onSyncHealth: vi.fn(() => () => {}),
    getSyncHealth: vi.fn(() => 'ok'),
    getResendDelayMs: vi.fn(() => 0),
    isConnected: vi.fn(() => true),
  },
}));

const facilitator: User = { id: 'fac', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'alice', name: 'Alice', color: 'bg-rose-500', role: 'participant' };
const bruno: User = { id: 'bruno', name: 'Bruno', color: 'bg-cyan-500', role: 'participant' };

// Written in Brainstorm with the cards never shown: Group, Vote and Discuss show every card.
const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-21',
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  participants: [facilitator, alice, bruno],
  icebreakerQuestion: '',
  columns: [{ id: 'start', title: 'Start', color: 'bg-emerald-50', border: 'border-emerald-400', icon: 'play_arrow', text: 'text-emerald-700', ring: 'focus:ring-emerald-200' }],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: false,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 300,
    timerRunning: false,
    timerInitial: 300,
  },
  tickets: [
    { id: 't-a', colId: 'start', text: 'Pair more often', authorId: 'alice', groupId: null, votes: ['fac', 'alice', 'bruno'] },
    { id: 't-d', colId: 'start', text: 'Ship smaller changes', authorId: 'bruno', groupId: null, votes: ['alice', 'bruno'] },
    { id: 't-b', colId: 'start', text: 'Flaky pipeline', authorId: 'bruno', groupId: 'g-1', votes: [] },
    { id: 't-c', colId: 'start', text: 'Slow builds', authorId: 'bruno', groupId: 'g-1', votes: [] },
  ],
  groups: [{ id: 'g-1', title: 'Tooling', colId: 'start', votes: ['fac'] }],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides,
});

const showRetro = (user: User) => {
  const session = retro();
  const team: Team = {
    id: 'team-1',
    name: 'Team',
    passwordHash: 'hash',
    members: [facilitator, alice, bruno],
    customTemplates: [],
    retrospectives: [session],
    globalActions: [],
  };
  vi.mocked(dataService.getTeam).mockReturnValue(team);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue('retro-1');
  return render(<Session team={team} sessionId="retro-1" currentUser={user} onExit={vi.fn()} />);
};

const topic = (id: string) => {
  const element = document.querySelector<HTMLElement>(`[data-topic-id="${id}"]`);
  if (!element) throw new Error(`no topic ${id}`);
  return element;
};
const openTopicTools = (id: string) => {
  fireEvent.click(within(topic(id)).getByRole('button', { name: 'Card tools' }));
  return screen.getByRole('dialog', { name: 'Card tools' });
};
const tabsOf = (dialog: HTMLElement) =>
  within(within(dialog).getByRole('tablist')).getAllByRole('tab').map((tab) => tab.textContent?.replace(/^[a-z_]+/, ''));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionUpdateListener = null;
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value() {} });
  global.fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
});

describe('a Discuss topic’s tools', () => {
  it('draws the card’s tools on a topic, revealed by its hover and lifted above the facilitator’s focus button', () => {
    showRetro(facilitator);
    const button = within(topic('t-a')).getByRole('button', { name: 'Card tools' });
    expect(topic('t-a').className.split(/\s+/)).toContain('group/topic');
    expect(button.parentElement!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['relative', 'z-10', '[@media(hover:hover)]:opacity-0', 'group-hover/topic:opacity-100', 'focus-within:opacity-100'])
    );
    // The stretched focus button it sits above.
    expect(within(topic('t-a')).getByRole('button', { name: 'Pair more often' })).toBeInTheDocument();

    const dialog = openTopicTools('t-a');
    expect(within(dialog).getByTestId('card-tools-quote')).toHaveTextContent('Pair more often');
    expect(tabsOf(dialog)).toEqual(['Poll', 'Kudos', 'Agreement']);
    expect(within(dialog).getByLabelText('Question')).toHaveValue('Pair more often');
    fireEvent.click(within(dialog).getByRole('tab', { name: /Kudos$/ }));
    expect(within(dialog).getByLabelText('Recipient')).toHaveValue('alice');
  });

  it('quotes a group’s title, and offers no kudos: a group has no author', () => {
    showRetro(facilitator);
    const dialog = openTopicTools('g-1');
    expect(within(dialog).getByTestId('card-tools-quote')).toHaveTextContent('Tooling');
    expect(tabsOf(dialog)).toEqual(['Poll', 'Agreement']);
  });

  it('closes once its card is hidden from its reader: the retro taken back to Brainstorm', async () => {
    showRetro(alice);
    openTopicTools('t-d');
    // Back to Group, which shows every card: it stays.
    act(() => sessionUpdateListener?.(retro({ phase: 'GROUP' })));
    expect(screen.getByRole('dialog', { name: 'Card tools' })).toBeInTheDocument();
    act(() => sessionUpdateListener?.(retro({ phase: 'BRAINSTORM' })));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Card tools' })).toBeNull());
    expect(document.body.innerHTML).not.toContain('Ship smaller changes');
  });

  it('closes once its group is gone', async () => {
    showRetro(alice);
    openTopicTools('g-1');
    const ungrouped = retro().tickets.map((ticket) => ({ ...ticket, groupId: null }));
    act(() => sessionUpdateListener?.(retro({ phase: 'GROUP', groups: [], tickets: ungrouped })));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Card tools' })).toBeNull());
  });
});
