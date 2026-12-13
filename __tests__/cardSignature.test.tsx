import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import React from 'react';
import Session from '../components/Session';
import { Column, RetroSession, Team, User } from '../types';
import { effectivePair } from './helpers/tailwindTheme';
import { contrastRatio, rgbToHex } from '../utils/colorUtils';
import { cardTones } from '../utils/cardTones';

/**
 * A card signs itself: its author's avatar, then their name written out, at the
 * end of its foot row (Session.tsx → renderTicketCard). The name used to live
 * on the avatar alone, for a screen reader: a sighted reader had to find the
 * picture again in the participants panel to learn who wrote the card. Where
 * the avatar was drawn before (Brainstorm, Group, Vote, the open board), never
 * in an anonymous session, never on a card hidden from its reader, and not in
 * Discuss, which drew no author before either (the owner's choice).
 */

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

const facilitator: User = { id: 'fac', name: 'Fiona Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'alice', name: 'Alice Martin', color: 'bg-rose-500', role: 'participant' };
const bob: User = { id: 'bob', name: 'Bob Keller', color: 'bg-emerald-500', role: 'participant' };

const column = (id: string, title: string, customColor?: string): Column => ({
  id,
  title,
  color: 'bg-slate-50',
  border: 'border-slate-400',
  icon: 'pending',
  text: 'text-slate-700',
  ring: 'focus:ring-slate-200',
  ...(customColor ? { customColor } : {}),
});

// A column with no hue at all: its cards are white.
const hueless = (id: string, title: string): Column => ({ ...column(id, title), color: '', border: '', text: '', ring: '' });

const createSession = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'session-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-13',
  status: 'IN_PROGRESS',
  phase: 'GROUP',
  participants: [facilitator, alice, bob],
  icebreakerQuestion: '',
  columns: [column('well', 'Went well'), column('better', 'To improve')],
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
    { id: 't-a', colId: 'well', text: 'Flaky deploys', authorId: 'alice', groupId: null, votes: [] },
    { id: 't-b', colId: 'better', text: 'Slow rollbacks', authorId: 'bob', groupId: null, votes: [] },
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

const renderSession = (session: RetroSession, user: User = facilitator) =>
  render(<Session team={createTeam(session)} sessionId={session.id} currentUser={user} onExit={() => {}} />);

const cardById = (id: string) => {
  const el = document.querySelector<HTMLElement>(`[data-ticket-id="${id}"]`);
  if (!el) throw new Error(`no card ${id}`);
  return el;
};

// What an inline style paints, as a hex.
const cssHex = (value: string): string | null => {
  const channels = value.match(/\d+/g);
  if (!channels) return null;
  const [r, g, b] = channels.map(Number);
  return rgbToHex(r, g, b);
};

const signatureOf = (card: HTMLElement) => within(card).getByTestId('ticket-signature');
const nameIn = (signature: HTMLElement, name: string) => within(signature).getByText(name);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});

describe('a card signs itself with its author’s avatar and name', () => {
  it('writes the author’s name beside their avatar, at the end of the card’s foot row (Group)', async () => {
    renderSession(createSession());
    await screen.findByText('Flaky deploys');

    for (const [id, author] of [['t-a', alice], ['t-b', bob]] as const) {
      const card = cardById(id);
      const signature = signatureOf(card);
      const name = nameIn(signature, author.name);
      // Cut short on a narrow card, read whole on hover and by a screen reader.
      expect(name.className.split(/\s+/)).toEqual(expect.arrayContaining(['truncate', 'min-w-0']));
      expect(name).toHaveAttribute('title', author.name);
      // The picture is decoration now: the name is written beside it.
      expect(within(card).queryByRole('img', { name: author.name })).toBeNull();
      const initials = within(signature).getByText(author.name.substring(0, 2).toUpperCase());
      expect(initials).toHaveAttribute('aria-hidden', 'true');
      // The card's only avatar, in its foot row with the reactions, pushed to
      // its end: the corner it took above the words is theirs again.
      expect(within(card).getAllByText(author.name.substring(0, 2).toUpperCase())).toEqual([initials]);
      const row = within(card).getByTestId('add-reaction-btn').closest('.flex-wrap') as HTMLElement;
      expect(row).toContainElement(signature);
      expect(row.lastElementChild).toContainElement(signature);
      expect((row.lastElementChild as HTMLElement).className.split(/\s+/)).toContain('ml-auto');
      const words = card.querySelector('.whitespace-pre-wrap') as HTMLElement;
      expect(words.className.split(/\s+/).filter((token) => /^pr-/.test(token))).toEqual([]);
    }
  });

  it('keeps the Vote phase’s pill at the end of the row, the signature just before it', async () => {
    renderSession(createSession({ phase: 'VOTE' }));
    await screen.findByText('Flaky deploys');
    const card = cardById('t-a');
    const signature = signatureOf(card);
    const pill = within(card).getByTestId('guided-vote-control');
    const row = within(card).getByTestId('add-reaction-btn').closest('.flex-wrap') as HTMLElement;
    // One group closes the row: the signature, then the pill, so the pills of
    // a column stay lined up on its right edge whatever the names' lengths.
    const trailing = row.lastElementChild as HTMLElement;
    expect(trailing.className.split(/\s+/)).toContain('ml-auto');
    expect(trailing).toContainElement(signature);
    expect(trailing).toContainElement(pill);
    expect(signature.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(row).getAllByText('Alice Martin')).toHaveLength(1);
  });

  it('keeps the pill at the end of the row in an anonymous session, with no signature', async () => {
    renderSession(createSession({ phase: 'VOTE', settings: { ...createSession().settings, isAnonymous: true } }));
    await screen.findByText('Flaky deploys');
    const card = cardById('t-a');
    const row = within(card).getByTestId('add-reaction-btn').closest('.flex-wrap') as HTMLElement;
    const trailing = row.lastElementChild as HTMLElement;
    expect(trailing.className.split(/\s+/)).toContain('ml-auto');
    expect(trailing).toContainElement(within(card).getByTestId('guided-vote-control'));
    expect(within(card).queryByTestId('ticket-signature')).toBeNull();
  });

  it('names nobody in an anonymous session', async () => {
    renderSession(createSession({ settings: { ...createSession().settings, isAnonymous: true } }));
    await screen.findByText('Flaky deploys');
    expect(screen.queryAllByTestId('ticket-signature')).toEqual([]);
    for (const id of ['t-a', 't-b']) {
      expect(cardById(id).textContent).not.toContain('Alice Martin');
      expect(cardById(id).textContent).not.toContain('Bob Keller');
    }
  });

  it('signs a card its reader can read, never one hidden from them (Brainstorm)', async () => {
    renderSession(createSession({ phase: 'BRAINSTORM', settings: { ...createSession().settings, revealBrainstorm: false } }), bob);
    await screen.findByText('Slow rollbacks');
    // Bob's own card, signed with his name.
    nameIn(signatureOf(cardById('t-b')), 'Bob Keller');
    // Alice's, hidden from Bob: neither her words nor her name.
    expect(within(cardById('t-a')).queryByTestId('ticket-signature')).toBeNull();
    expect(cardById('t-a').textContent).not.toContain('Alice Martin');
  });

  it('signs the cards of an open board too', async () => {
    renderSession(createSession({ phase: 'OPEN_BOARD' }));
    await screen.findByText('Flaky deploys');
    nameIn(signatureOf(cardById('t-a')), 'Alice Martin');
    nameIn(signatureOf(cardById('t-b')), 'Bob Keller');
  });

  it('draws no author in Discuss, as before', async () => {
    renderSession(createSession({ phase: 'DISCUSS' }));
    const topics = await screen.findAllByText('Flaky deploys');
    expect(topics.length).toBeGreaterThan(0);
    expect(screen.queryAllByTestId('ticket-signature')).toEqual([]);
    for (const topic of document.querySelectorAll<HTMLElement>('[data-topic-id]')) {
      expect(topic.textContent).not.toContain('Alice Martin');
      expect(topic.textContent).not.toContain('Bob Keller');
    }
  });

  // The name is small text (12px, semibold): 4.5:1, measured as painted. On a
  // tinted card it takes the hue's ink, inline, as the card's controls do; a
  // class beside it would win or lose by stylesheet order.
  it.each([
    ['#475569'], ['#D97706'], ['#059669'], ['#64748B'], ['#E11D48'], ['#2563EB'],
    ['#10B981'], ['#F59E0B'], ['#84CC16'], ['#06B6D4'],
  ])('writes the name at 4.5:1 on a card of a %s column', async (customColor) => {
    renderSession(createSession({ columns: [column('well', 'Went well', customColor), column('better', 'To improve')] }));
    await screen.findByText('Flaky deploys');
    const card = cardById('t-a');
    const bg = cssHex(card.style.backgroundColor)!;
    expect(bg).toBe(cardTones(customColor)!.tint);
    const name = nameIn(signatureOf(card), 'Alice Martin');
    const ink = cssHex(name.style.color);
    expect(ink).toBe(cardTones(customColor)!.ink);
    expect(name.className.split(/\s+/).filter((token) => /^text-(?!xs$)/.test(token))).toEqual([]);
    expect(contrastRatio(ink!, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('writes the name at 4.5:1 on a white card, in the look’s own classes', async () => {
    renderSession(createSession({ columns: [hueless('well', 'Went well'), hueless('better', 'To improve')] }));
    await screen.findByText('Flaky deploys');
    const card = cardById('t-a');
    expect(card.style.backgroundColor).toBe('');
    const name = nameIn(signatureOf(card), 'Alice Martin');
    expect(name.style.color).toBe('');
    expect(effectivePair(name).ratio).toBeGreaterThanOrEqual(4.5);
  });
});
