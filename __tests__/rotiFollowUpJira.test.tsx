import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Session from '../components/Session';
import HealthCheckSession from '../components/HealthCheckSession';
import RotiFollowUpActions, { type RotiFollowUpJira } from '../components/session/RotiFollowUpActions';
import { ROTI_FOLLOW_UP_LINK_ID } from '../components/session/retroConstants';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';
import type { ActionItem, HealthCheckSession as HealthCheckSessionType, JiraLink, RetroSession, Team, User } from '../types';
import { installJiraFetch, ok, statusWith } from './helpers/jiraClientFetch';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * An improvement action accepted at the ROTI comes after the Review step,
 * where the session's actions were sent to Jira: it stayed out of Jira unless
 * the facilitator went back to Review for it (a field report). Since 54.0 the
 * Close step's follow-up draws the Review step's control on each accepted
 * action, on both screens (RotiFollowUpActions), drawn on the step's dark
 * card and measured there.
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
    setMemberAvatar: vi.fn(),
    updateGlobalAction: vi.fn(),
    toggleGlobalAction: vi.fn(),
    deleteAction: vi.fn(),
    resetActionImpactRatings: vi.fn(),
    getSessionToken: vi.fn(() => 'token-1'),
    getAuthenticatedPassword: vi.fn(() => null),
    whenPersisted: vi.fn(async () => {}),
    applyJiraLinks: vi.fn(),
    applyJiraParents: vi.fn()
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

const fran: User = { id: 'fran', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
const mina: User = { id: 'mina', name: 'Mina', color: 'bg-rose-500', role: 'participant' };

const TEXT = 'Shorter retros';
const KEY: JiraLink = { key: 'TEAM-9', createdAt: '2026-12-16T10:00:00.000Z' };

const followUp = (overrides: Partial<ActionItem> = {}): ActionItem => ({
  id: 'roti-1',
  text: TEXT,
  assigneeId: null,
  done: false,
  type: 'new',
  linkedTicketId: ROTI_FOLLOW_UP_LINK_ID,
  proposalVotes: {},
  ...overrides
});

const retro = (actions: ActionItem[]): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-16',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [fran, mina],
  discussionFocusId: null,
  icebreakerQuestion: '',
  templateLanguage: 'en',
  columns: [],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: true,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0
  },
  tickets: [],
  groups: [],
  actions,
  happiness: {},
  roti: { fran: 4, mina: 3 },
  finishedUsers: [],
  _rev: 1
});

const healthCheck = (actions: ActionItem[]): HealthCheckSessionType => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Q4 health',
  date: '2026-12-16',
  status: 'CLOSED',
  phase: 'CLOSE',
  templateId: 'template-1',
  templateName: 'Team Health',
  dimensions: [{ id: 'dim-1', name: 'Communication', goodDescription: 'Good', badDescription: 'Bad' }],
  participants: [fran, mina],
  settings: { isAnonymous: false, revealRoti: true, showParticipantVotes: false },
  ratings: {},
  actions,
  roti: { fran: 4, mina: 3 },
  finishedUsers: [],
  _rev: 1
});

type Kind = 'retro' | 'health check';

const teamWith = (kind: Kind, session: RetroSession | HealthCheckSessionType): Team => ({
  id: 'team-1',
  name: 'Alpha',
  passwordHash: 'hash',
  members: [fran, mina],
  customTemplates: [],
  retrospectives: kind === 'retro' ? [session as RetroSession] : [],
  healthChecks: kind === 'health check' ? [session as HealthCheckSessionType] : [],
  globalActions: [],
  actionImpactRatingEnabled: false
});

const renderScreen = (kind: Kind, actions: ActionItem[], user: User) => {
  const session = kind === 'retro' ? retro(actions) : healthCheck(actions);
  const team = teamWith(kind, session);
  vi.mocked(dataService.getTeam).mockReturnValue(team);
  vi.mocked(dataService.getHealthCheck).mockReturnValue(kind === 'health check' ? (session as HealthCheckSessionType) : null);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue(session.id);
  return render(kind === 'retro'
    ? <Session team={team} sessionId={session.id} currentUser={user} onExit={() => {}} />
    : <HealthCheckSession team={team} sessionId={session.id} currentUser={user} onExit={() => {}} />);
};

// The status a ready team reads, the creation of every action sent, and
// whatever else a screen asks on opening (the AI's status).
const installJira = () => installJiraFetch({
  '/jira/status': () => ok(statusWith()),
  '/jira/issues': (body) => ok({
    results: ((body.actionIds as string[] | undefined) ?? []).map(actionId => ({ actionId, status: 'created', key: KEY.key })),
    remaining: []
  }),
  '': () => ok({ enabled: false })
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
});

describe.each<Kind>(['retro', 'health check'])('a follow-up action accepted at the %s’s ROTI', (kind) => {
  const sessionId = kind === 'retro' ? 'retro-1' : 'hc-1';

  it('offers the facilitator "Create in Jira" there, and sends it with its session', async () => {
    const jira = installJira();
    renderScreen(kind, [followUp()], fran);

    const create = await screen.findByRole('button', { name: `Create in Jira, ${TEXT}` });
    fireEvent.click(create);

    await waitFor(() => expect(jira.callsTo('/jira/issues')).toHaveLength(1));
    expect(jira.callsTo('/jira/issues')[0].body).toMatchObject({ actionIds: ['roti-1'], sessionId });
    expect(await screen.findByRole('link', { name: 'TEAM-9, open in Jira (new tab)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: `Create in Jira, ${TEXT}` })).toBeNull();
  });

  it('shows a participant the issue, and nothing to press', async () => {
    installJira();
    renderScreen(kind, [followUp({ jira: KEY })], mina);

    expect(await screen.findByRole('link', { name: 'TEAM-9, open in Jira (new tab)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Create in Jira/ })).toBeNull();
  });

  it('offers nothing on a proposal the room has not accepted yet', async () => {
    const jira = installJira();
    renderScreen(kind, [followUp({ type: 'proposal' })], fran);

    await waitFor(() => expect(jira.callsTo('/jira/status').length).toBeGreaterThan(0));
    expect(screen.getByText(TEXT)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Create in Jira/ })).toBeNull();
  });
});

describe('the follow-up’s Jira control on the Close step’s dark card', () => {
  // The card's own surface: ClosePhase's slate-800 box, which the follow-up
  // sits in, and the accepted row's emerald veil on it.
  const renderFollowUp = (actions: ActionItem[], isFacilitator = true, extra: Partial<RotiFollowUpJira> = {}) => {
    const session = retro(actions);
    const jira: RotiFollowUpJira = {
      teamId: 'team-1',
      sessionId: session.id,
      kind: 'retro',
      requestedBy: 'Fran',
      team: teamWith('retro', session),
      session,
      isLive: true,
      onCreated: vi.fn(),
      ...extra
    };
    return render(
      <div className="bg-slate-900 text-white">
        <div className="bg-slate-800">
          <RotiFollowUpActions
            actions={actions}
            participants={[fran, mina]}
            currentUserId={isFacilitator ? fran.id : mina.id}
            isFacilitator={isFacilitator}
            assignableMembers={[fran, mina]}
            showVoteTypes={false}
            anonymous={false}
            proposalText=""
            onProposalTextChange={vi.fn()}
            onVoteProposal={vi.fn()}
            onAcceptProposal={vi.fn()}
            onDeleteProposal={vi.fn()}
            onAddProposal={vi.fn()}
            onDirectAddAction={vi.fn()}
            onAssignAction={vi.fn()}
            jira={jira}
          />
        </div>
      </div>
    );
  };

  /** Text at 4.5:1 (WCAG 1.4.3), measured on what it is painted on. */
  const expectText = (element: Element, what: string) => {
    const pair = effectivePair(element);
    expect(pair.ratio, `${what}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
  };

  it('reads the button and the issue’s key', async () => {
    installJira();
    renderFollowUp([followUp()]);
    const create = await screen.findByRole('button', { name: `Create in Jira, ${TEXT}` });
    expectText(create, 'Create in Jira');

    fireEvent.click(create);
    expectText(await screen.findByRole('link', { name: 'TEAM-9, open in Jira (new tab)' }), 'the key');
  });

  it('reads an action that may already be in Jira: the doubt, the check, the question and its answers', async () => {
    installJira();
    renderFollowUp([followUp({ jira: { uncertainSince: '2026-12-16T10:00:00.000Z' } })]);

    expectText(await screen.findByText('May already be in Jira'), 'the doubt');
    expectText(screen.getByRole('link', { name: `Check in Jira, ${TEXT} (new tab)` }), 'the check');
    fireEvent.click(screen.getByRole('button', { name: `Create anyway, ${TEXT}` }));
    expectText(screen.getByText(/Create another issue for this action\?/), 'the question');
    expectText(screen.getByRole('button', { name: `Yes, create it, ${TEXT}` }), 'yes');
    expectText(screen.getByRole('button', { name: 'Cancel' }), 'cancel');
  });

  it('reads Jira’s refusal and what followed a creation', async () => {
    let answer: 'refuse' | 'create' = 'refuse';
    installJiraFetch({
      '/jira/status': () => ok(statusWith()),
      '/jira/issues': () => ok(answer === 'refuse'
        ? { results: [{ actionId: 'roti-1', status: 'refused', jiraMessages: ['Summary is too vague.'] }], remaining: [] }
        : {
          results: [{
            actionId: 'roti-1',
            status: 'created',
            key: KEY.key,
            assignment: { status: 'not_assigned', reason: 'refused', jiraMessages: ['Fran cannot be assigned issues.'] },
            placement: { status: 'placed', sprint: { name: 'Sprint 12', state: 'active' } }
          }],
          remaining: []
        }),
      '': () => ok({ enabled: false })
    });
    renderFollowUp([followUp({ assigneeId: null })]);

    fireEvent.click(await screen.findByRole('button', { name: `Create in Jira, ${TEXT}` }));
    const refusal = await screen.findByText('Jira refused this issue:');
    expectText(refusal, 'the refusal');
    expectText(screen.getByText('Summary is too vague.'), 'Jira’s words');

    answer = 'create';
    fireEvent.click(screen.getByRole('button', { name: `Create in Jira, ${TEXT}` }));
    const region = (await screen.findByRole('link', { name: 'TEAM-9, open in Jira (new tab)' })).parentElement!.querySelector('[role="status"]')!;
    const notes = within(region as HTMLElement).getAllByRole('listitem');
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) expectText(note, `a note (${note.textContent})`);
  });

  // Value: protects=an accepted follow-up shows the issue key its screen's cache holds (linkOf) when the live action carries none; fails_when=linkOf is dropped or withJiraLink ignores it;
  // why_new=the screen tests give the cache and live session the same action; seam=none; no_claim=the Session/HealthCheck linkOf wiring (RotiFollowUpActions rendered alone)
  // Generated by /gstack-ship test-coverage audit.
  it('shows the issue the screen\u2019s cache knows, before the live action carries it', async () => {
    installJira();
    renderFollowUp([followUp()], false, { linkOf: () => KEY });
    expect(await screen.findByRole('link', { name: 'TEAM-9, open in Jira (new tab)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Create in Jira/ })).toBeNull();
  });

  it('draws nothing for a participant while the action has no issue', async () => {
    const jira = installJira();
    const { container } = renderFollowUp([followUp()], false);
    await waitFor(() => expect(jira.callsTo('/jira/status').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /Create in Jira/ })).toBeNull();
    // The control's box takes no room: a row with no issue keeps its height.
    const accepted = container.querySelector('[data-proposal-state="accepted"]')!;
    for (const box of accepted.querySelectorAll('div.empty\\:hidden')) expect(box.childElementCount).toBe(0);
  });
});
