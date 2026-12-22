import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import Session from '../components/Session';
import LanguageProvider from '../i18n/LanguageProvider';
import { RetroSession, Team, User } from '../types';

/**
 * The vote options and the search of a retrospective's board, wired into the
 * session screen (utils/voteOptions.ts, utils/discussScope.ts,
 * BoardSearch.tsx): "Must cast all votes" and why "I'm Finished" waits, the
 * facilitator's reset of everyone's votes behind its confirmation, the search
 * on the guided Brainstorm, Group and Vote bars, and the topic Discuss opens
 * on under the facilitator's choice of topics.
 */

let sessionUpdateListener: ((session: RetroSession) => void) | null = null;

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    getSessionToken: vi.fn(() => 'token-1'),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(() => 'session-1'),
    onSessionUpdate: vi.fn((listener: (session: RetroSession) => void) => {
      sessionUpdateListener = listener;
      return () => {};
    }),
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

afterEach(() => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))));

const facilitator: User = { id: 'fac', name: 'Fiona Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'alice', name: 'Alice Martin', color: 'bg-rose-500', role: 'participant' };
const bob: User = { id: 'bob', name: 'Bob Keller', color: 'bg-emerald-500', role: 'participant' };

const column = (id: string, title: string) => ({
  id, title, color: 'bg-slate-50', border: 'border-slate-400', icon: 'pending', text: 'text-slate-700', ring: 'focus:ring-slate-200',
});

const createRetro = (overrides: Partial<RetroSession> = {}, settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'VOTE',
  participants: [facilitator, alice, bob],
  icebreakerQuestion: '',
  columns: [column('good', 'Went well'), column('bad', 'To improve')],
  settings: {
    isAnonymous: false,
    maxVotes: 3,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 300,
    timerRunning: false,
    timerInitial: 300,
    ...settings,
  },
  tickets: [
    { id: 't-a', colId: 'good', text: 'Flaky deploys', authorId: 'alice', groupId: null, votes: ['bob'] },
    { id: 't-b', colId: 'good', text: 'Slow rollbacks', authorId: 'bob', groupId: null, votes: ['alice', 'fac'] },
    { id: 't-c', colId: 'bad', text: 'Too many meetings', authorId: 'alice', groupId: null, votes: [] },
  ],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides,
});

const createTeam = (session: RetroSession): Team => ({
  id: 'team-1',
  name: 'Coffee Team',
  passwordHash: 'hash',
  members: [facilitator, alice, bob],
  customTemplates: [],
  retrospectives: [session],
  globalActions: [],
});

const renderSession = (session: RetroSession, user: User = facilitator, language: 'en' | 'fr' = 'en') =>
  render(
    <LanguageProvider initialLanguage={language}>
      <Session team={createTeam(session)} sessionId={session.id} currentUser={user} onExit={() => {}} />
    </LanguageProvider>,
  );

const persisted = async (): Promise<RetroSession[]> => {
  const { dataService } = await import('../services/dataService');
  return (dataService.updateSession as unknown as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1] as RetroSession);
};
const lastPersisted = async () => (await persisted()).at(-1) ?? null;

const cardTexts = () => [...document.querySelectorAll<HTMLElement>('[data-ticket-id]')].map((el) => el.dataset.ticketId);

beforeEach(() => {
  vi.clearAllMocks();
  sessionUpdateListener = null;
  // The Discuss step scrolls the topic in focus into view, after a timeout;
  // jsdom has no scrolling, and the call would throw outside the test.
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});

describe('"Must cast all votes"', () => {
  it('is a facilitator setting of the Vote bar, written to the session', async () => {
    const user = userEvent.setup();
    renderSession(createRetro());
    const box = await screen.findByRole('checkbox', { name: 'Must cast all votes' });
    expect(box).not.toBeChecked();
    await user.click(box);
    expect((await lastPersisted())?.settings.mustCastAllVotes).toBe(true);
  });

  it('is not offered to a participant', async () => {
    renderSession(createRetro(), alice);
    await screen.findByRole('button', { name: "I'm Finished" });
    expect(screen.queryByRole('checkbox', { name: 'Must cast all votes' })).toBeNull();
  });

  it('keeps "I\'m Finished" from a participant with votes in hand, and says why in words', async () => {
    const user = userEvent.setup();
    // Alice has cast 1 of her 3 votes.
    renderSession(createRetro({}, { mustCastAllVotes: true }), alice);
    const button = await screen.findByRole('button', { name: "I'm Finished" });

    expect(button).toHaveAttribute('aria-disabled', 'true');
    const hint = screen.getByText('Place your 2 remaining votes to finish');
    expect(button).toHaveAttribute('aria-describedby', hint.id);
    // Never by fading alone: its words stay as dark as any other button's.
    expect(button.className).not.toMatch(/opacity/);

    const before = (await persisted()).length;
    await user.click(button);
    const after = await persisted();
    expect(after.slice(before).some((s) => s.finishedUsers.includes('alice'))).toBe(false);
  });

  it('says it once for the last vote', async () => {
    renderSession(createRetro({
      tickets: [
        { id: 't-a', colId: 'good', text: 'Flaky deploys', authorId: 'alice', groupId: null, votes: ['alice', 'alice'] },
      ],
    }, { mustCastAllVotes: true }), alice);
    expect(await screen.findByText('Place your last vote to finish')).toBeTruthy();
  });

  it('asks for nothing while it is off, or with unlimited votes', async () => {
    const { unmount } = renderSession(createRetro(), alice);
    expect(await screen.findByRole('button', { name: "I'm Finished" })).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(/remaining votes to finish/)).toBeNull();
    unmount();

    renderSession(createRetro({}, { mustCastAllVotes: true, unlimitedVotes: true }), alice);
    expect(await screen.findByRole('button', { name: "I'm Finished" })).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText(/remaining votes to finish/)).toBeNull();
  });

  it('takes back a participant’s own finished mark once the facilitator asks for every vote', async () => {
    renderSession(createRetro({ finishedUsers: ['alice', 'bob'] }, { mustCastAllVotes: true }), alice);
    await waitFor(async () => expect((await lastPersisted())?.finishedUsers).toEqual(['bob']));
    expect(await screen.findByText('Place your 2 remaining votes to finish')).toBeTruthy();
  });

  it('says why in French too', async () => {
    renderSession(createRetro({}, { mustCastAllVotes: true }), alice, 'fr');
    expect(await screen.findByText('Placez vos 2 votes restants pour terminer')).toBeTruthy();
  });
});

describe('resetting everyone’s votes', () => {
  it('asks first, then takes back every vote and finished mark in one write', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({ finishedUsers: ['bob'], autoFinishedUsers: ['bob'] }));
    const trigger = await screen.findByRole('button', { name: 'Reset votes' });

    await user.click(trigger);
    const dialog = within(await screen.findByRole('dialog', { name: 'Reset everyone’s votes?' }));
    expect(dialog.getByText('This takes back 3 votes.')).toBeTruthy();
    expect(dialog.getByText(/Nobody is marked finished any more\./)).toBeTruthy();
    // The safe choice has the focus.
    await waitFor(() => expect(document.activeElement).toBe(dialog.getByRole('button', { name: 'Keep the votes' })));

    const before = (await persisted()).length;
    await user.click(dialog.getByRole('button', { name: 'Reset the votes' }));
    const writes = (await persisted()).slice(before);
    expect(writes).toHaveLength(1);
    expect(writes[0].tickets.map((t) => t.votes)).toEqual([[], [], []]);
    expect(writes[0].finishedUsers).toEqual([]);
    expect(writes[0].autoFinishedUsers).toEqual([]);
    expect(writes[0].voteRound).toBe(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset votes' })));
  });

  it('changes nothing when the facilitator keeps the votes, or presses Escape', async () => {
    const user = userEvent.setup();
    renderSession(createRetro());
    await user.click(await screen.findByRole('button', { name: 'Reset votes' }));
    const before = (await persisted()).length;
    await user.click(screen.getByRole('button', { name: 'Keep the votes' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Reset votes' }));
    await screen.findByRole('dialog', { name: 'Reset everyone’s votes?' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await persisted()).length).toBe(before);
  });

  it('is the facilitator’s alone', async () => {
    renderSession(createRetro(), alice);
    await screen.findByRole('button', { name: "I'm Finished" });
    expect(screen.queryByRole('button', { name: 'Reset votes' })).toBeNull();
  });

  it('is in the open board’s settings too, where no one is finished', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({ phase: 'OPEN_BOARD' }));
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const settings = within(await screen.findByRole('dialog', { name: 'Board settings' }));
    await user.click(settings.getByRole('button', { name: 'Reset votes' }));
    const confirm = within(await screen.findByRole('dialog', { name: 'Reset everyone’s votes?' }));
    expect(confirm.queryByText(/marked finished/)).toBeNull();
    await user.click(confirm.getByRole('button', { name: 'Reset the votes' }));
    expect((await lastPersisted())?.tickets.every((t) => t.votes.length === 0)).toBe(true);
    // The board's settings are still open, with the focus back on the command.
    expect(screen.getByRole('dialog', { name: 'Board settings' })).toBeTruthy();
  });
});

describe('searching a guided board', () => {
  it('filters the Vote board by what the cards say, says how many it finds, and Escape clears it', async () => {
    const user = userEvent.setup();
    renderSession(createRetro(), alice);
    const search = await screen.findByRole('searchbox', { name: 'Search the cards' });
    await user.type(search, 'MEETINGS');
    expect(cardTexts()).toEqual(['t-c']);
    expect(screen.getByText('1 result')).toBeTruthy();

    await user.keyboard('{Escape}');
    expect((search as HTMLInputElement).value).toBe('');
    expect(cardTexts().sort()).toEqual(['t-a', 't-b', 't-c']);
  });

  it('never finds in Brainstorm a card its reader cannot read', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({ phase: 'BRAINSTORM' }, { revealBrainstorm: false }), alice);
    await user.type(await screen.findByRole('searchbox', { name: 'Search the cards' }), 'rollbacks');
    expect(screen.getByText('0 results')).toBeTruthy();
    expect(cardTexts()).toEqual([]);
  });

  it('finds a group in the Group phase by its title, and shows it whole', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({
      phase: 'GROUP',
      tickets: [
        { id: 't-a', colId: 'good', text: 'Flaky deploys', authorId: 'alice', groupId: 'g1', votes: [] },
        { id: 't-b', colId: 'good', text: 'Slow rollbacks', authorId: 'bob', groupId: 'g1', votes: [] },
        { id: 't-c', colId: 'bad', text: 'Too many meetings', authorId: 'alice', groupId: null, votes: [] },
      ],
      groups: [{ id: 'g1', title: 'Delivery', colId: 'good', votes: [], anchorTicketId: 't-a' }],
    }), alice);
    await user.type(await screen.findByRole('searchbox', { name: 'Search the cards' }), 'delivery');
    expect(screen.getByText('1 result')).toBeTruthy();
    expect(cardTexts().sort()).toEqual(['t-a', 't-b']);
  });

  it('keeps in view a card its reader writes during the search, until the search changes', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({ phase: 'BRAINSTORM' }), alice);
    const search = await screen.findByRole('searchbox', { name: 'Search the cards' });
    await user.type(search, 'meetings');
    const [field] = screen.getAllByPlaceholderText('Add an idea...');
    await user.type(field, 'Coffee breaks{Enter}');
    expect(screen.getByText('Coffee breaks')).toBeTruthy();
    expect(screen.getByText('1 result')).toBeTruthy();

    await user.type(search, 'x');
    expect(screen.queryByText('Coffee breaks')).toBeNull();
  });

  it('keeps in view the card picked up to move in Brainstorm, with its own control, whatever the search finds', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({ phase: 'BRAINSTORM' }), alice);
    await user.click(await screen.findByRole('button', { name: 'Move the card Flaky deploys to another column.' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search the cards' }), 'meetings');

    expect(cardTexts().sort()).toEqual(['t-a', 't-c']);
    expect(screen.getByRole('button', { name: 'Selected to move: Flaky deploys. Activate or press Escape to cancel.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move here: move the selected card to To improve.' })).toBeTruthy();
    expect(screen.getByText('1 result')).toBeTruthy();
  });

  it('starts every phase with no search: the facilitator moves the room on to the whole board', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({ phase: 'BRAINSTORM', _rev: 5 }), alice);
    await user.type(await screen.findByRole('searchbox', { name: 'Search the cards' }), 'meetings');
    expect(cardTexts()).toEqual(['t-c']);

    act(() => sessionUpdateListener?.(createRetro({ phase: 'GROUP', _rev: 6 })));
    await waitFor(() => expect((screen.getByRole('searchbox', { name: 'Search the cards' }) as HTMLInputElement).value).toBe(''));
    expect(cardTexts().sort()).toEqual(['t-a', 't-b', 't-c']);
  });

  it('writes nothing', async () => {
    const user = userEvent.setup();
    renderSession(createRetro(), alice);
    const search = await screen.findByRole('searchbox', { name: 'Search the cards' });
    await waitFor(async () => expect((await persisted()).length).toBeGreaterThan(0));
    const before = (await persisted()).length;
    await user.type(search, 'flaky');
    expect((await persisted()).length).toBe(before);
  });
});

describe('the topic Discuss opens on', () => {
  it('is the first topic the facilitator’s choice takes up', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({}, { discussScope: 'top', discussTopCount: 1 }));
    await user.click(await screen.findByRole('button', { name: 'Next Phase' }));
    await waitFor(async () => expect((await lastPersisted())?.phase).toBe('DISCUSS'));
    expect((await lastPersisted())?.discussionFocusId).toBe('t-b');
  });

  it('is none when the choice sets every topic aside', async () => {
    const user = userEvent.setup();
    renderSession(createRetro({
      tickets: [{ id: 't-c', colId: 'bad', text: 'Too many meetings', authorId: 'alice', groupId: null, votes: [] }],
      discussionFocusId: 't-old',
    }, { discussScope: 'voted' }));
    await user.click(await screen.findByRole('button', { name: 'Next Phase' }));
    await waitFor(async () => expect((await lastPersisted())?.phase).toBe('DISCUSS'));
    expect((await lastPersisted())?.discussionFocusId).toBeNull();
  });
});
