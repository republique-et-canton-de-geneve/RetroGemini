import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import Session from '../components/Session';
import LanguageProvider from '../i18n/LanguageProvider';
import { ICEBREAKER_QUESTIONS } from '../i18n/content/icebreakers';
import { syncService } from '../services/syncService';
import type { RetroSession, Team, User } from '../types';

/**
 * Who the facilitator's "Draw a name" picks from, wired through the real
 * retrospective screen (docs/agents/content-library.md): the session's
 * participants connected right now and not marked as having left. The rule is
 * held in `speakerDraw.test.ts` (`drawableIds`); this file holds that
 * Session.tsx hands it the roster and the left list it has, and writes the draw.
 */

const handlers: { roster: ((roster: { id: string; name: string }[]) => void) | null } = { roster: null };

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(() => 'retro-1'),
    onSessionUpdate: vi.fn(() => () => {}),
    onMemberJoined: vi.fn(() => () => {}),
    onMemberLeft: vi.fn(() => () => {}),
    onRoster: vi.fn((callback: (roster: { id: string; name: string }[]) => void) => {
      handlers.roster = callback;
      return () => {};
    }),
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

const fran: User = { id: 'fac', name: 'Fran', color: 'bg-rose-500', role: 'facilitator' };
const bob: User = { id: 'bob', name: 'Bob', color: 'bg-sky-500', role: 'participant' };
const cyrielle: User = { id: 'cy', name: 'Cyrielle', color: 'bg-emerald-500', role: 'participant' };
const dee: User = { id: 'dee', name: 'Dee', color: 'bg-amber-500', role: 'participant' };

const icebreaker = (): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'ICEBREAKER',
  participants: [fran, bob, cyrielle, dee],
  // Cyrielle is still connected, but the facilitator marked her as having left.
  leftUsers: ['cy'],
  icebreakerQuestion: ICEBREAKER_QUESTIONS.en[0],
  templateLanguage: 'en',
  columns: [],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: false,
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
});

const renderIcebreaker = () => {
  const session = icebreaker();
  const team: Team = {
    id: 'team-1',
    name: 'Team',
    passwordHash: 'hash',
    members: [fran, bob, cyrielle, dee],
    customTemplates: [],
    retrospectives: [session],
    globalActions: [],
    healthChecks: [],
  };
  return render(
    <LanguageProvider initialLanguage="en">
      <Session team={team} sessionId={session.id} currentUser={fran} onExit={() => {}} />
    </LanguageProvider>
  );
};

/** The line under the Icebreaker's title that says who answers next. */
const drawLine = () => {
  const cell = screen.getByRole('heading', { name: 'Icebreaker' }).nextElementSibling as HTMLElement;
  return within(cell).getByRole('status');
};

const lastDraw = () => {
  const writes = vi.mocked(syncService.updateSession).mock.calls;
  return (writes[writes.length - 1]?.[0] as unknown as RetroSession | undefined)?.speakerDraw;
};

describe('the name draw in the retrospective screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    handlers.roster = null;
    Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    global.fetch = vi.fn(() =>
      Promise.resolve({ json: () => Promise.resolve({ enabled: false }) }),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws among the participants connected and not marked as having left, and writes the draw', () => {
    renderIcebreaker();
    // Dee closed her tab: connected are Fran, Bob and Cyrielle.
    act(() => {
      handlers.roster?.([
        { id: 'fac', name: 'Fran' },
        { id: 'bob', name: 'Bob' },
        { id: 'cy', name: 'Cyrielle' },
      ]);
    });

    // The last of the pool: Bob among Fran and Bob. Dee would be the last of
    // everyone listed, or of everyone not marked as having left; Cyrielle the
    // last of everyone connected.
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    fireEvent.click(screen.getByRole('button', { name: 'Draw a name' }));

    expect(drawLine()).toHaveTextContent('Next to answer: Bob. 1 person left to draw.');
    expect(lastDraw()).toEqual({ currentId: 'bob', drawnIds: ['bob'], round: 1 });

    // Nobody twice in a round: the facilitator is the one left.
    fireEvent.click(screen.getByRole('button', { name: 'Draw a name' }));
    expect(drawLine()).toHaveTextContent('Your turn to answer! Everyone has had a turn: the next draw starts a new round.');
    expect(lastDraw()).toEqual({ currentId: 'fac', drawnIds: ['bob', 'fac'], round: 1 });
  });
});
