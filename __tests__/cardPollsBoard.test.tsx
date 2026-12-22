import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Session from '../components/Session';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';
import type { RetroSession, SessionPoll, Team, User } from '../types';

/**
 * The polls asked from a card, on the retrospective's own cards
 * (docs/agents/session-tools.md, *Tools from a card*): drawn under a card's
 * words wherever its foot row is drawn (Brainstorm, Group, a grouped card,
 * Vote and the open board), never on a card its viewer cannot read nor on the
 * one being edited; on a Discuss topic, its card's or its group's, and on each
 * small card of a group its own. Answering there never picks up, drags or
 * focuses the card, and the answer is the screen's own change: the
 * own-change ledger keeps it through a state that healed it away.
 */

let sessionUpdateListener: ((session: RetroSession) => void) | null = null;

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    getSessionToken: vi.fn(() => null),
    getAuthenticatedPassword: vi.fn(() => null),
    toggleGlobalAction: vi.fn(),
    updateGlobalAction: vi.fn(),
    writeAgreements: vi.fn(),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(),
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

const facilitator: User = { id: 'fac', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'alice', name: 'Alice', color: 'bg-rose-500', role: 'participant' };
const bruno: User = { id: 'bruno', name: 'Bruno', color: 'bg-cyan-500', role: 'participant' };

const poll = (id: string, question: string, place: { ticketId: string } | { groupId: string }): SessionPoll => ({
  id,
  authorId: 'bruno',
  question,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...place,
});

// Alice's card, alone; Bruno's two, grouped as "Tooling". A poll on Alice's
// card asks its own words; one on the group asks its title; one on Bruno's
// first card asks something else.
const retro = (phase: RetroSession['phase'], overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-21',
  status: 'IN_PROGRESS',
  phase,
  participants: [facilitator, alice, bruno],
  icebreakerQuestion: '',
  columns: [{ id: 'start', title: 'Start', color: 'bg-emerald-50', border: 'border-emerald-400', icon: 'play_arrow', text: 'text-emerald-700', ring: 'focus:ring-emerald-200' }],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: false,
    timerSeconds: 300,
    timerRunning: false,
    timerInitial: 300,
  },
  tickets: [
    { id: 't-a', colId: 'start', text: 'Pair more often', authorId: 'alice', groupId: null, votes: ['fac', 'alice', 'bruno'] },
    { id: 't-b', colId: 'start', text: 'Flaky pipeline', authorId: 'bruno', groupId: 'g-1', votes: [] },
    { id: 't-c', colId: 'start', text: 'Slow builds', authorId: 'bruno', groupId: 'g-1', votes: [] },
  ],
  groups: [{ id: 'g-1', title: 'Tooling', colId: 'start', votes: ['fac', 'alice'] }],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  polls: [
    poll('p-a', 'Pair more often', { ticketId: 't-a' }),
    poll('p-b', 'Pin the versions?', { ticketId: 't-b' }),
    poll('p-g', 'Tooling', { groupId: 'g-1' }),
  ],
  _rev: 1,
  ...overrides,
} as RetroSession);

const show = (user: User, session: RetroSession) => {
  const team: Team = {
    id: 'team-1',
    name: 'Team',
    passwordHash: 'hash',
    members: [facilitator, alice, bruno],
    customTemplates: [],
    retrospectives: [session],
    globalActions: [],
  };
  vi.mocked(dataService.getTeam).mockReturnValue(team);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue(session.id);
  return render(<Session team={team} sessionId={session.id} currentUser={user} onExit={vi.fn()} />);
};
const deliver = (session: RetroSession) => act(() => { sessionUpdateListener?.(JSON.parse(JSON.stringify(session))); });
const writes = () => vi.mocked(syncService.updateSession).mock.calls.map(([blob]) => blob as unknown as RetroSession);
const answersOf = (session: RetroSession | undefined, pollId: string) => session?.polls?.find((entry) => entry.id === pollId)?.answers;

const cardById = (id: string) => {
  const element = document.querySelector<HTMLElement>(`[data-ticket-id="${id}"]`);
  if (!element) throw new Error(`no card ${id}`);
  return element;
};
const groupById = (id: string) => {
  const element = document.querySelector<HTMLElement>(`[data-group-id="${id}"]`);
  if (!element) throw new Error(`no group ${id}`);
  return element;
};
const topic = (id: string) => {
  const element = document.querySelector<HTMLElement>(`[data-topic-id="${id}"]`);
  if (!element) throw new Error(`no topic ${id}`);
  return element;
};
const answerGroup = (within_: HTMLElement, question: string) => within(within_).getByRole('group', { name: `Your answer to “${question}”` });
const pollFrame = (within_: HTMLElement, question: string) => answerGroup(within_, question).closest<HTMLElement>('[data-poll-id]')!;
const radio = (within_: HTMLElement, question: string, name: string) => within(answerGroup(within_, question)).getByRole('radio', { name });
// The words of an answer's row: a tap or a press lands there, not on the radio.
const rowWords = (within_: HTMLElement, question: string, name: string) => within(radio(within_, question, name).closest('label')!).getByText(name);

const touch = (x: number, y: number) => ({ touches: [{ clientX: x, clientY: y }] });
const tap = (element: HTMLElement) => {
  fireEvent.touchStart(element, touch(50, 50));
  return fireEvent.touchEnd(element, touch(50, 50));
};
const dataTransfer = () => ({ effectAllowed: 'none', setDragImage: vi.fn(), setData: vi.fn(), getData: vi.fn(() => ''), types: [] });
// What the board holds: a card or a group picked up to group or to move.
const held = () => screen.queryAllByRole('button', { name: /^Selected (for grouping|to move)/ });
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

beforeEach(() => {
  vi.clearAllMocks();
  sessionUpdateListener = null;
  vi.mocked(syncService.getResendDelayMs).mockReturnValue(0);
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});

// A drag leaves a clone of the card on the page until the next frame
// (Session.tsx → setOpaqueDragImage): every test waits it out.
afterEach(() => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))));

describe('a poll on a card of the board', () => {
  it.each(['BRAINSTORM', 'GROUP', 'VOTE', 'OPEN_BOARD'] as const)('is drawn under the card’s words, a grouped card’s too: %s', (phase) => {
    show(alice, retro(phase));
    const card = cardById('t-a');
    const frame = pollFrame(card, 'Pair more often');
    // Under its words, above its foot row.
    const words = within(card).getByText('Pair more often', { selector: 'div' });
    expect(words.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(frame.compareDocumentPosition(within(card).getByRole('button', { name: 'Card tools' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The card's words are not written again; the other card's question is.
    expect(within(frame).queryByText('Pair more often')).toBeNull();
    expect(within(pollFrame(cardById('t-b'), 'Pin the versions?')).getByText('Pin the versions?')).toBeInTheDocument();
    // A group's poll is its Discuss topic's: never on the board's group.
    expect(within(groupById('g-1')).queryByRole('group', { name: 'Your answer to “Tooling”' })).toBeNull();
  });

  it('is not drawn on a card its viewer cannot read', () => {
    show(alice, retro('BRAINSTORM', { settings: { ...retro('BRAINSTORM').settings, revealBrainstorm: false } }));
    expect(answerGroup(cardById('t-a'), 'Pair more often')).toBeInTheDocument();
    expect(within(cardById('t-b')).queryByRole('group')).toBeNull();
  });

  it('is not drawn on the card being edited, and comes back once it is not', () => {
    show(alice, retro('BRAINSTORM'));
    fireEvent.click(within(cardById('t-a')).getByRole('button', { name: 'Edit ticket' }));
    const field = within(cardById('t-a')).getByRole('textbox', { name: /./ });
    expect(within(cardById('t-a')).queryByRole('group')).toBeNull();
    fireEvent.blur(field);
    expect(answerGroup(cardById('t-a'), 'Pair more often')).toBeInTheDocument();
  });

  it.each(['GROUP', 'OPEN_BOARD'] as const)('takes a tap on an answer as the answer, and picks nothing up: %s', async (phase) => {
    show(alice, retro(phase));
    // Left to the answer: the browser clicks it, as it clicks a button.
    expect(tap(rowWords(cardById('t-a'), 'Pair more often', 'Yes'))).toBe(true);
    fireEvent.click(rowWords(cardById('t-a'), 'Pair more often', 'Yes'));
    await settle();
    expect(answersOf(writes().at(-1), 'p-a')).toEqual({ alice: 'yes' });
    expect(radio(cardById('t-a'), 'Pair more often', 'Yes')).toBeChecked();
    expect(held()).toHaveLength(0);
    // A grouped card's answer neither.
    expect(tap(rowWords(cardById('t-b'), 'Pin the versions?', 'No'))).toBe(true);
    await settle();
    expect(held()).toHaveLength(0);
    // The words of the card itself are still the card's.
    expect(tap(within(cardById('t-a')).getByText('Pair more often', { selector: 'div' }))).toBe(false);
    await waitFor(() => expect(held()).toHaveLength(1));
  });

  it('takes a tap on a grouped card’s answer in Brainstorm, and moves no group', async () => {
    show(bruno, retro('BRAINSTORM'));
    expect(tap(rowWords(cardById('t-b'), 'Pin the versions?', 'Yes'))).toBe(true);
    await settle();
    expect(held()).toHaveLength(0);
    // Its title's words still pick the group up.
    expect(tap(within(groupById('g-1')).getByText('Slow builds', { selector: 'div' }))).toBe(false);
    await waitFor(() => expect(held()).toHaveLength(1));
  });

  it.each(['GROUP', 'BRAINSTORM', 'OPEN_BOARD'] as const)('moves nothing for a drag that starts on an answer: %s', async (phase) => {
    show(alice, retro(phase));
    const words = rowWords(cardById('t-a'), 'Pair more often', 'Yes');
    fireEvent.mouseDown(words);
    expect(fireEvent.dragStart(cardById('t-a'), { dataTransfer: dataTransfer() })).toBe(false);
    fireEvent.mouseUp(words);
    await settle();
    expect(held()).toHaveLength(0);
    // Pressed on its words, the card is dragged as before.
    const cardWords = within(cardById('t-a')).getByText('Pair more often', { selector: 'div' });
    fireEvent.mouseDown(cardWords);
    expect(fireEvent.dragStart(cardById('t-a'), { dataTransfer: dataTransfer() })).toBe(true);
    fireEvent.dragEnd(cardById('t-a'));
    fireEvent.mouseUp(cardWords);
  });

  it('moves no group for a drag that starts on a grouped card’s answer in Brainstorm', async () => {
    show(bruno, retro('BRAINSTORM'));
    const words = rowWords(cardById('t-b'), 'Pin the versions?', 'Yes');
    fireEvent.mouseDown(words);
    expect(fireEvent.dragStart(groupById('g-1'), { dataTransfer: dataTransfer() })).toBe(false);
    fireEvent.mouseUp(words);
    await settle();
    expect(held()).toHaveLength(0);
  });

  it('keeps an answer given on a card through a state that healed it away (the own-change ledger)', async () => {
    show(alice, retro('GROUP'));
    deliver(retro('GROUP', { _rev: 2 }));
    fireEvent.click(radio(cardById('t-a'), 'Pair more often', 'No'));
    expect(answersOf(writes().at(-1), 'p-a')).toEqual({ alice: 'no' });
    const before = writes().length;
    // The server's next state lost the race: it holds no answer of Alice's.
    deliver(retro('GROUP', { _rev: 3 }));
    expect(radio(cardById('t-a'), 'Pair more often', 'No')).toBeChecked();
    await waitFor(() => expect(writes().length).toBeGreaterThan(before));
    expect(answersOf(writes().at(-1), 'p-a')).toEqual({ alice: 'no' });
  });
});

describe('a poll on a Discuss topic', () => {
  it('shows its card’s polls on a card’s topic, its group’s on a group’s, and on each card of the group its own', () => {
    show(alice, retro('DISCUSS'));
    const cardTopic = topic('t-a');
    expect(answerGroup(cardTopic, 'Pair more often')).toBeInTheDocument();
    expect(within(pollFrame(cardTopic, 'Pair more often')).queryByText('Pair more often')).toBeNull();

    const groupTopic = topic('g-1');
    const groupPoll = pollFrame(groupTopic, 'Tooling');
    // The group's own, its title not written again; not inside a card of it.
    expect(within(groupPoll).queryByText('Tooling')).toBeNull();
    expect(groupPoll.closest('li')).toBeNull();
    const cards = within(groupTopic).getByRole('list', { name: /./ });
    const flaky = within(cards).getByText('Flaky pipeline').closest('li')!;
    expect(answerGroup(flaky, 'Pin the versions?')).toBeInTheDocument();
    const slow = within(cards).getByText('Slow builds').closest('li')!;
    expect(within(slow).queryByRole('group')).toBeNull();
    // Each topic its own: no other topic's poll.
    expect(within(cardTopic).queryByRole('group', { name: 'Your answer to “Tooling”' })).toBeNull();
  });

  // The facilitator's focus button is stretched over the topic's header
  // (`after:absolute after:inset-0`), and the polls lie in that header: each
  // must be lifted above it, `relative` and `z-10` both. A z-index lifts only
  // a positioned box: with `z-10` alone, the poll's rows (positioned
  // themselves) still took a press, while its title and its button lay under
  // the stretched button, whose press brought the topic into focus instead.
  // jsdom does no hit testing, so the classes are what this suite can hold;
  // e2e/kudos-polls.spec.ts presses a topic's poll and a small card's in a
  // browser, which refuses a press on a control something covers.
  it('lifts every poll of a topic above the facilitator’s focus button, the topic’s and each small card’s', () => {
    show(facilitator, retro('DISCUSS'));
    const lifted = [...document.querySelectorAll<HTMLElement>('[data-topic-id] [data-card-polls]')];
    // Alice's card's topic, the group's topic and Bruno's first card in it.
    expect(lifted).toHaveLength(3);
    expect(lifted).toContain(pollFrame(topic('t-a'), 'Pair more often').closest('[data-card-polls]'));
    expect(lifted).toContain(pollFrame(topic('g-1'), 'Tooling').closest('[data-card-polls]'));
    expect(lifted).toContain(pollFrame(topic('g-1'), 'Pin the versions?').closest('[data-card-polls]'));
    for (const polls of lifted) expect(polls.className.split(/\s+/)).toEqual(expect.arrayContaining(['relative', 'z-10']));
  });

  // What jsdom can say of a press there: an answer given on a topic is
  // written, and nothing around the poll brings the topic into focus (no
  // handler of the header or the topic takes the click on its way up). Not
  // that the poll lies above the focus button: the click goes to the radio
  // whatever covers it (above).
  it('takes an answer given on a topic, and nothing around the poll brings the topic into focus', () => {
    show(facilitator, retro('DISCUSS'));
    const focus = within(topic('t-a')).getByRole('button', { name: 'Pair more often', expanded: false });
    fireEvent.click(radio(topic('t-a'), 'Pair more often', 'Yes'));
    expect(answersOf(writes().at(-1), 'p-a')).toEqual({ fac: 'yes' });
    expect(focus).toHaveAttribute('aria-expanded', 'false');
  });
});
