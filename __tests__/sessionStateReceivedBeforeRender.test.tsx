import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import HealthCheckSession from '../components/HealthCheckSession';
import Session from '../components/Session';
import { syncService } from '../services/syncService';
import { HealthCheckSession as HealthCheckSessionType, RetroSession, Team, User } from '../types';

/**
 * A vote or a rating given right after a state arrived from the server, before
 * React drew that state (components/session/useSessionState.ts).
 *
 * The own-change ledger decides whether a vote of the viewer's survives a state
 * that lacks it (mergeRemoteSession.ts). It lives outside React's state, so the
 * merge has to run when the state arrives. Run later, as React draws, it was
 * handed the viewer's previous votes, read the server as agreeing with them, and
 * dropped the claim of a vote given in between: the heal of that vote's own lost
 * race then took it back. Five votes in a row ended as four.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    getHealthCheck: vi.fn(() => null),
    updateSession: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    applyRemoteHealthCheckSession: vi.fn(),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(() => 'session-1'),
    onSessionUpdate: vi.fn(() => () => {}),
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

const facilitator: User = { id: 'facilitator-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };

const createSession = (): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Test Retro',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'VOTE',
  participants: [facilitator],
  icebreakerQuestion: '',
  columns: [
    { id: 'col-1', title: 'What Went Well', color: 'bg-emerald-500', border: 'border-emerald-500', icon: 'sentiment_satisfied', text: 'text-emerald-700', ring: 'ring-emerald-300' },
  ],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0,
  },
  tickets: [{ id: 't1', colId: 'col-1', text: 'Great teamwork', authorId: 'facilitator-1', groupId: null, votes: [] }],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  _rev: 1,
});

const createHealthCheck = (): HealthCheckSessionType => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Team Health',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'SURVEY',
  templateId: 'template-1',
  templateName: 'Team Health',
  dimensions: [{ id: 'dim-1', name: 'Communication', goodDescription: 'People collaborate well', badDescription: 'People work in silos' }],
  participants: [facilitator],
  settings: { isAnonymous: false, revealRoti: false, showParticipantVotes: false },
  ratings: {},
  actions: [],
  roti: {},
  finishedUsers: [],
  _rev: 1,
});

const createTeam = (retrospectives: RetroSession[], healthChecks: HealthCheckSessionType[] = []): Team => ({
  id: 'team-1',
  name: 'Test Team',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  retrospectives,
  healthChecks,
  globalActions: [],
});

const alice: User = { id: 'p1', name: 'Alice', color: 'bg-rose-500', role: 'participant' };

let receive: (state: RetroSession | HealthCheckSessionType) => void = () => {};
let receiveRoster: (roster: { id: string; name: string }[]) => void = () => {};

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
  vi.mocked(syncService.onSessionUpdate).mockImplementation((callback) => {
    receive = callback as typeof receive;
    return () => {};
  });
  vi.mocked(syncService.onRoster).mockImplementation((callback) => {
    receiveRoster = callback;
    return () => {};
  });
});

const lastWrite = () => vi.mocked(syncService.updateSession).mock.calls.at(-1)?.[0] as RetroSession;
const votesOf = (state: RetroSession) => state.tickets[0].votes.length;

const modes = [
  { mode: 'as built for production', reactStrictMode: false },
  { mode: 'under StrictMode, which runs updaters twice', reactStrictMode: true },
];

describe.each(modes)('Session — a state received just before a vote, $mode', ({ reactStrictMode }) => {
  it('keeps the vote when the server heals its lost race', async () => {
    const session = createSession();
    render(
      <Session team={createTeam([session])} currentUser={facilitator} sessionId="session-1" onExit={vi.fn()} />,
      { reactStrictMode },
    );
    await waitFor(() => expect(screen.getByText('5 votes remaining')).toBeTruthy());
    const plus = () => within(document.querySelector('[data-ticket-id="t1"]') as HTMLElement)
      .getByRole('button', { name: 'Add a vote to this ticket' });

    fireEvent.click(plus());
    const first = lastWrite();
    expect(votesOf(first)).toBe(1);

    // The server accepted the first vote, then somebody else's write; the
    // second vote is given before React draws either. Two states in a row: the
    // first alone, React may work out at once.
    act(() => {
      receive({ ...first, _rev: 2 });
      receive({ ...first, _rev: 3 });
      fireEvent.click(plus());
    });
    expect(votesOf(lastWrite())).toBe(2);
    expect(screen.getByText('3 votes remaining')).toBeTruthy();

    // One more write went first: the second vote is refused, and the server
    // answers with a state that has only the first.
    act(() => receive({ ...first, _rev: 4 }));
    expect(screen.getByText('3 votes remaining')).toBeTruthy();
  });

  it('builds the vote on the state it received, not on the one still drawn', async () => {
    const session = createSession();
    render(
      <Session team={createTeam([session])} currentUser={facilitator} sessionId="session-1" onExit={vi.fn()} />,
      { reactStrictMode },
    );
    await waitFor(() => expect(screen.getByText('5 votes remaining')).toBeTruthy());

    act(() => {
      receive({
        ...session,
        tickets: [...session.tickets, { id: 't2', colId: 'col-1', text: 'Written by someone else', authorId: 'p1', groupId: null, votes: [] }],
        _rev: 7,
      });
      fireEvent.click(within(document.querySelector('[data-ticket-id="t1"]') as HTMLElement)
        .getByRole('button', { name: 'Add a vote to this ticket' }));
    });

    // Built on revision 1 it was refused every time, and the other person's
    // card left this screen until the next state.
    expect(lastWrite()._rev).toBe(7);
    expect(votesOf(lastWrite())).toBe(1);
    expect(screen.getByText('Written by someone else')).toBeTruthy();
    expect(screen.getByText('4 votes remaining')).toBeTruthy();
  });
});

describe.each(modes)('HealthCheckSession — a state received just before a rating, $mode', ({ reactStrictMode }) => {
  it('sends the rating once, built on the state it received', async () => {
    const session = createHealthCheck();
    render(
      <HealthCheckSession team={createTeam([], [session])} currentUser={facilitator} sessionId="session-1" onExit={vi.fn()} />,
      { reactStrictMode },
    );
    const four = await screen.findByRole('button', { name: '4' });
    vi.mocked(syncService.updateSession).mockClear();

    act(() => {
      receive({ ...session, ratings: { p1: { 'dim-1': { rating: 2 } } }, _rev: 7 });
      fireEvent.click(four);
    });

    // Sent from inside a React updater, it left once per run of that updater.
    const writes = vi.mocked(syncService.updateSession).mock.calls.map(([state]) => state as HealthCheckSessionType);
    expect(writes.map(state => state._rev)).toEqual([7]);
    expect(writes[0].ratings).toEqual({
      p1: { 'dim-1': { rating: 2 } },
      'facilitator-1': { 'dim-1': { rating: 4 } },
    });
    expect(four.getAttribute('aria-pressed')).toBe('true');
  });
});

describe.each(modes)('A roster received just after a state that lists everyone in it, $mode', ({ reactStrictMode }) => {
  // The roster was compared with the participants still drawn: a newcomer the
  // state had just listed looked missing, and the whole session was written
  // again to add them.
  const roster = [facilitator, alice].map(({ id, name }) => ({ id, name }));

  it('writes nothing in a retrospective', async () => {
    const session = createSession();
    render(
      <Session team={createTeam([session])} currentUser={facilitator} sessionId="session-1" onExit={vi.fn()} />,
      { reactStrictMode },
    );
    await waitFor(() => expect(screen.getByText('5 votes remaining')).toBeTruthy());
    vi.mocked(syncService.updateSession).mockClear();

    act(() => {
      receive({ ...session, participants: [facilitator, alice], _rev: 7 });
      receiveRoster(roster);
    });
    expect(syncService.updateSession).not.toHaveBeenCalled();
  });

  it('writes nothing in a health check', async () => {
    const session = createHealthCheck();
    render(
      <HealthCheckSession team={createTeam([], [session])} currentUser={facilitator} sessionId="session-1" onExit={vi.fn()} />,
      { reactStrictMode },
    );
    await screen.findByRole('button', { name: '4' });
    vi.mocked(syncService.updateSession).mockClear();

    act(() => {
      receive({ ...session, participants: [facilitator, alice], _rev: 7 });
      receiveRoster(roster);
    });
    expect(syncService.updateSession).not.toHaveBeenCalled();
  });
});
