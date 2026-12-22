import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Session from '../components/Session';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';
import type { RetroSession, SessionKudos, SessionPoll, Team, User } from '../types';
import { QUIET_AFTER_LIVE_MS } from '../utils/sessionMotion';

/**
 * A poll asked, or kudos given, where a card is written
 * (docs/agents/session-tools.md, *Written with the card*): under a column's
 * field, "Poll" lists the answers a poll can offer and "Kudos" the six kinds
 * and the people; one press chooses, the words are typed in the same field,
 * and one write adds the card with what it carries. The card on the board
 * draws its poll or its kudos, its author edits their own words only, and
 * deleting it takes away what it carries.
 */

let sessionUpdateListener: ((session: RetroSession) => void) | null = null;
let connectionListener: ((connected: boolean) => void) | null = null;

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
    onConnectionChange: vi.fn((listener: (connected: boolean) => void) => {
      connectionListener = listener;
      return () => {};
    }),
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
const zoe: User = { id: 'zoe', name: 'Zoé', color: 'bg-amber-500', role: 'participant' };

const kudos = (overrides: Partial<SessionKudos> = {}): SessionKudos => ({
  id: 'k-1', kind: 'greatJob', fromId: 'alice', toId: 'bruno', createdAt: 1, ticketId: 't-k', ...overrides,
});
const poll = (overrides: Partial<SessionPoll> = {}): SessionPoll => ({
  id: 'p-1', authorId: 'alice', question: 'Shall we pair?', preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }], createdAt: 1, revealed: true, ticketId: 't-p', ...overrides,
});
const card = (id: string, text: string, authorId = 'alice') => ({ id, colId: 'start', text, authorId, groupId: null, votes: [] });

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-12-21',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  participants: [facilitator, alice, bruno],
  icebreakerQuestion: '',
  columns: [{ id: 'start', title: 'Start', color: 'bg-emerald-50', border: 'border-emerald-400', icon: 'play_arrow', text: 'text-emerald-700', ring: 'focus:ring-emerald-200' }],
  settings: {
    isAnonymous: false, maxVotes: 5, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false,
    revealRoti: false, timerSeconds: 300, timerRunning: false, timerInitial: 300,
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  _rev: 1,
  ...overrides,
} as RetroSession);

const show = (user: User, session: RetroSession, teamChange: Partial<Team> = {}) => {
  const team: Team = {
    id: 'team-1',
    name: 'Team',
    passwordHash: 'hash',
    members: [facilitator, alice, bruno, zoe],
    customTemplates: [],
    retrospectives: [session],
    globalActions: [],
    ...teamChange,
  };
  vi.mocked(dataService.getTeam).mockReturnValue(team);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue(session.id);
  render(<Session team={team} sessionId={session.id} currentUser={user} onExit={vi.fn()} />);
  // The write that enters the session is no part of what is tested.
  vi.mocked(syncService.updateSession).mockClear();
};
const deliver = (session: RetroSession) => act(() => { sessionUpdateListener?.(JSON.parse(JSON.stringify(session))); });
const writes = () => vi.mocked(syncService.updateSession).mock.calls.map(([blob]) => blob as unknown as RetroSession);
const written = () => writes().at(-1)!;

const composer = () => document.querySelector<HTMLElement>('[data-card-composer="start"]')!;
const field = () => composer().querySelector<HTMLTextAreaElement>('textarea[data-brainstorm-input]')!;
const type = (words: string) => fireEvent.input(field(), { target: { value: words } });
const enter = (element: HTMLElement = field()) => fireEvent.keyDown(element, { key: 'Enter' });
const pressed = (name: string | RegExp) => {
  fireEvent.click(within(composer()).getByRole('button', { name }));
};
const cardById = (id: string) => document.querySelector<HTMLElement>(`[data-ticket-id="${id}"]`)!;
// The side panel's button for a tool: its word, then its news.
const rail = (name: RegExp) => within(screen.getByTestId('session-rail')).getByRole('button', { name });
const alertText = () => within(composer()).queryByRole('alert')?.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionUpdateListener = null;
  connectionListener = null;
  vi.mocked(syncService.getResendDelayMs).mockReturnValue(0);
  vi.mocked(syncService.isConnected).mockReturnValue(true);
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});
afterEach(() => {
  vi.useRealTimers();
  return act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
});

describe('a poll asked as its card is written', () => {
  it('lists what a poll can offer, and one write adds the card with its poll', () => {
    show(alice, retro());
    const button = within(composer()).getByRole('button', { name: 'Poll' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');

    // Options of one's own first, then the ready-made answers, the first focused.
    const list = within(composer()).getByRole('group', { name: 'Answers' });
    const rows = within(list).getAllByRole('button');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Options of my own', 'Yes / No', 'Agree / Disagree', 'Strongly agree to strongly disagree', 'Very likely to very unlikely',
      'Very satisfied to very dissatisfied', 'T-shirt sizes, XS to XL', '0 to 5',
    ]);
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(rows[1]).toHaveFocus();

    // One press chooses: the list closes, the field asks for the question.
    fireEvent.click(rows[1]);
    expect(within(composer()).queryByRole('button', { name: 'Agree / Disagree' })).toBeNull();
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute('placeholder', 'Ask your question…');
    expect(within(within(composer()).getByRole('list', { name: 'Answers' })).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Yes', 'No']);
    expect(writes()).toHaveLength(0);

    type('  Shall we pair more?  ');
    enter();
    expect(writes()).toHaveLength(1);
    const [ticket] = written().tickets;
    expect(ticket).toMatchObject({ colId: 'start', text: 'Shall we pair more?', authorId: 'alice', groupId: null, votes: [] });
    expect(written().polls).toEqual([expect.objectContaining({
      authorId: 'alice', question: 'Shall we pair more?', preset: 'yesNo', revealed: true, ticketId: ticket.id,
      options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
    })]);

    // The field is ready for the next card, and the card draws its poll.
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute('placeholder', 'Add an idea...');
    expect(within(composer()).getByRole('button', { name: 'Poll' })).toBeInTheDocument();
    expect(within(cardById(ticket.id)).getByRole('group', { name: 'Your answer to “Shall we pair more?”' })).toBeInTheDocument();
  });

  it('keeps the words typed before, and asks them', () => {
    show(alice, retro());
    type('Shall we pair more?');
    pressed('Poll');
    pressed('0 to 5');
    expect(field()).toHaveValue('Shall we pair more?');
    pressed('Add the poll');
    expect(written().tickets[0].text).toBe('Shall we pair more?');
    expect(written().polls?.[0].options.map((option) => option.label)).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(field()).toHaveFocus();
  });

  it('asks for the question it lacks, and writes nothing', () => {
    show(alice, retro());
    pressed('Poll');
    pressed('Yes / No');
    enter();
    expect(alertText()).toBe('Write a question.');
    expect(writes()).toHaveLength(0);
    type('Why?');
    expect(alertText()).toBeUndefined();
    enter();
    expect(written().polls).toHaveLength(1);
  });

  it('takes options of one’s own, checked as the poll form checks them', () => {
    show(alice, retro());
    type('Which day?');
    pressed('Poll');
    pressed('Options of my own');
    const first = within(composer()).getByRole('textbox', { name: 'Option 1' });
    expect(first).toHaveFocus();
    // Enter held down since the choice is no attempt to add.
    fireEvent.keyDown(first, { key: 'Enter', repeat: true });
    expect(alertText()).toBeUndefined();
    pressed('Add the poll');
    expect(alertText()).toBe('Give at least two options.');
    fireEvent.change(first, { target: { value: 'Monday' } });
    expect(alertText()).toBeUndefined();
    const second = within(composer()).getByRole('textbox', { name: 'Option 2' });
    fireEvent.change(second, { target: { value: 'monday ' } });
    enter(second);
    expect(alertText()).toBe('Two options say the same thing.');
    fireEvent.change(second, { target: { value: 'Friday' } });
    enter(second);
    expect(written().polls?.[0]).toMatchObject({ preset: 'custom', question: 'Which day?' });
    expect(written().polls?.[0].options.map((option) => option.label)).toEqual(['Monday', 'Friday']);
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
  });

  it('is removed without losing the words', () => {
    show(alice, retro());
    pressed('Poll');
    pressed('Yes / No');
    type('Only an idea');
    pressed('Remove the poll');
    expect(field()).toHaveValue('Only an idea');
    expect(field()).toHaveFocus();
    enter();
    expect(written().tickets[0].text).toBe('Only an idea');
    expect(written().polls).toBeUndefined();
  });

  it('says so once the session holds as many polls as it can, and keeps the words', () => {
    show(alice, retro({ polls: Array.from({ length: 20 }, (_, index) => poll({ id: `p-${index}`, ticketId: undefined })) }));
    pressed('Poll');
    pressed('Yes / No');
    type('One more?');
    enter();
    expect(alertText()).toBe('This session holds 20 polls, the most it can.');
    expect(field()).toHaveValue('One more?');
    expect(writes()).toHaveLength(0);
  });

  it('writes a preset in the session’s language, whatever the reader’s', () => {
    show(alice, retro({ templateLanguage: 'fr' }));
    pressed('Poll');
    pressed('Yes / No');
    const answers = within(within(composer()).getByRole('list', { name: 'Answers' })).getAllByRole('listitem');
    expect(answers.map((answer) => [answer.lang, answer.textContent])).toEqual([['fr', 'Oui'], ['fr', 'Non']]);
    type('On continue ?');
    enter();
    expect(written().polls?.[0].options.map((option) => option.label)).toEqual(['Oui', 'Non']);
  });

  it('waits for its author’s answer in their side panel, its results no news to them', () => {
    show(alice, retro());
    pressed('Poll');
    pressed('Yes / No');
    type('Shall we pair?');
    enter();
    expect(rail(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    fireEvent.click(within(cardById(written().tickets[0].id)).getByRole('radio', { name: 'Yes' }));
    expect(rail(/^Polls/)).toHaveAccessibleName('Polls');
  });
});

describe('kudos given as a card', () => {
  const chooseBruno = () => {
    pressed('Kudos');
    fireEvent.click(within(composer()).getByRole('radio', { name: 'Great job' }));
    pressed('Bruno');
  };

  it('offers the six kinds and the people, and adds the card with no message', () => {
    show(alice, retro());
    pressed('Kudos');
    const panel = within(within(composer()).getByRole('group', { name: 'Kudos' }));
    expect(panel.getAllByRole('radio').map((radio) => (radio as HTMLInputElement).value)).toEqual(['thanks', 'greatJob', 'proud', 'congrats', 'impressive', 'happy']);
    expect(panel.getByRole('radio', { name: 'Thank you' })).toBeChecked();
    // Those in the session first, then the rest of the team; never oneself.
    expect(within(panel.getByRole('list', { name: 'In this session' })).getAllByRole('button').map((person) => person.textContent)).toEqual([expect.stringMatching(/Bruno$/), expect.stringMatching(/Fiona$/)]);
    expect(within(panel.getByRole('list', { name: 'Other team members' })).getAllByRole('button').map((person) => person.textContent)).toEqual([expect.stringMatching(/Zoé$/)]);

    const search = panel.getByRole('searchbox', { name: 'Find a teammate…' });
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'zoe' } });
    expect(panel.getByRole('status')).toHaveTextContent('1 person');
    fireEvent.change(search, { target: { value: 'xyz' } });
    expect(panel.getByRole('status')).toHaveTextContent('Nobody by that name.');
    fireEvent.change(search, { target: { value: '' } });

    fireEvent.click(panel.getByRole('radio', { name: 'Great job' }));
    pressed('Bruno');
    // The panel closes; the bubble says what the card will.
    expect(within(composer()).queryByRole('radio')).toBeNull();
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute('placeholder', 'Optional message…');
    const bubble = composer().querySelector<HTMLElement>('[data-kudos-bubble="greatJob"]')!;
    expect(bubble).toHaveTextContent('Great job');
    expect(bubble).toHaveTextContent('To Bruno');
    expect(bubble).toContainElement(field());

    pressed('Add the kudos');
    expect(writes()).toHaveLength(1);
    const [ticket] = written().tickets;
    expect(ticket).toMatchObject({ colId: 'start', text: 'To Bruno: Great job', authorId: 'alice' });
    expect(written().kudos).toEqual([expect.objectContaining({ kind: 'greatJob', fromId: 'alice', toId: 'bruno', ticketId: ticket.id })]);
    expect(written().kudos?.[0]).not.toHaveProperty('message');

    const drawn = cardById(ticket.id).querySelector<HTMLElement>('[data-kudos-bubble="greatJob"]')!;
    expect(drawn).toHaveTextContent('Great job');
    expect(drawn).toHaveTextContent('To Bruno');
    expect(within(composer()).getByRole('button', { name: 'Kudos' })).toBeInTheDocument();
    expect(field()).toHaveFocus();
  });

  it('adds nothing for an Enter held down since it chose the person', () => {
    show(alice, retro());
    pressed('Kudos');
    const search = within(composer()).getByRole('searchbox', { name: 'Find a teammate…' });
    fireEvent.change(search, { target: { value: 'bru' } });
    enter(search);
    expect(field()).toHaveFocus();
    fireEvent.keyDown(field(), { key: 'Enter', repeat: true });
    expect(writes()).toHaveLength(0);
    enter();
    expect(written().kudos?.[0]).toMatchObject({ toId: 'bruno' });
  });

  it('chooses the one person left in the search with Enter', () => {
    show(alice, retro());
    pressed('Kudos');
    const search = within(composer()).getByRole('searchbox');
    enter(search);
    expect(within(composer()).getByRole('searchbox')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'bru' } });
    enter(search);
    expect(composer().querySelector('[data-kudos-bubble="thanks"]')).toHaveTextContent('To Bruno');
  });

  it('keeps the message under the kudos, on the card and with the kudos', () => {
    show(alice, retro());
    chooseBruno();
    type('For the release.\nReally.');
    enter();
    expect(written().tickets[0].text).toBe('To Bruno: Great job.\nFor the release.\nReally.');
    expect(written().kudos?.[0].message).toBe('For the release. Really.');
    const drawn = cardById(written().tickets[0].id).querySelector<HTMLElement>('[data-kudos-bubble]')!;
    expect(within(drawn).getByText(/^For the release/)).toHaveTextContent('For the release. Really.');
  });

  it('is addressed to its reader as "you"', () => {
    show(bruno, retro({ tickets: [card('t-k', 'To Bruno: Great job')], kudos: [kudos()] }));
    expect(cardById('t-k').querySelector('[data-kudos-bubble]')).toHaveTextContent('To you');
  });

  it('is written in the session’s language, and read in the reader’s', () => {
    show(alice, retro({ templateLanguage: 'fr' }));
    chooseBruno();
    enter();
    expect(written().tickets[0].text).toBe('Pour Bruno\u00a0: Bravo');
    expect(cardById(written().tickets[0].id).querySelector('[data-kudos-bubble]')).toHaveTextContent('Great job');
  });

  it('says why a person may not be thanked, and keeps the list open', () => {
    show(alice, retro({ kudos: [1, 2, 3].map((index) => kudos({ id: `k-${index}`, ticketId: undefined })) }));
    pressed('Kudos');
    pressed('Bruno');
    expect(alertText()).toBe('You have given Bruno three kudos in this session: the most one person can give another.');
    expect(within(composer()).getByRole('searchbox')).toBeInTheDocument();
    pressed('Fiona');
    expect(composer().querySelector('[data-kudos-bubble]')).toHaveTextContent('To Fiona');
  });

  it('is not offered once the facilitator turned kudos off, nor added when turned off meanwhile', () => {
    const session = retro();
    show(alice, session);
    chooseBruno();
    deliver({ ...session, settings: { ...session.settings, kudosDisabled: true }, _rev: 2 });
    expect(composer().querySelector('[data-kudos-bubble]')).not.toBeNull();
    type('Thanks!');
    enter();
    expect(alertText()).toMatch(/^The facilitator turned kudos off/);
    expect(field()).toHaveValue('Thanks!');
    expect(writes()).toHaveLength(0);
    pressed('Remove the kudos');
    expect(within(composer()).queryByRole('button', { name: 'Kudos' })).toBeNull();
    expect(within(composer()).getByRole('button', { name: 'Poll' })).toBeInTheDocument();
  });

  const zoeAsAFox: Partial<Team> = { memberAvatars: { zoe: { id: 'fox', at: 1 } } };

  it('draws the picture each person chose beside their name', () => {
    show(alice, retro(), zoeAsAFox);
    pressed('Kudos');
    expect(within(composer()).getByRole('button', { name: 'Zoé' }).querySelector('[data-avatar-art="fox"]')).not.toBeNull();
  });

  it('draws nobody’s picture in an anonymous session, and offers the team only', () => {
    show(alice, retro({ settings: { ...retro().settings, isAnonymous: true } }), zoeAsAFox);
    pressed('Kudos');
    const people = within(composer()).getAllByRole('list').flatMap((list) => within(list).getAllByRole('button'));
    expect(people.map((person) => person.textContent)).toEqual([expect.stringMatching(/Bruno$/), expect.stringMatching(/Fiona$/), expect.stringMatching(/Zoé$/)]);
    expect(composer().querySelectorAll('[data-avatar-art]')).toHaveLength(0);
    expect(composer().querySelectorAll('.tone-rose, .tone-cyan')).toHaveLength(0);
  });
});

describe('the field and its two lists', () => {
  it('adds a plain card as before', () => {
    show(alice, retro());
    enter();
    expect(writes()).toHaveLength(0);
    type('An idea');
    pressed('Add idea');
    expect(written().tickets[0].text).toBe('An idea');
    expect(written().polls).toBeUndefined();
    expect(written().kudos).toBeUndefined();
    expect(field()).toHaveValue('');
    expect(field()).toHaveFocus();
    expect(field()).toHaveAccessibleDescription('Press Enter to add');
  });

  it('closes a list with Escape or its button, the focus on the button, one list open at a time', () => {
    show(alice, retro());
    pressed('Poll');
    // Pressed elsewhere, in a dialog over the board say, Escape is not the list's.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(within(composer()).getByRole('button', { name: 'Yes / No' })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(within(composer()).queryByRole('button', { name: 'Yes / No' })).toBeNull();
    expect(within(composer()).getByRole('button', { name: 'Poll' })).toHaveFocus();
    pressed('Poll');
    pressed('Kudos');
    expect(within(composer()).queryByRole('button', { name: 'Yes / No' })).toBeNull();
    expect(within(composer()).getByRole('searchbox')).toBeInTheDocument();
    pressed('Kudos');
    expect(within(composer()).queryByRole('searchbox')).toBeNull();
  });

  it('brings an opened list into view with its field, and moves nothing as it closes', () => {
    const moved = vi.mocked(window.HTMLElement.prototype.scrollIntoView);
    show(alice, retro());
    moved.mockClear();
    pressed('Poll');
    expect(moved).toHaveBeenCalledTimes(1);
    expect(moved.mock.contexts[0]).toBe(composer());
    expect(moved).toHaveBeenLastCalledWith({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    pressed('Poll');
    expect(moved).toHaveBeenCalledTimes(1);
    pressed('Kudos');
    expect(moved).toHaveBeenCalledTimes(2);
  });

  it('waits while the session is offline, and keeps what was chosen', () => {
    show(alice, retro());
    pressed('Kudos');
    pressed('Bruno');
    act(() => connectionListener?.(false));
    expect(field()).toBeDisabled();
    expect(within(composer()).getByRole('button', { name: 'Add the kudos' })).toBeDisabled();
    act(() => connectionListener?.(true));
    pressed('Remove the kudos');
    act(() => connectionListener?.(false));
    expect(within(composer()).getByRole('button', { name: 'Poll' })).toBeDisabled();
    expect(within(composer()).getByRole('button', { name: 'Kudos' })).toBeDisabled();
  });

  it('gives the focus back to the field once kudos are turned off under its open list', () => {
    const session = retro();
    show(alice, session);
    pressed('Kudos');
    expect(within(composer()).getByRole('searchbox')).toHaveFocus();
    deliver({ ...session, settings: { ...session.settings, kudosDisabled: true }, _rev: 2 });
    expect(within(composer()).queryByRole('searchbox')).toBeNull();
    expect(field()).toHaveFocus();
  });

  // The write was lost with the connection: the card, the poll and the kudos
  // are one thing, and come back together or not at all.
  it.each([
    ['poll', () => { pressed('Poll'); pressed('Yes / No'); type('Shall we pair?'); }],
    ['kudos', () => { pressed('Kudos'); pressed('Bruno'); }],
  ])('sends the card again with its %s after a cut of two minutes', async (_what, fill) => {
    vi.useFakeTimers();
    const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const session = retro({ settings: { ...retro().settings, revealBrainstorm: false } });
    show(alice, session);
    deliver(session);
    fill();
    enter();
    const { id } = written().tickets[0];
    vi.mocked(syncService.updateSession).mockClear();
    act(() => connectionListener?.(false));
    await later(120_000);
    act(() => connectionListener?.(true));
    deliver(session);
    await later(6_000);
    expect(written().tickets.map((ticket) => ticket.id)).toEqual([id]);
    expect([...(written().polls ?? []), ...(written().kudos ?? [])].map((entry) => entry.ticketId)).toEqual([id]);
    expect(cardById(id)).not.toBeNull();
  });

  it('is on the open board too', () => {
    show(alice, retro({ phase: 'OPEN_BOARD' }));
    pressed('Poll');
    pressed('Agree / Disagree');
    type('Ship on Fridays');
    enter();
    expect(written().polls?.[0]).toMatchObject({ preset: 'agreeDisagree', ticketId: written().tickets[0].id });
  });
});

describe('what a card carries', () => {
  const hidden = { ...retro().settings, revealBrainstorm: false };
  const withBoth = (overrides: Partial<RetroSession> = {}) => retro({
    tickets: [card('t-k', 'To Bruno: Great job.\nFor the release'), card('t-p', 'Shall we pair?'), card('t-o', 'Plain')],
    kudos: [kudos({ message: 'For the release' })],
    polls: [poll()],
    ...overrides,
  });

  it('is hidden with its card: on the board, in the side panel and in what is announced', async () => {
    const session = withBoth({ settings: hidden });
    show(bruno, session);
    expect(document.querySelector('[data-kudos-bubble]')).toBeNull();
    // No news either: its count would tell that a card carries something.
    fireEvent.click(rail(/^Polls$/));
    expect(screen.getByText('No polls yet.')).toBeInTheDocument();
    fireEvent.click(rail(/^Kudos$/));
    expect(screen.getByText('No kudos yet.')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('For the release');
    expect(document.body).not.toHaveTextContent('Shall we pair?');

    // Shown by the facilitator, all of it is there.
    deliver({ ...session, settings: { ...hidden, revealBrainstorm: true }, _rev: 2 });
    await waitFor(() => expect(screen.queryByText('No kudos yet.')).toBeNull());
    expect(cardById('t-k').querySelector('[data-kudos-bubble="greatJob"]')).toHaveTextContent('For the release');
    expect(within(cardById('t-p')).getByRole('group', { name: 'Your answer to “Shall we pair?”' })).toBeInTheDocument();
  });

  it('stays hidden as the facilitator goes back to an earlier step, and is announced once its card shows', async () => {
    vi.useFakeTimers();
    const before = retro({ settings: hidden });
    show(bruno, before);
    deliver(before);
    const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    // Past the quiet seconds: what arrives from here on is announced.
    await later(QUIET_AFTER_LIVE_MS + 1);
    const announced = () => screen.getByTestId('session-tools-announcer').textContent;
    const session = withBoth({ settings: hidden });
    let rev = 2;
    for (const phase of ['BRAINSTORM', 'OPEN_ACTIONS', 'WELCOME', 'ICEBREAKER', 'BRAINSTORM']) {
      deliver({ ...session, phase, _rev: rev++ });
      await later(100);
      expect(announced(), phase).toBe('');
      fireEvent.click(rail(/^Polls$/));
      expect(screen.getByText('No polls yet.'), phase).toBeInTheDocument();
      fireEvent.click(rail(/^Kudos$/));
      expect(screen.getByText('No kudos yet.'), phase).toBeInTheDocument();
      fireEvent.click(rail(/^Kudos$/));
    }

    deliver({ ...session, settings: { ...hidden, revealBrainstorm: true }, _rev: rev });
    await later(100);
    expect(announced()).toMatch(/^Alice /);
    expect(rail(/^Polls/)).toHaveAccessibleName('Polls, 1 new');
    expect(rail(/^Kudos/)).toHaveAccessibleName('Kudos, 1 new');
  });

  it('is listed on its own once its card is gone, other cards hidden or not', () => {
    // Zoé asked it from the tools of a card its author deleted since.
    show(bruno, retro({ settings: hidden, tickets: [card('t-o', 'Plain')], polls: [poll({ authorId: 'zoe' })] }));
    fireEvent.click(rail(/^Polls, 1 new$/));
    expect(screen.getByText('Shall we pair?')).toBeInTheDocument();
  });

  it('stays seen once read, its card hidden since and shown again', () => {
    const session = withBoth();
    show(bruno, session);
    // Seen from the server's first state on.
    deliver(session);
    fireEvent.click(rail(/^Kudos, 1 new$/));
    // Hidden while it is read, then shown once the drawer is closed.
    deliver({ ...session, settings: hidden, _rev: 2 });
    fireEvent.click(rail(/^Kudos$/));
    deliver({ ...session, _rev: 3 });
    expect(cardById('t-k').querySelector('[data-kudos-bubble]')).not.toBeNull();
    expect(rail(/^Kudos/)).toHaveAccessibleName('Kudos');
  });

  it('opens the editor on the message alone, and writes it to the card and the kudos', () => {
    show(alice, withBoth());
    fireEvent.click(within(cardById('t-k')).getByRole('button', { name: 'Edit ticket' }));
    const editor = within(cardById('t-k')).getByRole('textbox') as HTMLTextAreaElement;
    expect(editor).toHaveValue('For the release');
    // The bubble stays around the words being edited.
    expect(cardById('t-k').querySelector('[data-kudos-bubble="greatJob"]')).toContainElement(editor);
    fireEvent.input(editor, { target: { value: 'For the demo' } });
    enter(editor);
    expect(written().tickets.find((entry) => entry.id === 't-k')?.text).toBe('To Bruno: Great job.\nFor the demo');
    expect(written().kudos?.[0].message).toBe('For the demo');
  });

  it('lets a kudos’ message be taken away, never a card’s words', () => {
    show(alice, withBoth());
    const empty = (id: string) => {
      fireEvent.click(within(cardById(id)).getByRole('button', { name: 'Edit ticket' }));
      const editor = within(cardById(id)).getByRole('textbox');
      fireEvent.input(editor, { target: { value: ' ' } });
      enter(editor);
    };
    empty('t-o');
    expect(writes()).toHaveLength(0);
    empty('t-k');
    expect(written().tickets.find((entry) => entry.id === 't-k')?.text).toBe('To Bruno: Great job');
    expect(written().kudos?.[0]).not.toHaveProperty('message');
  });

  it('asks the poll with the card’s new words', () => {
    show(alice, withBoth());
    fireEvent.click(within(cardById('t-p')).getByRole('button', { name: 'Edit ticket' }));
    const editor = within(cardById('t-p')).getByRole('textbox');
    fireEvent.input(editor, { target: { value: 'Shall we mob?' } });
    enter(editor);
    expect(written().tickets.find((entry) => entry.id === 't-p')?.text).toBe('Shall we mob?');
    expect(written().polls?.[0].question).toBe('Shall we mob?');
  });

  it('goes with the card when it is deleted', () => {
    show(alice, withBoth());
    fireEvent.click(within(cardById('t-k')).getByRole('button', { name: 'Delete ticket' }));
    expect(written().tickets.map((entry) => entry.id)).toEqual(['t-p', 't-o']);
    expect(written().kudos).toEqual([]);
    fireEvent.click(within(cardById('t-p')).getByRole('button', { name: 'Delete ticket' }));
    expect(written().tickets.map((entry) => entry.id)).toEqual(['t-o']);
    expect(written().polls).toEqual([]);
  });
});
