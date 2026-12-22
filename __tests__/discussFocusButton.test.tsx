import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import Session from '../components/Session';
import HealthCheckSession from '../components/HealthCheckSession';
import { HealthCheckSession as HealthCheckSessionType, RetroSession, Team, User } from '../types';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';

/**
 * Bringing a topic into focus in Discuss, in both session types
 * (ACCESSIBILITY.md, "Known gaps", gap 1; docs/agents/accessibility.md;
 * docs/agents/session-shared.md, "One Discuss focus control").
 *
 * The facilitator chose the dimension or the topic to discuss by clicking its
 * header, a div with a click handler: no keyboard path, no role, nothing said
 * about which one was open. Its title is a button now (DiscussFocusButton),
 * which says whether its topic is open, and still covers the whole header for
 * the pointer. The header's other controls (a dimension's details, "Move on")
 * stay their own.
 *
 * The same screens, in an anonymous session: a health check listed each
 * dimension's comments in the order the raters came in, which lined one
 * person's comments up across the dimensions (the export sorts them by text
 * for that reason, utils/sessionSummary.js), and a proposal's vote progress
 * named who voted.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(),
    getHealthCheck: vi.fn(),
    updateSession: vi.fn(),
    updateHealthCheckSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    applyRemoteHealthCheckSession: vi.fn(),
    getSessionToken: vi.fn(() => null),
    getAuthenticatedPassword: vi.fn(() => null),
    toggleGlobalAction: vi.fn(),
    updateGlobalAction: vi.fn(),
  },
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(),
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

const facilitator: User = { id: 'fac', name: 'Fiona', color: 'bg-indigo-500', role: 'facilitator' };
const alice: User = { id: 'alice', name: 'Alice', color: 'bg-rose-500', role: 'participant' };
const bruno: User = { id: 'bruno', name: 'Bruno', color: 'bg-cyan-500', role: 'participant' };

const retro = (anonymous = false): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-11-23',
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  participants: [facilitator, alice, bruno],
  icebreakerQuestion: '',
  columns: [{ id: 'start', title: 'Start', color: 'bg-emerald-50', border: 'border-emerald-400', icon: 'play_arrow', text: 'text-emerald-700', ring: 'focus:ring-emerald-200' }],
  settings: {
    isAnonymous: anonymous,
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
    { id: 't-a', colId: 'start', text: 'Pair more often', authorId: 'alice', groupId: null, votes: ['fac', 'alice'] },
    { id: 't-b', colId: 'start', text: 'Write the release notes together', authorId: 'fac', groupId: null, votes: ['alice'] },
  ],
  groups: [],
  actions: [
    { id: 'p-1', text: 'Pair on Fridays', assigneeId: null, done: false, type: 'proposal', linkedTicketId: 't-b', proposalVotes: { alice: 'down' } },
  ],
  happiness: {},
  roti: {},
  finishedUsers: [],
  discussionFocusId: 't-b',
});

const healthCheck = (anonymous = false): HealthCheckSessionType => ({
  id: 'hc-1',
  teamId: 'team-1',
  name: 'Team Health',
  date: '2026-11-23',
  status: 'IN_PROGRESS',
  phase: 'DISCUSS',
  templateId: 'template-1',
  templateName: 'Team Health',
  dimensions: [
    { id: 'd-fun', name: 'Fun', goodDescription: 'We enjoy it', badDescription: 'Boring' },
    { id: 'd-speed', name: 'Speed', goodDescription: 'Fast', badDescription: 'Slow' },
  ],
  participants: [facilitator, alice, bruno],
  settings: { isAnonymous: anonymous, revealRoti: false, showParticipantVotes: true },
  // Alice rated first: in rater order her comment comes first in both dimensions.
  ratings: {
    alice: { 'd-fun': { rating: 2, comment: 'Zero laughs lately' }, 'd-speed': { rating: 2, comment: 'Zillions of meetings' } },
    bruno: { 'd-fun': { rating: 4, comment: 'Aperitif was great' }, 'd-speed': { rating: 4, comment: 'Builds are quick' } },
  },
  actions: [
    { id: 'hp-1', text: 'Fewer meetings', assigneeId: null, done: false, type: 'proposal', linkedTicketId: 'd-speed', proposalVotes: { alice: 'down' } },
  ],
  discussionFocusId: 'd-speed',
  roti: {},
  finishedUsers: [],
});

const team = (anonymous = false): Team => ({
  id: 'team-1',
  name: 'Team',
  passwordHash: 'hash',
  members: [facilitator, alice, bruno],
  customTemplates: [],
  retrospectives: [retro(anonymous)],
  globalActions: [],
  healthChecks: [healthCheck(anonymous)],
});

const showHealthCheck = (user: User, anonymous = false) => {
  const current = team(anonymous);
  vi.mocked(dataService.getTeam).mockReturnValue(current);
  vi.mocked(dataService.getHealthCheck).mockReturnValue(current.healthChecks![0]);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue('hc-1');
  return render(<HealthCheckSession team={current} sessionId="hc-1" currentUser={user} onExit={vi.fn()} />);
};

const showRetro = (user: User, anonymous = false) => {
  const current = team(anonymous);
  vi.mocked(dataService.getTeam).mockReturnValue(current);
  vi.mocked(syncService.getCurrentSessionId).mockReturnValue('retro-1');
  return render(<Session team={current} sessionId="retro-1" currentUser={user} onExit={vi.fn()} />);
};

const lastHealthCheckWrite = () => vi.mocked(dataService.updateHealthCheckSession).mock.calls.at(-1)?.[1] as HealthCheckSessionType | undefined;
const lastRetroWrite = () => vi.mocked(dataService.updateSession).mock.calls.at(-1)?.[1] as RetroSession | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value() {} });
  global.fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
});

// The screens scroll the topic in focus into view a moment after a change,
// which can land after a test: jsdom draws nothing, so the stub stays.
afterEach(() => {
  cleanup();
});

describe('choosing the dimension to discuss in a health check', () => {
  it('is a button on each dimension’s title for the facilitator, which says whether it is open', () => {
    showHealthCheck(facilitator);
    const speed = screen.getByRole('button', { name: 'Speed' });
    const fun = screen.getByRole('button', { name: 'Fun' });

    expect(speed).toHaveAttribute('aria-expanded', 'true');
    expect(fun).toHaveAttribute('aria-expanded', 'false');
    // Inside the dimension's heading, so a heading jump still finds it.
    expect(fun.closest('h3')).not.toBeNull();

    fireEvent.click(fun);
    expect(lastHealthCheckWrite()?.discussionFocusId).toBe('d-fun');
  });

  it('closes the open dimension from its own button', () => {
    showHealthCheck(facilitator);
    fireEvent.click(screen.getByRole('button', { name: 'Speed' }));
    expect(lastHealthCheckWrite()?.discussionFocusId).toBeNull();
  });

  it('leaves the details button its own press', () => {
    showHealthCheck(facilitator);
    const card = screen.getByRole('button', { name: 'Fun' }).closest('[data-dimension-id]') as HTMLElement;
    fireEvent.click(within(card).getByRole('button', { name: 'Toggle dimension details' }));
    expect(dataService.updateHealthCheckSession).not.toHaveBeenCalled();
    expect(within(card).getByText('We enjoy it')).toBeTruthy();
  });

  it('is plain text for a participant', () => {
    showHealthCheck(alice);
    expect(screen.queryByRole('button', { name: 'Fun' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Fun' })).toBeTruthy();
  });
});

describe('choosing the topic to discuss in a retrospective', () => {
  it('is a button on each topic’s words for the facilitator, which says whether it is open', () => {
    showRetro(facilitator);
    const open = screen.getByRole('button', { name: 'Write the release notes together' });
    const closed = screen.getByRole('button', { name: 'Pair more often' });

    expect(open).toHaveAttribute('aria-expanded', 'true');
    expect(closed).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(closed);
    expect(lastRetroWrite()?.discussionFocusId).toBe('t-a');
  });

  it('leaves "Move on" its own press', () => {
    showRetro(facilitator);
    const topic = screen.getByRole('button', { name: 'Pair more often' }).closest('[data-topic-id]') as HTMLElement;
    fireEvent.click(within(topic).getByRole('button', { name: /Move On/ }));
    expect(lastRetroWrite()?.discussionFocusId).toBe('t-b');
  });

  // The button's press area is its `::after`, stretched over its nearest
  // positioned ancestor, which must be the topic's header (`relative`). A box
  // put inside the header for its layout (the number and the column, wrapped
  // on a phone) stays unpositioned: positioned, it would bound the press area,
  // and a press on the header's second line, beside "Move on" or on the
  // chevron, would bring nothing into focus. jsdom lays nothing out, so the
  // boxes' classes are read, on any screen size.
  it('stretches its press area over the whole header, the phone’s second line included', () => {
    const anchors = (element: Element) => Array.from(element.classList).some((name) => {
      const parts = name.split(':');
      if (parts.includes('after') || parts.includes('before')) return false;
      return /^(relative|absolute|fixed|sticky|transform|-?(translate|rotate|scale|skew)-.+|filter|blur-.+|backdrop-.+|contain-.+|will-change-transform)$/.test(parts.at(-1)!);
    });
    showRetro(facilitator);

    for (const name of ['Pair more often', 'Write the release notes together']) {
      const button = screen.getByRole('button', { name });
      const header = (button.closest('[data-topic-id]') as HTMLElement).firstElementChild;
      let box = button.parentElement;
      while (box && !anchors(box)) box = box.parentElement;

      expect(header).toHaveClass('relative');
      expect(box).toBe(header);
    }
  });

  it('is plain text for a participant', () => {
    showRetro(alice);
    expect(screen.queryByRole('button', { name: 'Pair more often' })).toBeNull();
    expect(screen.getByText('Pair more often')).toBeTruthy();
  });
});

describe('the Discuss step of an anonymous session', () => {
  const COMMENTS = ['Zero laughs lately', 'Zillions of meetings', 'Aperitif was great', 'Builds are quick'];
  // The comments a dimension shows, in the order it shows them.
  const commentsOf = (dimensionName: string) => {
    const text = (screen.getByRole('heading', { name: dimensionName }).closest('[data-dimension-id]') as HTMLElement).textContent ?? '';
    return COMMENTS.filter((comment) => text.includes(comment)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
  };

  it('lists a health check’s comments by their words, never in the order the raters came in', () => {
    showHealthCheck(facilitator, true);
    expect(commentsOf('Speed')).toEqual(['Builds are quick', 'Zillions of meetings']);
  });

  it('keeps the raters’ order in a named health check, where each comment is signed', () => {
    showHealthCheck(facilitator, false);
    expect(commentsOf('Speed')).toEqual(['Zillions of meetings', 'Builds are quick']);
  });

  // A rating is one participant's own write, and nothing on its way checks its
  // shape: a comment that is not text (a number, `true`) must not stop the
  // Discuss step for everyone once the sort above compares it. It is left out,
  // as the export leaves it out (textOf, utils/sessionSummary.js).
  it('draws an anonymous health check whose ratings carry a comment that is not text, and leaves that comment out', () => {
    const current = team(true);
    current.healthChecks![0].ratings = {
      alice: { 'd-speed': { rating: 2, comment: 'Zillions of meetings' } },
      bruno: { 'd-speed': { rating: 4, comment: 42 } },
      fac: { 'd-speed': { rating: 3, comment: true } },
    } as unknown as HealthCheckSessionType['ratings'];
    vi.mocked(dataService.getTeam).mockReturnValue(current);
    vi.mocked(dataService.getHealthCheck).mockReturnValue(current.healthChecks![0]);
    vi.mocked(syncService.getCurrentSessionId).mockReturnValue('hc-1');
    render(<HealthCheckSession team={current} sessionId="hc-1" currentUser={facilitator} onExit={vi.fn()} />);

    const speed = screen.getByRole('heading', { name: 'Speed' }).closest('[data-dimension-id]') as HTMLElement;
    expect(commentsOf('Speed')).toEqual(['Zillions of meetings']);
    expect(speed.textContent).toContain('3 ratings • 1 comment');
    expect(speed.textContent).not.toContain('42');
  });

  it('names no one beside a proposal’s votes, in a health check', () => {
    const { container } = showHealthCheck(facilitator, true);
    expect(screen.getByTestId('proposal-vote-progress').textContent).toContain('1/2 voted');
    expect(screen.queryByRole('button', { name: /show who voted/ })).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('proposal-vote-progress').parentElement!);
    expect(container.querySelector('[data-proposal-row]')?.textContent).not.toMatch(/Alice|Bruno/);
  });

  it('names no one beside a proposal’s votes, in a retrospective', () => {
    const { container } = showRetro(facilitator, true);
    expect(screen.getByTestId('proposal-vote-progress').textContent).toContain('1/2 voted');
    expect(screen.queryByRole('button', { name: /show who voted/ })).toBeNull();
    fireEvent.mouseEnter(screen.getByTestId('proposal-vote-progress').parentElement!);
    expect(container.querySelector('[data-proposal-row]')?.textContent).not.toMatch(/Alice|Bruno/);
  });

  it('still opens the list in a named session', () => {
    showRetro(facilitator, false);
    fireEvent.click(screen.getByRole('button', { name: '1/2 voted, show who voted' }));
    expect(screen.getByRole('group', { name: 'Who voted' }).textContent).toContain('Bruno');
  });
});
