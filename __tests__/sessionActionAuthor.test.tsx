import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Session from '../components/Session';
import HealthCheckSession from '../components/HealthCheckSession';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';
import type { ActionItem, HealthCheckSession as HealthCheckSessionType, RetroSession, Team, User } from '../types';

/**
 * Every action added in a session names its author (49.0): the adder's
 * participant id, written by the adding screen as a card's is, never shown.
 * The screen offers the rewording and the way back to the original to the
 * facilitator and to that author (components/session/actionRewording.ts).
 * One add path of each kind is driven here through the whole screen; the
 * other add paths build the action with the same helper.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    getHealthCheck: vi.fn(() => null),
    updateSession: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    applyRemoteHealthCheckSession: vi.fn()
  }
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(() => null),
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

const participant: User = { id: 'me', name: 'Mine', color: 'bg-indigo-500', role: 'participant' };
const facilitator: User = { id: 'fac', name: 'Fran', color: 'bg-rose-500', role: 'facilitator' };

const team = (extra: Partial<Team> = {}): Team => ({
  id: 'team-1',
  name: 'Team',
  passwordHash: 'hash',
  members: [participant, facilitator],
  customTemplates: [],
  retrospectives: [],
  globalActions: [],
  healthChecks: [],
  ...extra
});

const lastActions = (sent: unknown): ActionItem[] => (sent as { actions: ActionItem[] }).actions;

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});

describe('the author of an action added in a retro', () => {
  it("is the participant who proposes it, on the topic in focus", () => {
    const retro: RetroSession = {
      id: 'retro-1',
      teamId: 'team-1',
      name: 'Sprint 12',
      date: new Date().toISOString(),
      status: 'IN_PROGRESS',
      phase: 'DISCUSS',
      participants: [participant, facilitator],
      icebreakerQuestion: '',
      columns: [{
        id: 'col-1', title: 'What Went Well', color: 'bg-emerald-500', border: 'border-emerald-500',
        icon: 'sentiment_satisfied', text: 'text-emerald-700', ring: 'ring-emerald-300'
      }],
      settings: {
        isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false,
        revealRoti: false, timerSeconds: 0, timerRunning: false, timerInitial: 0
      },
      tickets: [{ id: 't1', colId: 'col-1', text: 'Releases surprise us', authorId: 'fac', groupId: null, votes: ['fac'] }],
      groups: [],
      actions: [],
      happiness: {},
      roti: {},
      finishedUsers: [],
      discussionFocusId: 't1',
      _rev: 1
    };
    vi.mocked(syncService.getCurrentSessionId).mockReturnValue(retro.id);
    render(<Session team={team({ retrospectives: [retro] })} sessionId={retro.id} currentUser={participant} onExit={() => {}} />);

    fireEvent.change(screen.getByPlaceholderText('Propose an action...'), { target: { value: 'Add a release checklist' } });
    fireEvent.click(screen.getByRole('button', { name: 'Propose' }));

    const sent = vi.mocked(syncService.updateSession).mock.calls.at(-1)?.[0];
    expect(lastActions(sent)).toEqual([
      expect.objectContaining({ text: 'Add a release checklist', type: 'proposal', linkedTicketId: 't1', authorId: 'me' })
    ]);
  });
});

describe('the author of an action added in a health check', () => {
  it('is the facilitator who adds it directly on the dimension in focus', async () => {
    const healthCheck: HealthCheckSessionType = {
      id: 'hc-1',
      teamId: 'team-1',
      name: 'Team Health',
      date: new Date().toISOString(),
      status: 'IN_PROGRESS',
      phase: 'DISCUSS',
      templateId: 'team_health_en',
      templateName: 'Team Health',
      dimensions: [{ id: 'dim-1', name: 'Speed', goodDescription: 'We ship fast', badDescription: 'Everything drags' }],
      participants: [participant, facilitator],
      settings: { isAnonymous: false, revealRoti: false, showParticipantVotes: false },
      ratings: {},
      actions: [],
      discussionFocusId: 'dim-1',
      roti: {},
      finishedUsers: []
    };
    const withHealthCheck = team({ healthChecks: [healthCheck] });
    vi.mocked(dataService.getTeam).mockReturnValue(withHealthCheck);
    vi.mocked(dataService.getHealthCheck).mockReturnValue(healthCheck);
    vi.mocked(syncService.getCurrentSessionId).mockReturnValue(healthCheck.id);
    render(<HealthCheckSession team={withHealthCheck} currentUser={facilitator} sessionId={healthCheck.id} onExit={vi.fn()} />);

    fireEvent.change(await screen.findByPlaceholderText('Propose an action...'), { target: { value: 'Split the release job' } });
    fireEvent.click(screen.getByRole('button', { name: 'Directly accept action' }));

    const sent = vi.mocked(dataService.updateHealthCheckSession).mock.calls.at(-1)?.[1];
    expect(lastActions(sent)).toEqual([
      expect.objectContaining({ text: 'Split the release job', type: 'new', linkedTicketId: 'dim-1', authorId: 'fac' })
    ]);
  });
});
