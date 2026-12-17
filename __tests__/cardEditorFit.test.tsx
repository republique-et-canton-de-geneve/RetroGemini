import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import Session from '../components/Session';
import { fitFieldToContent } from '../components/session/useFieldFitsContent';
import { dataService } from '../services/dataService';
import { syncService } from '../services/syncService';
import type { RetroSession, Team, User } from '../types';

/**
 * A card's editor is as tall as its text (54.0). It was a field of two rows
 * with a scrollbar, so a card of a few sentences was fixed two lines at a time
 * (a field report with a screenshot). jsdom lays nothing out: the boxes a
 * browser would measure are stubbed here, and `e2e/retro-card-editor.spec.ts`
 * measures the real ones.
 */

let sessionUpdateListener: ((session: RetroSession) => void) | null = null;

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(() => null),
    updateSession: vi.fn(),
    persistParticipants: vi.fn(),
    applyRemoteSession: vi.fn(),
    setMemberAvatar: vi.fn(),
    getSessionToken: vi.fn(() => 'token-1'),
    getAuthenticatedPassword: vi.fn(() => null)
  }
}));

vi.mock('../services/syncService', () => ({
  syncService: {
    connect: vi.fn(() => Promise.resolve()),
    joinSession: vi.fn(),
    leaveSession: vi.fn(),
    updateSession: vi.fn(),
    getCurrentSessionId: vi.fn(() => null),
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
    isConnected: vi.fn(() => true)
  }
}));

// A browser's boxes, for a field of 20px lines with 4px of padding above and
// below and 1px borders: at its two rows' height it is 50px tall, 48px inside.
const LINE = 20;
const linesOf = (field: HTMLTextAreaElement) => Math.max(2, Math.ceil(field.value.length / 40));
const stubBoxes = () => {
  const proto = HTMLTextAreaElement.prototype;
  const saved = ['scrollHeight', 'offsetHeight', 'clientHeight'].map(name => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
  Object.defineProperty(proto, 'scrollHeight', { configurable: true, get(this: HTMLTextAreaElement) { return linesOf(this) * LINE + 8; } });
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get() { return 2 * LINE + 8 + 2; } });
  Object.defineProperty(proto, 'clientHeight', { configurable: true, get() { return 2 * LINE + 8; } });
  return () => {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(proto, name, descriptor);
      else delete (proto as unknown as Record<string, unknown>)[name];
    }
  };
};

describe('fitFieldToContent', () => {
  let restore: () => void = () => {};
  afterEach(() => {
    restore();
    document.body.innerHTML = '';
  });

  it('makes the field as tall as its text, its borders included, and leaves no scrollbar of its own', () => {
    restore = stubBoxes();
    const field = document.createElement('textarea');
    field.style.overflowY = 'auto';
    document.body.appendChild(field);

    field.value = 'x'.repeat(200);
    fitFieldToContent(field);
    // 5 lines and the padding, and the 2px of borders the box holds.
    expect(field.style.height).toBe(`${5 * LINE + 8 + 2}px`);
    // Its own overflow is put back: past its cap, it scrolls.
    expect(field.style.overflowY).toBe('auto');

    // Text taken out: the field shrinks, never below its two rows.
    field.value = 'short';
    fitFieldToContent(field);
    expect(field.style.height).toBe(`${2 * LINE + 8 + 2}px`);
  });

  it('puts back a scrolled column the measure scrolled', () => {
    restore = stubBoxes();
    const column = document.createElement('div');
    const field = document.createElement('textarea');
    column.appendChild(field);
    document.body.appendChild(column);
    column.scrollTop = 300;
    // The browser shortens the column while the field is at its rows' height,
    // and scrolls it back to its new end.
    Object.defineProperty(field, 'offsetHeight', {
      configurable: true,
      get() {
        if (field.style.height === 'auto') column.scrollTop = 120;
        return 2 * LINE + 8 + 2;
      }
    });

    field.value = 'x'.repeat(400);
    fitFieldToContent(field);
    expect(column.scrollTop).toBe(300);
  });
});

describe("a card's editor on the board", () => {
  const fran: User = { id: 'fran', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
  const LONG = `La mission de l'équipe plateforme (mon avis c'est que j'ai l'impression que l'équipe a oublié une partie de cette mission). ${'Le retour sur la rétro du futur le montre. '.repeat(3)}`;

  const retro = (): RetroSession => ({
    id: 'retro-1',
    teamId: 'team-1',
    name: 'Sprint 12',
    date: '2026-12-16',
    status: 'IN_PROGRESS',
    phase: 'BRAINSTORM',
    participants: [fran],
    discussionFocusId: null,
    icebreakerQuestion: '',
    columns: [{
      id: 'col-1',
      title: 'Island (goals)',
      color: 'bg-emerald-500',
      border: 'border-emerald-500',
      icon: 'flag',
      text: 'text-emerald-700',
      ring: 'ring-emerald-300'
    }],
    settings: {
      isAnonymous: false,
      maxVotes: 5,
      oneVotePerTicket: false,
      revealBrainstorm: true,
      revealHappiness: false,
      revealRoti: false,
      timerSeconds: 0,
      timerRunning: false,
      timerInitial: 0
    },
    tickets: [{ id: 't1', colId: 'col-1', text: LONG, authorId: 'fran', votes: [] }],
    groups: [],
    actions: [],
    happiness: {},
    roti: {},
    finishedUsers: [],
    _rev: 1
  } as RetroSession);

  let restore: () => void = () => {};
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window.HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    global.fetch = vi.fn(() => Promise.resolve({ json: () => Promise.resolve({ enabled: false }) })) as unknown as typeof fetch;
    restore = stubBoxes();
  });
  afterEach(() => restore());

  const openEditor = () => {
    const session = retro();
    const team: Team = {
      id: 'team-1', name: 'Alpha', passwordHash: 'hash', members: [fran], customTemplates: [],
      retrospectives: [session], globalActions: []
    };
    vi.mocked(dataService.getTeam).mockReturnValue(team);
    vi.mocked(syncService.getCurrentSessionId).mockReturnValue(session.id);
    render(<Session team={team} sessionId={session.id} currentUser={fran} onExit={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit ticket' }));
    return screen.getByRole('textbox', { name: 'Ticket text' }) as HTMLTextAreaElement;
  };

  it('opens as tall as the card’s text, with nothing to scroll', () => {
    const field = openEditor();
    expect(field.value).toBe(LONG);
    expect(field.style.height).toBe(`${linesOf(field) * LINE + 8 + 2}px`);
    expect(linesOf(field)).toBeGreaterThan(2);
    // A cap, past which it scrolls: a card of a page does not take the board.
    expect(field.className.split(/\s+/)).toEqual(expect.arrayContaining(['max-h-[60vh]', 'overflow-y-auto']));
  });

  it('grows and shrinks as it is typed in', () => {
    const field = openEditor();
    field.value = `${LONG}${'and one more sentence to fix. '.repeat(4)}`;
    fireEvent.input(field);
    expect(field.style.height).toBe(`${linesOf(field) * LINE + 8 + 2}px`);

    field.value = 'Short now';
    fireEvent.input(field);
    expect(field.style.height).toBe(`${2 * LINE + 8 + 2}px`);
  });

  // A teammate's edit of the open card, with nothing typed here, is written
  // into the field without React (Session.tsx): no input event fires, so the
  // field was left at the old text's height (review finding, pass 2 of 54.0).
  it('fits a teammate’s edit of the open card while nothing is typed in it', () => {
    const field = openEditor();
    const edited = (rev: number, text: string): RetroSession => {
      const session = retro();
      session._rev = rev;
      session.tickets = session.tickets.map(ticket => ({ ...ticket, text }));
      return session;
    };

    const longer = `${LONG}${'A teammate adds a sentence to it. '.repeat(6)}`;
    act(() => sessionUpdateListener?.(edited(2, longer)));
    // The same field, not one drawn again: only the refit can have sized it.
    expect(screen.getByRole('textbox', { name: 'Ticket text' })).toBe(field);
    expect(field.value).toBe(longer);
    expect(linesOf(field)).toBeGreaterThan(Math.ceil(LONG.length / 40));
    expect(field.style.height).toBe(`${linesOf(field) * LINE + 8 + 2}px`);

    act(() => sessionUpdateListener?.(edited(3, 'Short now')));
    expect(field.value).toBe('Short now');
    expect(field.style.height).toBe(`${2 * LINE + 8 + 2}px`);
  });
});
