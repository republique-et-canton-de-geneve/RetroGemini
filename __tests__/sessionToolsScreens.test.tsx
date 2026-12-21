import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import Session from '../components/Session';
import HealthCheckSession from '../components/HealthCheckSession';
import { syncService } from '../services/syncService';
import type { HealthCheckSession as HealthCheckSessionType, RetroSession, SessionKudos, Team, User } from '../types';

/**
 * The session tools of both screens, wired to the server's states
 * (docs/agents/session-tools.md): held once per screen, so the header's
 * button and the side panel's rail count the same news and one live region
 * speaks. A kudos the viewer receives is said there once the server's first
 * state is drawn and its quiet seconds are over, and never before. Each
 * screen tells its session tools when that first state is drawn (`ready`),
 * and puts it down when the session stops being live: without the first,
 * kudos stay silent; without the second, the state a reconnection brings
 * back announces the kudos given meanwhile.
 */

const handlers: {
  update: ((session: unknown) => void) | null;
  connection: ((connected: boolean) => void) | null;
} = { update: null, connection: null };

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    getHealthCheck: vi.fn(() => null),
    updateSession: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    applyRemoteHealthCheckSession: vi.fn(),
    setMemberAvatar: vi.fn(),
    writeAgreements: vi.fn(),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(() => null),
    onSessionUpdate: vi.fn((callback: (session: unknown) => void) => {
      handlers.update = callback;
      return () => {};
    }),
    onMemberJoined: vi.fn(() => () => {}),
    onMemberLeft: vi.fn(() => () => {}),
    onRoster: vi.fn(() => () => {}),
    onActivity: vi.fn(() => () => {}),
    sendActivity: vi.fn(),
    onConnectionChange: vi.fn((callback: (connected: boolean) => void) => {
      handlers.connection = callback;
      return () => {};
    }),
    onJoinDenied: vi.fn(() => () => {}),
    onUpdateRefused: vi.fn(() => () => {}),
    onSyncHealth: vi.fn(() => () => {}),
    getSyncHealth: vi.fn(() => 'ok'),
    getResendDelayMs: vi.fn(() => 0),
    isConnected: vi.fn(() => true),
  },
}));

const me: User = { id: 'me', name: 'Mina', color: 'bg-indigo-500', role: 'participant' };
const fran: User = { id: 'fran', name: 'Fran', color: 'bg-rose-500', role: 'facilitator' };

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  participants: [me, fran],
  icebreakerQuestion: '',
  columns: [{
    id: 'col-1',
    title: 'What Went Well',
    color: 'bg-emerald-500',
    border: 'border-emerald-500',
    icon: 'sentiment_satisfied',
    text: 'text-emerald-700',
    ring: 'ring-emerald-300',
  }],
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
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  _rev: 1,
  ...overrides,
} as RetroSession);

const healthCheck = (overrides: Partial<HealthCheckSessionType> = {}): HealthCheckSessionType => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Q3 health',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'SURVEY',
  templateId: 'template-1',
  templateName: 'Team Health',
  dimensions: [{ id: 'dim-1', name: 'Communication', goodDescription: 'Good', badDescription: 'Bad' }],
  participants: [me, fran],
  settings: { isAnonymous: false, revealRoti: false, showParticipantVotes: false },
  ratings: {},
  actions: [],
  roti: {},
  finishedUsers: [],
  _rev: 1,
  ...overrides,
});

const team: Team = {
  id: 'team-1',
  name: 'Team',
  passwordHash: 'hash',
  members: [{ ...me }, { ...fran }],
  customTemplates: [],
  retrospectives: [],
  globalActions: [],
  healthChecks: [],
};

type Kind = 'retro' | 'health check';

const sessionOf = (kind: Kind, overrides: { kudos?: SessionKudos[]; _rev?: number } = {}) =>
  kind === 'retro' ? retro(overrides) : healthCheck(overrides);

const renderScreen = (kind: Kind) => {
  const local = sessionOf(kind);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue(local.id);
  if (kind === 'retro') {
    const withSession = { ...team, retrospectives: [local as RetroSession] };
    return render(<Session team={withSession} sessionId={local.id} currentUser={me} onExit={() => {}} />);
  }
  const withSession = { ...team, healthChecks: [local as HealthCheckSessionType] };
  return render(<HealthCheckSession team={withSession} sessionId={local.id} currentUser={me} onExit={() => {}} />);
};

/** A state from the server, as the socket delivers it: a fresh copy. */
const fromServer = (kind: Kind, overrides: { kudos?: SessionKudos[]; _rev?: number }) => {
  act(() => { handlers.update?.(JSON.parse(JSON.stringify(sessionOf(kind, overrides)))); });
};

const fromFran: SessionKudos = { id: 'k1', kind: 'greatJob', fromId: 'fran', toId: 'me', createdAt: 1 };

beforeEach(() => {
  vi.clearAllMocks();
  handlers.update = null;
  handlers.connection = null;
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_000_000);
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe.each<Kind>(['retro', 'health check'])('kudos received on the %s screen', (kind) => {
  it('says a kudos the viewer receives once the server’s first state is drawn and its quiet seconds are over', () => {
    renderScreen(kind);
    const announcer = screen.getByTestId('session-tools-announcer');
    expect(screen.getAllByTestId('session-tools-announcer')).toHaveLength(1);

    // The first state: what it holds is no news.
    fromServer(kind, { _rev: 2 });
    expect(announcer).toBeEmptyDOMElement();

    vi.setSystemTime(1_010_000);
    fromServer(kind, { _rev: 3, kudos: [fromFran] });
    expect(announcer).toHaveTextContent('Fran sent you kudos: Great job');
  });

  it('holds the tools once: the header’s button and the side panel’s rail count the same news', () => {
    renderScreen(kind);
    expect(screen.getAllByTestId('session-agreements-button')).toHaveLength(1);
    expect(screen.getAllByTestId('session-rail')).toHaveLength(1);
    fromServer(kind, { _rev: 2, kudos: [fromFran] });
    const kudosItem = within(screen.getByTestId('session-rail')).getByRole('button', { name: /^Kudos/ });
    expect(kudosItem).toHaveAccessibleName('Kudos, 1 new');
    expect(screen.getByTestId('session-tools-badge')).toHaveTextContent('1');
    // Shown in the drawer, it is seen everywhere at once.
    act(() => { kudosItem.click(); });
    expect(within(screen.getByTestId('session-tool-drawer')).getByTestId('session-kudos')).toHaveTextContent('Great job for you');
    expect(kudosItem).toHaveAccessibleName('Kudos');
    expect(screen.queryByTestId('session-tools-badge')).not.toBeInTheDocument();
  });

  it('says nothing of the kudos the first state after a reconnection brings, however late it comes', () => {
    renderScreen(kind);
    const announcer = screen.getByTestId('session-tools-announcer');
    fromServer(kind, { _rev: 2 });
    vi.setSystemTime(1_010_000);
    act(() => { handlers.connection?.(false); });
    act(() => { handlers.connection?.(true); });
    // The server's first state since the reconnection, past the quiet seconds.
    vi.setSystemTime(1_020_000);
    fromServer(kind, { _rev: 3, kudos: [fromFran] });
    expect(announcer).toBeEmptyDOMElement();
    // What comes after it is news again.
    vi.setSystemTime(1_030_000);
    fromServer(kind, { _rev: 4, kudos: [fromFran, { ...fromFran, id: 'k2', kind: 'thanks' }] });
    expect(announcer).toHaveTextContent('Fran sent you kudos: Thank you');
  });
});
