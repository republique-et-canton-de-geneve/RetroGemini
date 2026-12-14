/**
 * The Discuss topic's own "Move On" count, read through moveOnVoters since 52.0
 * (shared with the participants panel).
 * Value: protects=the topic's Move On count leaves out people marked as having left, counts an id stored twice once and an entry that is not a person id not at all (as the panel's Set does), and a stored map keyed by a prototype name counts nobody without crashing; fails_when=DiscussPhase stops counting through moveOnVoters or moveOnVoters drops the left filter, the dedupe, the string filter or the own-key guard; why_new=only the panel's count had unit tests, e2e never marks anyone as left nor stores an id twice; seam=none; no_claim=the panel's count, pressing the button, sync
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import Session from '../components/Session';
import type { Column, Group, RetroSession, RetroSettings, Team, Ticket, User } from '../types';

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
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

const facilitator: User = { id: 'fac-1', name: 'Claire', color: 'bg-indigo-500', role: 'facilitator' };
const lucas: User = { id: 'p-1', name: 'Lucas', color: 'bg-emerald-500', role: 'participant' };
const ines: User = { id: 'p-2', name: 'Inès', color: 'bg-rose-500', role: 'participant' };

const column = (id: string, customColor: string): Column => ({
  id, title: `Column ${id}`, color: 'bg-slate-50', border: 'border-slate-300', icon: 'play_arrow',
  text: 'text-slate-700', ring: 'focus:ring-slate-200', customColor
});
// Two columns whose hues are none of the people's tones.
const START = column('col-start', '#3B82F6');
const STOP = column('col-stop', '#F59E0B');

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: 't1', colId: START.id, text: 'Reviews wait two days', authorId: lucas.id, groupId: null, votes: [], ...overrides
});

const settings = (overrides: Partial<RetroSettings> = {}): RetroSettings => ({
  isAnonymous: false,
  maxVotes: 5,
  oneVotePerTicket: false,
  revealBrainstorm: true,
  revealHappiness: false,
  revealRoti: false,
  timerSeconds: 0,
  timerRunning: false,
  timerInitial: 0,
  ...overrides
});

interface Case {
  settings?: Partial<RetroSettings>;
  tickets: Ticket[];
  groups?: Group[];
  people?: User[];
}

const sessionAt = (phase: 'VOTE' | 'DISCUSS', c: Case): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Retro',
  date: '2026-11-20',
  status: 'IN_PROGRESS',
  phase,
  participants: c.people ?? [facilitator, lucas, ines],
  discussionFocusId: null,
  discussionNextTopicVotes: {},
  icebreakerQuestion: '',
  columns: [START, STOP],
  settings: settings(c.settings),
  tickets: c.tickets,
  groups: c.groups ?? [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: []
});

const teamOf = (session: RetroSession, people: User[]): Team => ({
  id: 'team-1',
  name: 'Team',
  passwordHash: 'hash',
  members: people,
  customTemplates: [],
  retrospectives: [session],
  globalActions: []
});

const renderDiscuss = (session: RetroSession) =>
  render(<Session team={teamOf(session, [facilitator, lucas, ines])} sessionId={session.id} currentUser={facilitator} onExit={() => {}} />);

const moveOnButton = () => waitFor(() => screen.getByRole('button', { name: /Move On/ }));

describe('the Discuss topic counts who wants to move on as the panel does', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  });
  afterEach(() => { cleanup(); });

  it('leaves out a voter marked as having left', async () => {
    const session = { ...sessionAt('DISCUSS', { tickets: [ticket()] }), discussionFocusId: 't1',
      discussionNextTopicVotes: { t1: [lucas.id, ines.id] }, leftUsers: [ines.id] };
    renderDiscuss(session);
    const button = await moveOnButton();
    expect(button.textContent).toMatch(/(?<!\d)1\/\d+/);
    expect(button.textContent).not.toMatch(/(?<!\d)2\/\d+/);
  });

  it('counts a person once when the stored list holds their id twice', async () => {
    const session = { ...sessionAt('DISCUSS', { tickets: [ticket()] }), discussionFocusId: 't1',
      discussionNextTopicVotes: { t1: [lucas.id, lucas.id] } };
    renderDiscuss(session);
    const button = await moveOnButton();
    expect(button.textContent).toMatch(/(?<!\d)1\/\d+/);
    expect(button.textContent).not.toMatch(/(?<!\d)2\/\d+/);
  });

  it('counts nobody for a stored entry that is not a person id', async () => {
    const session = { ...sessionAt('DISCUSS', { tickets: [ticket()] }), discussionFocusId: 't1',
      discussionNextTopicVotes: { t1: [lucas.id, 42, null] as unknown as string[] } };
    renderDiscuss(session);
    const button = await moveOnButton();
    expect(button.textContent).toMatch(/(?<!\d)1\/\d+/);
    expect(button.textContent).not.toMatch(/(?<!\d)[23]\/\d+/);
  });

  it('counts nobody for a topic whose id is a prototype name the map does not own', async () => {
    const session = { ...sessionAt('DISCUSS', { tickets: [ticket({ id: 'constructor' })] }), discussionFocusId: 'constructor',
      discussionNextTopicVotes: {} };
    renderDiscuss(session);
    const button = await moveOnButton();
    expect(button.textContent).not.toMatch(/\d+\/\d+/);
  });
});
