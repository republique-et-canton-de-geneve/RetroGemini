import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import DiscussPhase from '../components/session/DiscussPhase';
import ClosePhase from '../components/session/ClosePhase';
import HealthCheckSession from '../components/HealthCheckSession';
import { ROTI_FOLLOW_UP_LINK_ID } from '../components/session/retroConstants';
import { ActionCheckContext, type ActionCheckEnvironment } from '../components/session/actionCheckContext';
import { actionTextKey } from '../utils/actionCheck.js';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';
import { effectivePair } from './helpers/tailwindTheme';
import type { ActionCheck, ActionItem, HealthCheckSession as HealthCheckSessionType, RetroSession, Team, User } from '../types';

/**
 * The AI check of an action (49.0) on every row that lists one, in both
 * session types: a proposal still to decide, an action accepted or added
 * directly, on a retrospective topic, a health check dimension and the ROTI
 * follow-up of the Close phase. Each row draws it under its text, and every
 * text of it (the verdict, its reason, the original wording and the way back,
 * the rewording and its choices) reads at 4.5:1 on that row, measured with the
 * colour engine of the accessibility gate (helpers/tailwindTheme). The check's
 * own behaviour is proposalCheck.test.tsx's.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    getHealthCheck: vi.fn(() => null),
    getSessionToken: vi.fn(() => 'team-token'),
    getAuthenticatedPassword: vi.fn(() => null),
    updateSession: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    applyRemoteHealthCheckSession: vi.fn()
  }
}));

vi.mock('../services/sessionRevocation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/sessionRevocation')>()),
  noteRevokedResponse: vi.fn(async () => undefined)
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

const facilitator: User = { id: 'fac', name: 'Fran', color: 'bg-rose-500', role: 'facilitator' };
const participant: User = { id: 'me', name: 'Mine', color: 'bg-indigo-500', role: 'participant' };

const REASON = 'Says what to improve, not who does what by when.';
const REWORDINGS = ['Write the release checklist into our team practices', 'Run the release checklist before each deploy'];

const checked = (text: string): ActionCheck =>
  ({ state: 'done', key: actionTextKey(text), at: '2026-12-07T10:00:00.000Z', verdict: 'vague', reason: REASON });

const pending = (text: string): ActionCheck =>
  ({ state: 'pending', key: actionTextKey(text), at: '2026-12-07T10:00:00.000Z', claim: 'c1' });

/** An action reworded once: its text checked, its first wording kept. */
const action = (id: string, text: string, extra: Partial<ActionItem> = {}): ActionItem => ({
  id,
  text,
  assigneeId: null,
  done: false,
  type: 'new',
  proposalVotes: {},
  authorId: 'me',
  originalText: `First wording of ${text}`,
  aiReview: checked(text),
  ...extra
});

const environment = (extra: Partial<ActionCheckEnvironment> = {}): ActionCheckEnvironment => ({
  sessionId: 'retro-1',
  aiEnabled: true,
  autoCheck: true,
  currentUserId: facilitator.id,
  isFacilitator: true,
  onApplyRewording: vi.fn(),
  onRestoreOriginal: vi.fn(),
  ...extra
});

const retro = (actions: ActionItem[], extra: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-07',
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  participants: [facilitator, participant],
  discussionFocusId: 't1',
  icebreakerQuestion: '',
  columns: [{
    id: 'col-1', title: 'What Went Well', color: 'bg-emerald-50', border: 'border-emerald-300',
    icon: 'sentiment_satisfied', text: 'text-emerald-700', ring: 'focus:ring-emerald-200'
  }],
  settings: {
    isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false,
    revealRoti: true, timerSeconds: 0, timerRunning: false, timerInitial: 0
  },
  tickets: [{ id: 't1', colId: 'col-1', text: 'Releases surprise us', authorId: 'fac', groupId: null, votes: ['fac'] }],
  groups: [],
  actions,
  happiness: {},
  roti: { fac: 4 },
  finishedUsers: [],
  ...extra
});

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

const renderDiscuss = (session: RetroSession, env: ActionCheckEnvironment = environment()) => render(
  <ActionCheckContext.Provider value={env}>
    <DiscussPhase
      session={session}
      currentUser={facilitator}
      participantsCount={2}
      isFacilitator
      sortedItems={[{ id: 't1', text: 'Releases surprise us', votes: 1, type: 'ticket', ref: session.tickets[0] }]}
      activeDiscussTicket="t1"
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
      aiEnabled
    />
  </ActionCheckContext.Provider>
);

const renderClose = (session: RetroSession, env: ActionCheckEnvironment = environment()) => render(
  <ActionCheckContext.Provider value={env}>
    <ClosePhase
      session={{ ...session, phase: 'CLOSE' }}
      currentUser={facilitator}
      participantsCount={2}
      isFacilitator
      updateSession={vi.fn()}
      assignableMembers={[facilitator, participant]}
      handleVoteProposal={vi.fn()}
      handleAcceptProposal={vi.fn()}
      handleDeleteProposal={vi.fn()}
      handleAddProposal={vi.fn()}
      handleDirectAddAction={vi.fn()}
      handleAssignAction={vi.fn()}
      closeProposalText=""
      setCloseProposalText={vi.fn()}
      handleExit={vi.fn()}
    />
  </ActionCheckContext.Provider>
);

/** A health check in Discuss, on the dimension in focus, as its facilitator sees it with AI on. */
const renderHealthCheck = (actions: ActionItem[]) => {
  const healthCheck: HealthCheckSessionType = {
    id: 'hc-1',
    teamId: 'team-1',
    name: 'Team Health',
    date: '2026-12-07',
    status: 'IN_PROGRESS',
    phase: 'DISCUSS',
    templateId: 'team_health_en',
    templateName: 'Team Health',
    dimensions: [{ id: 'dim-1', name: 'Speed', goodDescription: 'We ship fast', badDescription: 'Everything drags' }],
    participants: [participant, facilitator],
    settings: { isAnonymous: false, revealRoti: false, showParticipantVotes: false },
    ratings: {},
    actions,
    discussionFocusId: 'dim-1',
    roti: {},
    finishedUsers: []
  };
  const withHealthCheck = team({ healthChecks: [healthCheck] });
  vi.mocked(dataService.getTeam).mockReturnValue(withHealthCheck);
  vi.mocked(dataService.getHealthCheck).mockReturnValue(healthCheck);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue(healthCheck.id);
  return render(<HealthCheckSession team={withHealthCheck} currentUser={facilitator} sessionId={healthCheck.id} onExit={vi.fn()} />);
};

/** Text at 4.5:1 (WCAG 1.4.3). */
const expectText = (element: Element, what: string) => {
  const pair = effectivePair(element);
  expect(pair.ratio, `${what}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
};

const checkIn = (row: Element, actionId: string): HTMLElement => {
  const check = row.querySelector(`[data-action-check="${actionId}"]`);
  expect(check, `the check of ${actionId} in its row`).toBeTruthy();
  return check as HTMLElement;
};

/** Every text of a check, its reason and its rewordings open, measured where it is drawn. */
const readsCheck = async (check: HTMLElement, what: string) => {
  const chip = within(check).getByRole('button', { name: 'AI: needs more detail, show why' });
  expectText(within(chip).getByText('AI: needs more detail'), `${what}: the verdict`);
  fireEvent.click(chip);
  expectText(within(check).getByText(REASON), `${what}: the reason`);
  expectText(within(check).getByText(/^Original wording:/), `${what}: the original wording`);
  expectText(within(check).getByRole('button', { name: 'Back to the original' }), `${what}: back to the original`);
  const reword = within(check).getByRole('button', { name: 'Suggest a rewording' });
  expectText(within(reword).getByText('Suggest a rewording'), `${what}: the rewording`);
  fireEvent.click(reword);
  const choices = await within(check).findByRole('region', { name: /^AI rewordings of/ });
  expectText(within(choices).getByText('AI rewordings, visible only to you'), `${what}: the rewordings' heading`);
  expectText(await within(choices).findByText(REWORDINGS[0]), `${what}: a rewording`);
  expectText(within(choices).getByRole('button', { name: `Use “${REWORDINGS[0]}”` }), `${what}: Use`);
};

const json = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn((input: unknown) => String(input).endsWith('/api/ai/reword-action')
    ? json({ rewordings: REWORDINGS })
    : json({ enabled: true })) as unknown as typeof fetch;
});

describe('the AI check on a retrospective topic', () => {
  it('is drawn under the text of an accepted action, and reads at 4.5:1 there', async () => {
    const { container } = renderDiscuss(retro([action('a1', 'Add a release checklist', { linkedTicketId: 't1' })]));
    const row = container.querySelector('[data-proposal-state="accepted"]') as HTMLElement;
    const check = checkIn(row, 'a1');
    const text = within(row).getByText('Accepted: Add a release checklist');
    expect(text.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await readsCheck(check, 'an accepted action');
  });

  it('reads at 4.5:1 on a proposal still to decide', async () => {
    const { container } = renderDiscuss(retro([action('a1', 'Add a release checklist', { type: 'proposal', linkedTicketId: 't1' })]));
    await readsCheck(checkIn(container.querySelector('[data-proposal-row="a1"]')!, 'a1'), 'a proposal');
  });

  it('says an analysis in progress at 4.5:1 on either row', () => {
    const { container } = renderDiscuss(retro([
      action('a1', 'Add a release checklist', { type: 'proposal', linkedTicketId: 't1', aiReview: pending('Add a release checklist') }),
      action('a2', 'Pair on releases', { linkedTicketId: 't1', aiReview: pending('Pair on releases') })
    ]));
    expectText(within(checkIn(container, 'a1')).getByText('AI analysis in progress…'), 'in progress, a proposal');
    expectText(within(checkIn(container, 'a2')).getByText('AI analysis in progress…'), 'in progress, an accepted action');
  });

  it('draws nothing on a rejected proposal', () => {
    const { container } = renderDiscuss(retro([action('a1', 'Add a release checklist', { type: 'proposal', rejected: true, linkedTicketId: 't1' })]));
    expect(container.querySelector('[data-proposal-state="rejected"]')).toBeTruthy();
    expect(container.querySelector('[data-action-check]')).toBeNull();
  });
});

describe('the AI check on the ROTI follow-up (a dark screen)', () => {
  it('is drawn under the text of an accepted follow-up action, and reads at 4.5:1 on its dark row', async () => {
    renderClose(retro([action('r2', 'Celebrate releases', { linkedTicketId: ROTI_FOLLOW_UP_LINK_ID })]));
    const text = screen.getByText('Celebrate releases');
    const row = text.closest('[data-proposal-state="accepted"]') as HTMLElement;
    expect(row).toBeTruthy();
    const check = checkIn(row, 'r2');
    expect(text.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await readsCheck(check, 'an accepted follow-up action');
  });

  it('reads at 4.5:1 on a follow-up proposal', async () => {
    const { container } = renderClose(retro([action('r1', 'Shorter retros', { type: 'proposal', linkedTicketId: ROTI_FOLLOW_UP_LINK_ID })]));
    await readsCheck(checkIn(container.querySelector('[data-proposal-row="r1"]')!, 'r1'), 'a follow-up proposal');
  });

  it('says an analysis in progress at 4.5:1 on either dark row', () => {
    const { container } = renderClose(retro([
      action('r1', 'Shorter retros', { type: 'proposal', linkedTicketId: ROTI_FOLLOW_UP_LINK_ID, aiReview: pending('Shorter retros') }),
      action('r2', 'Celebrate releases', { linkedTicketId: ROTI_FOLLOW_UP_LINK_ID, aiReview: pending('Celebrate releases') })
    ]));
    expectText(within(checkIn(container, 'r1')).getByText('AI analysis in progress…'), 'in progress, a follow-up proposal');
    expectText(within(checkIn(container, 'r2')).getByText('AI analysis in progress…'), 'in progress, an accepted follow-up action');
  });
});

describe('the AI check on a health check dimension', () => {
  it('is drawn in an accepted action of the dimension, and reads at 4.5:1 there', async () => {
    renderHealthCheck([action('h1', 'Split the release job', { linkedTicketId: 'dim-1' })]);
    const field = await screen.findByDisplayValue('Split the release job');
    const row = field.closest('[data-proposal-state="accepted"]') as HTMLElement;
    // AI is on once /api/ai-status answers.
    await within(row).findByRole('button', { name: 'AI: needs more detail, show why' });
    const check = checkIn(row, 'h1');
    expect(field.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await readsCheck(check, 'an accepted action of a dimension');
  });
});
