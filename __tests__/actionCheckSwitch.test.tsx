import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DiscussPhase from '../components/session/DiscussPhase';
import HealthCheckSession from '../components/HealthCheckSession';
import { HealthCheckSession as HealthCheckSessionType, RetroSession, Team, User } from '../types';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';

/**
 * The facilitator's switch of the automatic AI check of actions (49.0): in the
 * Discuss bar of both session types, next to "Show votes", for the
 * facilitator only and only when AI is on. Absent is on
 * (`settings.aiActionReview !== false`, as the server reads it in
 * server/services/proposalReviews.js); the server keeps it facilitator-only
 * (sessionGuard.js).
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(),
    getHealthCheck: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn()
  }
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    updateSession: vi.fn(),
    onSessionUpdate: vi.fn(() => () => {}),
    onMemberJoined: vi.fn(() => () => {}),
    onMemberLeft: vi.fn(() => () => {}),
    onRoster: vi.fn(() => () => {}),
    getCurrentSessionId: vi.fn(),
    leaveSession: vi.fn(),
    onConnectionChange: vi.fn(() => () => {}),
    onJoinDenied: vi.fn(() => () => {}),
    onUpdateRefused: vi.fn(() => () => {}),
    onSyncHealth: vi.fn(() => () => {}),
    getSyncHealth: vi.fn(() => 'ok'),
    getResendDelayMs: vi.fn(() => 0),
    isConnected: vi.fn(() => true)
  }
}));

const LABEL = 'AI analysis of actions';

const facilitator: User = { id: 'fac-1', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' };
const participant: User = { id: 'p1', name: 'Paul', color: 'bg-rose-500', role: 'participant' };

const retro = (settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  participants: [],
  icebreakerQuestion: '',
  columns: [],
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
    ...settings
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: []
});

const discussProps = {
  participantsCount: 2,
  sortedItems: [],
  activeDiscussTicket: null,
  setActiveDiscussTicket: vi.fn(),
  handleToggleNextTopicVote: vi.fn(),
  discussRefs: { current: {} } as React.MutableRefObject<Record<string, HTMLDivElement | null>>,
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
  setPhase: vi.fn()
};

// What the updater the switch hands `updateSession` writes onto a session.
const written = (updateSession: ReturnType<typeof vi.fn>, session: RetroSession) => {
  const draft = structuredClone(session);
  const [updater] = updateSession.mock.calls.at(-1) as [(draft: RetroSession) => void];
  updater(draft);
  return draft.settings.aiActionReview;
};

describe('the switch of the automatic AI check, in a retro', () => {
  it('is on by default, and the facilitator turns it off and on again', () => {
    const updateSession = vi.fn();
    const session = retro();
    const { rerender } = render(
      <DiscussPhase {...discussProps} session={session} currentUser={facilitator} isFacilitator updateSession={updateSession} aiEnabled />
    );

    const box = screen.getByRole('checkbox', { name: LABEL }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(written(updateSession, session)).toBe(false);

    const off = retro({ aiActionReview: false });
    rerender(<DiscussPhase {...discussProps} session={off} currentUser={facilitator} isFacilitator updateSession={updateSession} aiEnabled />);
    const unchecked = screen.getByRole('checkbox', { name: LABEL }) as HTMLInputElement;
    expect(unchecked.checked).toBe(false);
    fireEvent.click(unchecked);
    expect(written(updateSession, off)).toBe(true);
  });

  it('is not offered to a participant, nor while AI is off', () => {
    const { rerender } = render(
      <DiscussPhase {...discussProps} session={retro()} currentUser={participant} isFacilitator={false} updateSession={vi.fn()} aiEnabled />
    );
    expect(screen.queryByRole('checkbox', { name: LABEL })).toBeNull();
    rerender(<DiscussPhase {...discussProps} session={retro()} currentUser={facilitator} isFacilitator updateSession={vi.fn()} aiEnabled={false} />);
    expect(screen.queryByRole('checkbox', { name: LABEL })).toBeNull();
  });
});

describe('the switch of the automatic AI check, in a health check', () => {
  const healthCheck = (): HealthCheckSessionType => ({
    id: 'hc-1',
    teamId: 'team-1',
    name: 'Team Health',
    date: new Date().toISOString(),
    status: 'IN_PROGRESS',
    phase: 'DISCUSS',
    templateId: 'team_health_en',
    templateName: 'Team Health',
    dimensions: [{ id: 'dim-1', name: 'Speed', goodDescription: 'We ship fast', badDescription: 'Everything drags' }],
    participants: [facilitator, participant],
    settings: { isAnonymous: false, revealRoti: false, showParticipantVotes: false },
    ratings: {},
    actions: [],
    discussionFocusId: 'dim-1',
    roti: {},
    finishedUsers: []
  });

  const team = (session: HealthCheckSessionType): Team => ({
    id: 'team-1',
    name: 'Team',
    passwordHash: 'hash',
    members: [facilitator, participant],
    customTemplates: [],
    retrospectives: [],
    globalActions: [],
    healthChecks: [session]
  });

  let aiOn = true;
  beforeEach(() => {
    vi.clearAllMocks();
    aiOn = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/api/ai-status')) return new Response(JSON.stringify({ enabled: aiOn }));
      return new Response('{}', { status: 404 });
    });
    Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderHealthCheck = (user: User) => {
    const session = healthCheck();
    vi.mocked(dataService.getTeam).mockReturnValue(team(session));
    vi.mocked(dataService.getHealthCheck).mockReturnValue(session);
    vi.mocked(syncService.getCurrentSessionId).mockReturnValue(session.id);
    return render(<HealthCheckSession team={team(session)} currentUser={user} sessionId={session.id} onExit={vi.fn()} />);
  };

  it('is on by default, and the facilitator turns it off', async () => {
    renderHealthCheck(facilitator);
    const box = await screen.findByRole('checkbox', { name: LABEL }) as HTMLInputElement;
    expect(box.checked).toBe(true);

    fireEvent.click(box);
    await waitFor(() => expect(dataService.updateHealthCheckSession).toHaveBeenCalled());
    const calls = vi.mocked(dataService.updateHealthCheckSession).mock.calls;
    expect((calls.at(-1)?.[1] as HealthCheckSessionType).settings.aiActionReview).toBe(false);
  });

  it('is not offered to a participant, nor while AI is off', async () => {
    renderHealthCheck(participant);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.queryByRole('checkbox', { name: LABEL })).toBeNull();

    aiOn = false;
    renderHealthCheck(facilitator);
    await screen.findAllByRole('checkbox', { name: 'Show votes' });
    await waitFor(() => expect(vi.mocked(globalThis.fetch).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(screen.queryByRole('checkbox', { name: LABEL })).toBeNull();
  });
});
