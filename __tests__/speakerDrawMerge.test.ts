import { describe, expect, it } from 'vitest';
import {
  mergeRemoteRetroSession,
  registerOwnRetroChanges,
  type OwnChangeLedger,
  type PendingCreation,
} from '../components/session/mergeRemoteSession';
import type { RetroSession, SpeakerDraw } from '../types';

/**
 * Who answers the icebreaker is facilitator-only content (sessionGuard.js),
 * written one click at a time like the facilitator's settings. Two quick draws
 * are two writes from one revision: the server keeps the first and heals the
 * second away, and without a claim the screen jumped back to the first name a
 * round-trip later, the second turn lost. The claim follows the review
 * summary's (mergeRemoteSession.test.ts).
 */

const ME = 'me';
const NOW = 1_000_000;

const retro = (speakerDraw?: SpeakerDraw, rev?: number): RetroSession => ({
  id: 's1',
  teamId: 't1',
  name: 'Retro',
  date: '2026-01-01',
  status: 'IN_PROGRESS',
  phase: 'ICEBREAKER',
  participants: [],
  icebreakerQuestion: 'q',
  columns: [],
  settings: { isAnonymous: false, maxVotes: 3, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false, timerSeconds: 0, timerRunning: false, timerInitial: 0 },
  tickets: [],
  groups: [],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: [],
  ...(speakerDraw ? { speakerDraw } : {}),
  ...(rev === undefined ? {} : { _rev: rev }),
});

const first: SpeakerDraw = { currentId: 'alice', drawnIds: ['alice'], round: 1 };
const second: SpeakerDraw = { currentId: 'bob', drawnIds: ['alice', 'bob'], round: 1 };

const claiming = (before: RetroSession, after: RetroSession, isFacilitator: boolean): OwnChangeLedger => {
  const ledger: OwnChangeLedger = new Map();
  registerOwnRetroChanges(ledger, before, after, ME, NOW, { isFacilitator });
  return ledger;
};

const merge = (incoming: RetroSession, prev: RetroSession, ownChanges: OwnChangeLedger = new Map(), now = NOW) =>
  mergeRemoteRetroSession(
    incoming,
    prev,
    { currentUserId: ME, preserveIcebreaker: false, editingGroupId: null, ownChanges, now },
    new Map<string, PendingCreation>()
  );

describe('the draw of who answers the icebreaker, as the merge sees it', () => {
  it('is claimed by the facilitator who drew, and by nobody else', () => {
    expect([...claiming(retro(first), retro(second), true).keys()]).toEqual(['speakerDraw']);
    expect(claiming(retro(first), retro(second), false).size).toBe(0);
    expect(claiming(retro(first), retro({ ...first, drawnIds: [...first.drawnIds] }), true).size).toBe(0);
  });

  it('answers a heal that lost the latest draw with the local draw, and the rest of the server’s state', () => {
    const drawn = retro(second);
    const ownChanges = claiming(retro(first), drawn, true);
    const healed = { ...retro(first), icebreakerQuestion: 'A new question' };

    const { merged, divergent } = merge(healed, drawn, ownChanges);

    expect(merged.speakerDraw).toEqual(second);
    expect(merged.icebreakerQuestion).toBe('A new question');
    expect(divergent).toBe(true);
  });

  it('drops the claim once the server holds the draw, and takes the server’s word after that', () => {
    const drawn = retro(second);
    const ownChanges = claiming(retro(first), drawn, true);

    const confirmed = merge(retro(second), drawn, ownChanges);
    expect(confirmed.divergent).toBe(false);
    expect(ownChanges.size).toBe(0);

    const third: SpeakerDraw = { currentId: 'carol', drawnIds: ['alice', 'bob', 'carol'], round: 1 };
    expect(merge(retro(third), confirmed.merged, ownChanges).merged.speakerDraw).toEqual(third);
  });

  it('takes the server’s draw on every screen that did not draw', () => {
    const { merged, divergent } = merge(retro(second), retro(first));
    expect(merged.speakerDraw).toEqual(second);
    expect(divergent).toBe(false);
  });

  it('never takes the draw back to a state older than the one on screen', () => {
    const { merged, divergent } = merge(retro(first, 7), retro(second, 8));
    expect(merged.speakerDraw).toEqual(second);
    expect(divergent).toBe(false);
  });

  it('stops re-asserting it once the claim has expired', () => {
    const drawn = retro(second);
    const ownChanges = claiming(retro(first), drawn, true);
    const { merged, divergent } = merge(retro(first), drawn, ownChanges, NOW + 61_000);
    expect(merged.speakerDraw).toEqual(first);
    expect(divergent).toBe(false);
  });
});
