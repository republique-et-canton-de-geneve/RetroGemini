import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Session from '../components/Session';
import ReviewPhase from '../components/session/ReviewPhase';
import ReleaseAnalysisModal from '../components/dashboard/ReleaseAnalysisModal';
import { moodForAi, readMoodCheck } from '../utils/moodQuestions.js';
import type { RetroSession, Team, User } from '../types';

/**
 * The opening check as the AI summary and the release analysis receive it
 * (docs/agents/mood.md). `happiness` carries the sprint question's answers
 * only while that question is asked: the sprint answers given before the
 * facilitator changed the question, or by a browser of the previous release,
 * are never sent as the retrospective's mood. Another question's answers go
 * in `moodCheck`, with the question, which the server names
 * (`aiService.test.ts`, `aiReleaseAnalysis.test.ts`).
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
    toggleGlobalAction: vi.fn(),
    updateGlobalAction: vi.fn(),
    deleteAction: vi.fn(),
    getSessionToken: vi.fn(() => 'team-session-token')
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

const facilitator: User = { id: 'facilitator-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };

const retro = (overrides: Partial<RetroSession> = {}, settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Sprint 43',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'REVIEW',
  participants: [facilitator],
  icebreakerQuestion: '',
  columns: [
    { id: 'col-1', title: 'What Went Well', color: 'bg-emerald-500', border: 'border-emerald-500', icon: 'sentiment_satisfied', text: 'text-emerald-700', ring: 'ring-emerald-300' }
  ],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: true,
    revealRoti: false,
    timerSeconds: 0,
    timerRunning: false,
    timerInitial: 0,
    ...settings
  },
  tickets: [{ id: 't1', colId: 'col-1', text: 'Deploys are scary', authorId: 'facilitator-1', groupId: null, votes: [] }],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

/**
 * Two sprint answers given before the facilitator asked about energy, and the
 * energy answers given since.
 */
const energyRetro = (overrides: Partial<RetroSession> = {}) =>
  retro(
    {
      happiness: { 'facilitator-1': 5, 'p-2': 3 },
      moodAnswers: { 'facilitator-1': { energy: 2 }, 'p-2': { energy: 3, safety: 5 } },
      ...overrides
    },
    { moodQuestion: 'energy' }
  );

const team = (retrospectives: RetroSession[]): Team => ({
  id: 'team-1',
  name: 'Test Team',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  retrospectives,
  globalActions: []
});

/** A fetch that says the AI is on and answers every AI request. */
const stubFetch = () => {
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve(String(url).includes('/api/ai-status') ? { enabled: true } : { summary: 'Summary', analysis: 'Analysis' })
    })
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

/** The body of the request sent to `path`. */
const bodySentTo = (fetchMock: ReturnType<typeof stubFetch>, path: string) => {
  const call = fetchMock.mock.calls.find(([url]) => url === path) as unknown as [string, { body: string }] | undefined;
  return call ? JSON.parse(call[1].body) : undefined;
};

describe('the opening check sent to the AI', () => {
  it('is the happiness vote, as before, while the sprint question is asked', () => {
    expect(moodForAi(retro({ happiness: { a: 4, b: 2, c: 'x' as unknown as number } }))).toEqual({ happiness: { a: 4, b: 2 } });
  });

  it('is the question asked and its answers, never the sprint answers left from before the question changed', () => {
    expect(moodForAi(energyRetro())).toEqual({
      happiness: {},
      moodCheck: { question: 'energy', answers: { 'facilitator-1': 2, 'p-2': 3 } }
    });
  });

  it('is read back on the server only for a question other than the sprint one, with its valid scores', () => {
    expect(readMoodCheck({ question: 'workload', answers: { a: 2, b: 3, c: 9, d: 'x', e: 0 } })).toEqual({ question: 'workload', scores: [2, 3] });
    // The sprint question's answers travel as `happiness`: never twice.
    expect(readMoodCheck({ question: 'sprint', answers: { a: 5 } })).toBeNull();
    expect(readMoodCheck({ question: 'weather', answers: { a: 5 } })).toBeNull();
    expect(readMoodCheck({ question: 'energy', answers: { a: 'high' } })).toBeNull();
    expect(readMoodCheck({ question: 'energy', answers: [4, 5] })).toBeNull();
    expect(readMoodCheck({ question: 'energy' })).toBeNull();
    expect(readMoodCheck('energy')).toBeNull();
    expect(readMoodCheck(undefined)).toBeNull();
  });
});

describe('what each AI request carries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('the review summary asked from the Review step', async () => {
    const fetchMock = stubFetch();
    render(
      <ReviewPhase
        session={energyRetro()}
        team={team([])}
        currentUser={facilitator}
        isFacilitator
        historyActionIds={[]}
        setPhase={vi.fn()}
        updateSession={vi.fn()}
        applyActionUpdate={vi.fn()}
        buildActionContext={vi.fn(() => '')}
        assignableMembers={[facilitator]}
        setRefreshTick={vi.fn()}
        aiEnabled
      />
    );
    await act(async () => {
      fireEvent.click(screen.getByText('Generate with AI'));
    });

    const body = bodySentTo(fetchMock, '/api/ai/generate-retro-summary');
    expect(body.sessionData.happiness).toEqual({});
    expect(body.sessionData.moodCheck).toEqual({ question: 'energy', answers: { 'facilitator-1': 2, 'p-2': 3 } });
  });

  it('the review summary written as the facilitator enters the Review step', async () => {
    const fetchMock = stubFetch();
    const session = energyRetro();
    render(<Session team={team([session])} sessionId={session.id} currentUser={facilitator} onExit={() => {}} />);

    await waitFor(() => expect(bodySentTo(fetchMock, '/api/ai/generate-retro-summary')).toBeDefined());
    const body = bodySentTo(fetchMock, '/api/ai/generate-retro-summary');
    expect(body.sessionData.happiness).toEqual({});
    expect(body.sessionData.moodCheck).toEqual({ question: 'energy', answers: { 'facilitator-1': 2, 'p-2': 3 } });
  });

  it('the release analysis, for each retrospective the question it asked', async () => {
    const fetchMock = stubFetch();
    const sprint = retro({ id: 'r1', name: 'Release 7 - Sprint 1', status: 'CLOSED', happiness: { 'facilitator-1': 4 } });
    const energy = energyRetro({ id: 'r2', name: 'Release 7 - Sprint 2', status: 'CLOSED' });
    render(<ReleaseAnalysisModal retrospectives={[sprint, energy]} onClose={vi.fn()} />);

    fireEvent.change(screen.getByTestId('release-analysis-keyword'), { target: { value: 'Release 7' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('release-analysis-generate'));
    });

    const sent = bodySentTo(fetchMock, '/api/ai/generate-release-analysis').retrospectives;
    expect(sent.map((r: { id: string }) => r.id)).toEqual(['r1', 'r2']);
    expect(sent[0].happiness).toEqual({ 'facilitator-1': 4 });
    expect(sent[0]).not.toHaveProperty('moodCheck');
    expect(sent[1].happiness).toEqual({});
    expect(sent[1].moodCheck).toEqual({ question: 'energy', answers: { 'facilitator-1': 2, 'p-2': 3 } });
  });
});
