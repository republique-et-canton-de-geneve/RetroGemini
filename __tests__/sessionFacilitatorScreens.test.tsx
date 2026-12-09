import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import Session from '../components/Session';
import HealthCheckSession from '../components/HealthCheckSession';
import { syncService } from '../services/syncService';
import { dataService } from '../services/dataService';
import { HealthCheckSession as HealthCheckSessionType, RetroSession, Team, User } from '../types';

/**
 * Both session screens follow the member a session names as its facilitator
 * (51.0, *Session-shared*): that member drives it, the team's facilitator may
 * only take it back or hand it on, and everyone reads who facilitates in the
 * band under the header. The rules are `utils/sessionFacilitator.js`, which
 * the server enforces (`socketSessionAuthorization.test.ts`); the pieces,
 * `sessionFacilitatorUi.test.tsx`.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    getHealthCheck: vi.fn(),
    updateSession: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn(),
    getHealthCheckTemplates: vi.fn(() => []),
    getAuthenticatedPassword: vi.fn(() => 'pw'),
    getSessionToken: vi.fn(() => 'token')
  }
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
    isConnected: vi.fn(() => true)
  }
}));

const fran: User = { id: 'fac', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
const paul: User = { id: 'par1', name: 'Paul', color: 'bg-rose-500', role: 'participant' };
const pia: User = { id: 'par2', name: 'Pia', color: 'bg-amber-500', role: 'participant' };

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Retro',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  participants: [fran, paul, pia],
  icebreakerQuestion: '',
  columns: [
    { id: 'col-1', title: 'Went well', color: 'bg-emerald-500', border: 'border-emerald-500', icon: 'thumb_up', text: 'text-emerald-700', ring: 'ring-emerald-300' }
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
    timerInitial: 0
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

const healthCheck = (overrides: Partial<HealthCheckSessionType> = {}): HealthCheckSessionType => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Health Check',
  date: '11/06/2026',
  status: 'IN_PROGRESS',
  phase: 'SURVEY',
  templateId: 'team_health_en',
  templateName: 'Team health',
  dimensions: [{ id: 'd1', name: 'Autonomy', goodDescription: 'Good', badDescription: 'Bad' }],
  participants: [fran, paul, pia],
  settings: { isAnonymous: false, revealRoti: false, showParticipantVotes: false },
  ratings: {},
  actions: [],
  discussionFocusId: null,
  roti: {},
  finishedUsers: [],
  ...overrides
});

const teamWith = (sessions: { retro?: RetroSession; healthCheck?: HealthCheckSessionType }): Team => ({
  id: 'team-1',
  name: 'Team',
  passwordHash: 'hash',
  members: [fran, paul, pia],
  customTemplates: [],
  retrospectives: sessions.retro ? [sessions.retro] : [],
  globalActions: [],
  healthChecks: sessions.healthCheck ? [sessions.healthCheck] : []
});

const lastRetroWrite = (): RetroSession => {
  const calls = vi.mocked(syncService.updateSession).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][0] as RetroSession;
};

const lastHealthCheckWrite = (): HealthCheckSessionType => {
  const calls = vi.mocked(dataService.updateHealthCheckSession).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][1];
};

const band = () => screen.getByTestId('facilitator-band');

const renderRetro = (session: RetroSession, user: User) =>
  render(<Session team={teamWith({ retro: session })} sessionId={session.id} currentUser={user} onExit={() => {}} />);

const renderHealthCheck = (session: HealthCheckSessionType, user: User) => {
  const team = teamWith({ healthCheck: session });
  vi.mocked(dataService.getTeam).mockReturnValue(team);
  vi.mocked(dataService.getHealthCheck).mockReturnValue(session);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue(session.id);
  return render(<HealthCheckSession team={team} currentUser={user} sessionId={session.id} onExit={() => {}} />);
};

describe('the facilitator of one retrospective', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(dataService.getTeam).mockReturnValue(null);
    vi.mocked(syncService.getCurrentSessionId).mockReturnValue('session-1');
    global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
  });

  it('lets the participant it names drive it, and says so', () => {
    renderRetro(retro({ facilitatorId: 'par1' }), paul);
    expect(within(band()).getByRole('status').textContent).toBe('You facilitate this session.');

    fireEvent.click(screen.getByRole('button', { name: 'GROUP' }));
    expect(lastRetroWrite().phase).toBe('GROUP');
  });

  it('leaves the team’s facilitator nothing to drive but the way back', () => {
    renderRetro(retro({ facilitatorId: 'par1' }), fran);
    expect(within(band()).getByRole('status').textContent).toBe('Paul facilitates this session.');
    expect((screen.getByRole('button', { name: 'GROUP' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(band()).getByRole('button', { name: 'Take back facilitation' }));
    expect(lastRetroWrite().facilitatorId).toBeNull();
  });

  it('hands the session over from the participants panel', () => {
    renderRetro(retro(), fran);
    expect(within(band()).getByRole('status').textContent).toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'Choose the facilitator…' }));
    const dialog = screen.getByRole('dialog', { name: 'Who facilitates this session?' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Pia' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    expect(lastRetroWrite().facilitatorId).toBe('par2');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('gives a participant nothing to choose', () => {
    renderRetro(retro({ facilitatorId: 'par1' }), pia);
    expect(within(band()).getByRole('status').textContent).toBe('Paul facilitates this session.');
    expect(within(band()).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Choose the facilitator…' })).toBeNull();
    expect((screen.getByRole('button', { name: 'GROUP' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the facilitator of one health check', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  });

  it('lets the participant it names drive it, and says so', () => {
    renderHealthCheck(healthCheck({ facilitatorId: 'par1' }), paul);
    expect(within(band()).getByRole('status').textContent).toBe('You facilitate this session.');

    fireEvent.click(screen.getByRole('button', { name: 'Next: Discuss' }));
    expect(lastHealthCheckWrite().phase).toBe('DISCUSS');
  });

  it('leaves the team’s facilitator nothing to drive but the way back', () => {
    renderHealthCheck(healthCheck({ facilitatorId: 'par1' }), fran);
    expect(within(band()).getByRole('status').textContent).toBe('Paul facilitates this session.');
    expect(screen.queryByRole('button', { name: 'Next: Discuss' })).toBeNull();

    fireEvent.click(within(band()).getByRole('button', { name: 'Take back facilitation' }));
    expect(lastHealthCheckWrite().facilitatorId).toBeNull();
  });

  it('hands the session over from the participants panel', () => {
    renderHealthCheck(healthCheck(), fran);

    fireEvent.click(screen.getByRole('button', { name: 'Choose the facilitator…' }));
    const dialog = screen.getByRole('dialog', { name: 'Who facilitates this session?' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Paul' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    expect(lastHealthCheckWrite().facilitatorId).toBe('par1');
  });
});
