import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import ReviewPhase from '../components/session/ReviewPhase';
import { RetroSession, Team, User } from '../types';

vi.mock('../services/dataService', () => ({
  dataService: {
    getTeam: vi.fn(),
    toggleGlobalAction: vi.fn(),
    updateGlobalAction: vi.fn(),
    deleteAction: vi.fn()
  }
}));

const facilitator: User = {
  id: 'fac-1',
  name: 'Facilitator',
  color: 'bg-indigo-500',
  role: 'facilitator'
};

const participant: User = {
  id: 'member-1',
  name: 'Member',
  color: 'bg-emerald-500',
  role: 'participant'
};

const team: Team = {
  id: 'team-1',
  name: 'Team',
  passwordHash: 'hash',
  members: [facilitator, participant],
  customTemplates: [],
  retrospectives: [],
  globalActions: []
};

const createSession = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 'retro-1',
  teamId: 'team-1',
  name: 'Retro',
  date: new Date().toISOString(),
  status: 'IN_PROGRESS',
  phase: 'REVIEW',
  participants: [facilitator, participant],
  discussionFocusId: null,
  discussionNextTopicVotes: {},
  icebreakerQuestion: '',
  columns: [],
  settings: {
    isAnonymous: false,
    maxVotes: 5,
    oneVotePerTicket: false,
    revealBrainstorm: true,
    revealHappiness: false,
    revealRoti: true,
    timerSeconds: 300,
    timerRunning: false,
    timerInitial: 300
  },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...overrides
});

describe('ReviewPhase summary note', () => {
  it('lets facilitator update retro report summary', () => {
    const updateSession = vi.fn();
    const session = createSession({ reviewSummary: '' });

    render(
      <ReviewPhase
        session={session}
        team={team}
        currentUser={facilitator}
        isFacilitator
        historyActionIds={[]}
        setPhase={vi.fn()}
        updateSession={updateSession}
        applyActionUpdate={vi.fn()}
        buildActionContext={vi.fn(() => '')}
        assignableMembers={team.members}
        setRefreshTick={vi.fn()}
      />
    );

    const textarea = screen.getByPlaceholderText('Write the retrospective report summary here...');
    fireEvent.change(textarea, { target: { value: 'Sprint remained stable overall.' } });

    expect(updateSession).toHaveBeenCalledTimes(1);
    const updater = updateSession.mock.calls[0][0] as (draft: RetroSession) => void;
    const draft = createSession({ reviewSummary: '' });
    updater(draft);
    expect(draft.reviewSummary).toBe('Sprint remained stable overall.');
  });

  it('shows read-only summary to participants', () => {
    const session = createSession({ reviewSummary: 'Final report text.' });

    render(
      <ReviewPhase
        session={session}
        team={team}
        currentUser={participant}
        isFacilitator={false}
        historyActionIds={[]}
        setPhase={vi.fn()}
        updateSession={vi.fn()}
        applyActionUpdate={vi.fn()}
        buildActionContext={vi.fn(() => '')}
        assignableMembers={team.members}
        setRefreshTick={vi.fn()}
      />
    );

    expect(screen.queryByPlaceholderText('Write the retrospective report summary here...')).toBeNull();
    expect(screen.getByText('Final report text.')).toBeTruthy();
  });
});

/**
 * The facilitator's summary is as tall as its text (54.1). It was a field of
 * five rows that scrolled inside itself, so a summary of a few paragraphs (one
 * the AI wrote, say) was read and fixed five lines at a time, beside the
 * page's own scrollbar (a field report). jsdom lays nothing out: the boxes a
 * browser would measure are stubbed, as in `cardEditorFit.test.tsx`.
 */
describe('the facilitator’s summary field', () => {
  // A field of 20px lines, 12px of padding above and below and 1px borders,
  // with `charsPerLine` characters on a line of the font in use.
  const LINE = 20;
  const PADDING = 24;
  let charsPerLine = 40;
  const linesOf = (field: HTMLTextAreaElement) => Math.max(field.rows, Math.ceil(field.value.length / charsPerLine));
  const heightOf = (lines: number) => `${lines * LINE + PADDING + 2}px`;
  const LONG = 'The team kept its release dates and paired more often. '.repeat(10);

  let restore: () => void = () => {};
  beforeEach(() => {
    charsPerLine = 40;
    const proto = HTMLTextAreaElement.prototype;
    const saved = ['scrollHeight', 'offsetHeight', 'clientHeight'].map(name => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get(this: HTMLTextAreaElement) { return linesOf(this) * LINE + PADDING; } });
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get(this: HTMLTextAreaElement) { return this.rows * LINE + PADDING; } });
    Object.defineProperty(proto, 'offsetHeight', { configurable: true, get(this: HTMLTextAreaElement) { return this.rows * LINE + PADDING + 2; } });
    restore = () => {
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(proto, name, descriptor);
        else delete (proto as unknown as Record<string, unknown>)[name];
      }
    };
  });
  afterEach(() => restore());

  /** The step as the session screen draws it: each change of the summary comes back as a new session. */
  const Harness: React.FC<{ initial: RetroSession; onReady: (set: (session: RetroSession) => void) => void }> = ({ initial, onReady }) => {
    const [session, setSession] = React.useState(initial);
    React.useEffect(() => onReady(setSession), [onReady]);
    return (
      <ReviewPhase
        session={session}
        team={team}
        currentUser={facilitator}
        isFacilitator
        historyActionIds={[]}
        setPhase={vi.fn()}
        updateSession={(updater) => setSession((previous) => {
          const draft = structuredClone(previous);
          updater(draft);
          return draft;
        })}
        applyActionUpdate={vi.fn()}
        buildActionContext={vi.fn(() => '')}
        assignableMembers={team.members}
        setRefreshTick={vi.fn()}
      />
    );
  };

  const renderSummary = (reviewSummary: string) => {
    let replace: (session: RetroSession) => void = () => {};
    render(<Harness initial={createSession({ reviewSummary })} onReady={(set) => { replace = set; }} />);
    const field = screen.getByPlaceholderText('Write the retrospective report summary here...') as HTMLTextAreaElement;
    return { field, replace: (summary: string) => act(() => replace(createSession({ reviewSummary: summary }))) };
  };

  it('is as tall as its summary, and never scrolls inside itself', () => {
    const { field } = renderSummary(LONG);
    expect(linesOf(field)).toBeGreaterThan(5);
    expect(field.style.height).toBe(heightOf(linesOf(field)));
    // No scrollbar of its own, nor a handle to make it shorter than its text:
    // the page scrolls, as one.
    expect(field.className.split(/\s+/)).toEqual(expect.arrayContaining(['overflow-hidden', 'resize-none']));
    expect(field.className).not.toMatch(/\bmax-h-|\bresize-y\b/);
  });

  it('grows and shrinks as the facilitator types, never below its five rows', () => {
    const { field } = renderSummary('');
    expect(field.style.height).toBe(heightOf(5));

    fireEvent.change(field, { target: { value: LONG } });
    expect(field.value).toBe(LONG);
    expect(field.style.height).toBe(heightOf(linesOf(field)));

    fireEvent.change(field, { target: { value: 'Short now.' } });
    expect(field.style.height).toBe(heightOf(5));
  });

  // The AI's summary, the one generated as the step opens, and a summary
  // typed in another browser all reach the field as a new session, with no
  // input event in this one.
  it('fits a summary written by code or by another browser', () => {
    const { field, replace } = renderSummary('Short.');
    expect(field.style.height).toBe(heightOf(5));

    replace(LONG);
    // The same field, not one drawn again: only the refit can have sized it.
    expect(screen.getByPlaceholderText('Write the retrospective report summary here...')).toBe(field);
    expect(field.value).toBe(LONG);
    expect(field.style.height).toBe(heightOf(linesOf(field)));

    replace('Short again.');
    expect(field.style.height).toBe(heightOf(5));
  });

  // Measured with the page's fallback font, the text wraps again once the
  // text font comes in (`font-display: swap`, index.css): with no scrollbar
  // to fall back on, the field fits again then, or its last lines are cut.
  it('fits again once the page’s fonts have come in', async () => {
    let fontsIn: () => void = () => {};
    const ready = new Promise<void>((resolve) => { fontsIn = resolve; });
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready } });
    try {
      charsPerLine = 60;
      const { field } = renderSummary(LONG);
      const before = linesOf(field);
      expect(field.style.height).toBe(heightOf(before));

      // The text font sets fewer characters on a line.
      charsPerLine = 40;
      expect(linesOf(field)).toBeGreaterThan(before);
      await act(async () => {
        fontsIn();
        await ready;
      });
      expect(field.style.height).toBe(heightOf(linesOf(field)));
    } finally {
      delete (document as unknown as Record<string, unknown>).fonts;
    }
  });
});
