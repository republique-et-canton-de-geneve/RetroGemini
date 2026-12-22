import { describe, expect, it } from 'vitest';
import {
  mergeRemoteRetroSession,
  registerOwnRetroChanges,
  type OwnChangeLedger,
  type PendingCreation,
} from '../components/session/mergeRemoteSession';
import type { RetroSession } from '../types';

/**
 * The opening question in the own-change ledger (docs/agents/mood.md,
 * docs/agents/realtime.md). An answer to a question other than the sprint one
 * is the viewer's own slice of `moodAnswers`, claimed as `happiness` is; the
 * question is the facilitator's setting, claimed as the other settings are,
 * and only while the viewer facilitates. A heal that lost either took it back
 * a round trip later.
 */

const ME = 'me';
const NOW = 1_000_000;

const retro = (fields: Partial<RetroSession> = {}, settings: Partial<RetroSession['settings']> = {}): RetroSession => ({
  id: 's1',
  teamId: 't1',
  name: 'Retro',
  date: '2026-01-01',
  status: 'IN_PROGRESS',
  phase: 'WELCOME',
  participants: [],
  icebreakerQuestion: 'q',
  columns: [],
  settings: { isAnonymous: false, maxVotes: 3, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false, timerSeconds: 0, timerRunning: false, timerInitial: 0, ...settings },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...fields,
});

const claiming = (before: RetroSession, after: RetroSession, isFacilitator = false): OwnChangeLedger => {
  const ledger: OwnChangeLedger = new Map();
  registerOwnRetroChanges(ledger, before, after, ME, NOW, { isFacilitator });
  return ledger;
};

const merge = (
  incoming: RetroSession,
  prev: RetroSession,
  ownChanges: OwnChangeLedger = new Map(),
  { now = NOW, facilitates }: { now?: number; facilitates?: (session: RetroSession) => boolean } = {}
) =>
  mergeRemoteRetroSession(
    incoming,
    prev,
    { currentUserId: ME, preserveIcebreaker: false, editingGroupId: null, ownChanges, now, ...(facilitates ? { facilitates } : {}) },
    new Map<string, PendingCreation>()
  );

describe('an own answer to another question, as the merge sees it', () => {
  const asked = { moodQuestion: 'energy' };

  it('is claimed when the viewer’s own answers change, and never for someone else’s', () => {
    const before = retro({ moodAnswers: { you: { energy: 2 } } }, asked);
    expect([...claiming(before, retro({ moodAnswers: { you: { energy: 2 }, me: { energy: 4 } } }, asked)).keys()]).toEqual(['moodAnswer']);
    expect(claiming(before, retro({ moodAnswers: { you: { energy: 5 } } }, asked)).size).toBe(0);
    // The same answers written in another order are no change.
    const mine = retro({ moodAnswers: { me: { energy: 4, safety: 2 } } }, asked);
    expect(claiming(mine, retro({ moodAnswers: { me: { safety: 2, energy: 4 } } }, asked)).size).toBe(0);
  });

  it('answers a heal that lost it with the local answer, and everyone else’s as the server has them', () => {
    const answered = retro({ moodAnswers: { me: { energy: 4 } } }, asked);
    const ownChanges = claiming(retro({}, asked), answered);
    const healed = retro({ moodAnswers: { you: { energy: 1 } } }, asked);

    const { merged, divergent } = merge(healed, answered, ownChanges);

    expect(merged.moodAnswers).toEqual({ you: { energy: 1 }, me: { energy: 4 } });
    expect(divergent).toBe(true);
  });

  it('drops the claim once the server holds the answer, and takes the server’s word after that', () => {
    const answered = retro({ moodAnswers: { me: { energy: 4 } } }, asked);
    const ownChanges = claiming(retro({}, asked), answered);

    const confirmed = merge(answered, answered, ownChanges);
    expect(confirmed.divergent).toBe(false);
    expect(ownChanges.size).toBe(0);

    // My other browser answered since: this one follows it rather than argue.
    const elsewhere = retro({ moodAnswers: { me: { energy: 2 } } }, asked);
    expect(merge(elsewhere, confirmed.merged, ownChanges).merged.moodAnswers).toEqual({ me: { energy: 2 } });
  });

  it('stops re-asserting it once the claim has expired', () => {
    const answered = retro({ moodAnswers: { me: { energy: 4 } } }, asked);
    const ownChanges = claiming(retro({}, asked), answered);
    const { merged, divergent } = merge(retro({}, asked), answered, ownChanges, { now: NOW + 61_000 });
    expect(merged.moodAnswers).toBeUndefined();
    expect(divergent).toBe(false);
  });
});

describe('the opening question, as the merge sees it', () => {
  it('is claimed by the facilitator who chose it, and by nobody else', () => {
    const before = retro();
    const after = retro({}, { moodQuestion: 'safety' });
    expect([...claiming(before, after, true).keys()]).toEqual(['setting:moodQuestion']);
    expect(claiming(before, after, false).size).toBe(0);
    // Absent and the sprint question are the same question.
    expect(claiming(retro(), retro({}, { moodQuestion: 'sprint' }), true).size).toBe(0);
  });

  it('answers a heal that lost the facilitator’s choice with it, and the rest of the server’s settings', () => {
    const chosen = retro({}, { moodQuestion: 'safety' });
    const ownChanges = claiming(retro(), chosen, true);
    const healed = retro({}, { revealHappiness: false, timerSeconds: 120 });

    const { merged, divergent } = merge(healed, chosen, ownChanges);

    expect(merged.settings.moodQuestion).toBe('safety');
    expect(merged.settings.timerSeconds).toBe(120);
    expect(divergent).toBe(true);
  });

  it('re-asserts a return to the sprint question as no setting', () => {
    const back = retro();
    const ownChanges = claiming(retro({}, { moodQuestion: 'workload' }), back, true);
    const { merged, divergent } = merge(retro({}, { moodQuestion: 'workload' }), back, ownChanges);
    expect(merged.settings.moodQuestion ?? 'sprint').toBe('sprint');
    expect(divergent).toBe(true);
  });

  it('takes the server’s question on every screen that did not choose it', () => {
    const { merged, divergent } = merge(retro({}, { moodQuestion: 'confidence' }), retro());
    expect(merged.settings.moodQuestion).toBe('confidence');
    expect(divergent).toBe(false);
  });

  it('is no longer re-asserted once the viewer no longer facilitates the session', () => {
    const chosen = retro({}, { moodQuestion: 'safety' });
    const ownChanges = claiming(retro(), chosen, true);
    const { merged, divergent } = merge(retro(), chosen, ownChanges, { facilitates: () => false });
    expect(merged.settings.moodQuestion).toBeUndefined();
    expect(divergent).toBe(false);
    expect(ownChanges.has('setting:moodQuestion')).toBe(false);
  });
});
