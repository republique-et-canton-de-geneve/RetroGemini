import { describe, expect, it } from 'vitest';
import {
  ACTION_DISPLAY_FIELDS,
  recordStateIsNewer,
  stampActionStateChange,
  stampActionStateChanges,
  withoutDisplayFields
} from '../utils/actionState.js';
import type { ActionItem } from '../types';

/**
 * The rules of an action's copies (docs/agents/data-persistence.md →
 * *Copies of an action*): what a display copy adds and the record never
 * stores, and which copy's state is the newer.
 */

const action = (overrides: Record<string, unknown> = {}): ActionItem => ({
  id: 'a1', text: 'Pair more', assigneeId: null, done: false, type: 'new', proposalVotes: {}, ...overrides
}) as ActionItem;

describe('a display copy', () => {
  it('drops the fields a screen adds for display, and nothing else', () => {
    expect(ACTION_DISPLAY_FIELDS).toEqual(['originRetro', 'originDate', 'contextText']);
    const copy = action({ originRetro: 'Sprint 3', originDate: '10.01.2026', contextText: 'Card', impactRatings: { u1: 3 } });
    expect(withoutDisplayFields(copy)).toEqual(action({ impactRatings: { u1: 3 } }));
    expect(withoutDisplayFields(null)).toBeNull();
  });
});

describe("an action's state, between the record and a session", () => {
  const at = (minute: number) => new Date(2026, 11, 20, 10, minute).toISOString();

  it("lets the record's state stand unless the session's is newer", () => {
    // Neither stamped (both from before the stamp): the record, as before.
    expect(recordStateIsNewer(action(), action())).toBe(true);
    expect(recordStateIsNewer(action({ stateChangedAt: at(5) }), action())).toBe(false);
    expect(recordStateIsNewer(action(), action({ stateChangedAt: at(5) }))).toBe(true);
    expect(recordStateIsNewer(action({ stateChangedAt: at(5) }), action({ stateChangedAt: at(9) }))).toBe(true);
    expect(recordStateIsNewer(action({ stateChangedAt: at(9) }), action({ stateChangedAt: at(5) }))).toBe(false);
    // A stamp that is no date counts as none.
    expect(recordStateIsNewer(action({ stateChangedAt: 'soon' }), action())).toBe(true);
    expect(recordStateIsNewer(action({ stateChangedAt: 42 }), action())).toBe(true);
  });

  it('stamps the actions whose state a write changed, and only those', () => {
    const now = at(30);
    const kept = action({ id: 'kept', stateChangedAt: at(1) });
    const before = [kept, action({ id: 'assigned' }), action({ id: 'closed' }), action({ id: 'renamed' })];
    const after = [
      kept,
      action({ id: 'assigned', assigneeId: 'u2' }),
      action({ id: 'closed', done: true }),
      action({ id: 'renamed', text: 'Pair every day' }),
      action({ id: 'new' })
    ];
    const stamped = stampActionStateChanges(before, after, now);
    expect(stamped.map(a => [a.id, a.stateChangedAt])).toEqual([
      ['kept', at(1)], ['assigned', now], ['closed', now], ['renamed', now], ['new', now]
    ]);
    expect(stamped[0]).toBe(kept);
    // A list that is not one is left as it is.
    expect(stampActionStateChanges(before, undefined, now)).toBeUndefined();
    expect(stampActionStateChanges(undefined, [action()], now)[0].stateChangedAt).toBe(now);
  });
});

describe('one action written back', () => {
  const now = new Date(2026, 11, 20, 10, 30).toISOString();

  it('is stamped when its state changed, and returned as it is otherwise', () => {
    const stored = action({ stateChangedAt: new Date(2026, 11, 20, 10, 1).toISOString() });
    const same = action({ stateChangedAt: stored.stateChangedAt, impactRatings: { u1: 3 } });
    expect(stampActionStateChange(stored, same, now)).toBe(same);
    expect(stampActionStateChange(stored, action({ done: true }), now)).toMatchObject({ done: true, stateChangedAt: now });
    expect(stampActionStateChange(stored, action({ assigneeId: 'u2' }), now).stateChangedAt).toBe(now);
    expect(stampActionStateChange(undefined, action(), now).stateChangedAt).toBe(now);
    expect(stampActionStateChange(stored, null, now)).toBeNull();
  });
});

describe('a session opened with an older cache', () => {
  // Session.tsx reconciles a session's actions with the browser's cache of
  // the team record on opening; the cache is refreshed only on entering the
  // Dashboard.
  it("keeps the session's newer assignment, and takes the record's newer change", async () => {
    const { applyTeamActionState, stampSessionActionChanges, teamActionState } = await import('../components/session/teamActionState');
    const record = action({ assigneeId: null, text: 'Pair more' });
    const before = { actions: [action()] };
    const after = { actions: [action({ assigneeId: 'u2' })] };
    stampSessionActionChanges(before, after, new Date(2026, 11, 20, 10, 5).toISOString());
    const assigned = after.actions[0] as never;

    // The cache predates the assignment: the session's stands.
    expect(applyTeamActionState(assigned, teamActionState(record as never))).toMatchObject({ assigneeId: 'u2' });
    // A change made on the Dashboard after it: the record's wins.
    const renamed = { ...record, text: 'Pair every day', assigneeId: 'u3', stateChangedAt: new Date(2026, 11, 20, 10, 9).toISOString() };
    expect(applyTeamActionState(assigned, teamActionState(renamed as never))).toMatchObject({ assigneeId: 'u3', text: 'Pair every day' });
    // Snapshots are stamped; the facilitator's closed-actions snapshot is not.
    const retroBefore = { openActionsSnapshot: [action()], closedActionsSnapshot: [action()] };
    const retroAfter = { openActionsSnapshot: [action({ done: true })], closedActionsSnapshot: [action({ done: true })] };
    stampSessionActionChanges(retroBefore as never, retroAfter as never, 'now');
    expect(retroAfter.openActionsSnapshot[0]).toHaveProperty('stateChangedAt', 'now');
    expect(retroAfter.closedActionsSnapshot[0]).not.toHaveProperty('stateChangedAt');
  });
});
