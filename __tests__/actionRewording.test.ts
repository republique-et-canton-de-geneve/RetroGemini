import { describe, expect, it } from 'vitest';
import type { ActionItem } from '../types';
import { applyRewording, mayRewordAction, newSessionAction, restoreOriginalText } from '../components/session/actionRewording';

/**
 * What both session types write when an action is added, reworded or put back
 * (49.0): the adder's id on every action added in a session, never shown; the
 * first text kept when a rewording replaces it, so the team can go back to
 * it; the votes kept through both. Who may reword or go back is a screen rule
 * (the facilitator, or the action's author), as the facilitator's edit is.
 */

const action = (extra: Partial<ActionItem> = {}): ActionItem => ({
  id: 'a1',
  text: 'Communicate better',
  assigneeId: null,
  done: false,
  type: 'proposal',
  linkedTicketId: 't1',
  proposalVotes: { p1: 'up', p2: 'down' },
  createdAt: '2026-12-07T10:00:00.000Z',
  ...extra
});

describe('newSessionAction: an action added in a session', () => {
  it('carries its author, its topic and nothing decided yet', () => {
    const now = new Date('2026-12-07T10:00:00.000Z');
    expect(newSessionAction({ id: 'a1', text: 'Write the onboarding page', type: 'proposal', linkedTicketId: 't1', authorId: 'p1', now })).toEqual({
      id: 'a1',
      text: 'Write the onboarding page',
      assigneeId: null,
      done: false,
      type: 'proposal',
      linkedTicketId: 't1',
      proposalVotes: {},
      createdAt: '2026-12-07T10:00:00.000Z',
      authorId: 'p1'
    });
    expect(newSessionAction({ id: 'a2', text: 'Book the room', type: 'new', authorId: 'fac', now })).toMatchObject({
      type: 'new',
      linkedTicketId: undefined,
      authorId: 'fac'
    });
  });
});

describe('applyRewording: a rewording chosen for an action', () => {
  it('replaces the text and keeps the first one, and the votes, through a second rewording', () => {
    const draft = action();
    applyRewording(draft, '  Share the release calendar every Monday ');
    expect(draft).toMatchObject({ text: 'Share the release calendar every Monday', originalText: 'Communicate better' });
    expect(draft.proposalVotes).toEqual({ p1: 'up', p2: 'down' });

    applyRewording(draft, 'Add the release dates to the team wiki');
    expect(draft).toMatchObject({ text: 'Add the release dates to the team wiki', originalText: 'Communicate better' });
  });

  it('changes nothing for an empty rewording or the same text', () => {
    for (const text of ['', '   ', 'Communicate better']) {
      const draft = action();
      applyRewording(draft, text);
      expect(draft).toEqual(action());
    }
  });

  it('reads a rewording back to the first text as going back to it', () => {
    const draft = action({ text: 'Share the release calendar', originalText: 'Communicate better' });
    applyRewording(draft, 'Communicate better');
    expect(draft.text).toBe('Communicate better');
    expect(draft).not.toHaveProperty('originalText');
  });
});

describe('restoreOriginalText: back to the first text', () => {
  it('puts the first text back, forgets it, and keeps the votes', () => {
    const draft = action({ text: 'Share the release calendar', originalText: 'Communicate better' });
    restoreOriginalText(draft);
    expect(draft.text).toBe('Communicate better');
    expect(draft).not.toHaveProperty('originalText');
    expect(draft.proposalVotes).toEqual({ p1: 'up', p2: 'down' });
  });

  it('changes nothing for an action with no first text worth going back to', () => {
    for (const originalText of [undefined, '', '   ', 42 as unknown as string]) {
      const draft = action({ originalText });
      const before = structuredClone(draft);
      restoreOriginalText(draft);
      expect(draft).toEqual(before);
    }
  });
});

describe('mayRewordAction: who is offered the rewording and the way back', () => {
  it('offers them to the facilitator and to the author, to no one else', () => {
    expect(mayRewordAction(action({ authorId: 'p1' }), 'fac', true)).toBe(true);
    expect(mayRewordAction(action({ authorId: 'p1' }), 'p1', false)).toBe(true);
    expect(mayRewordAction(action({ authorId: 'p1' }), 'p2', false)).toBe(false);
    // An action added before 49.0 names no author: the facilitator alone.
    expect(mayRewordAction(action(), 'p1', false)).toBe(false);
    expect(mayRewordAction(action({ authorId: '' }), '', false)).toBe(false);
  });
});
