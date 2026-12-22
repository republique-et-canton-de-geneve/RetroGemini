import { describe, expect, it } from 'vitest';
import {
  mergeRemoteRetroSession,
  registerOwnRetroChanges,
  type OwnChangeLedger,
  type PendingCreation,
} from '../components/session/mergeRemoteSession';
import { resetAllVotes } from '../utils/voteOptions';
import type { RetroSession, RetroSettings } from '../types';

/**
 * The facilitator's reset of everyone's votes, and the board options'
 * settings, in the own-change ledger (mergeRemoteSession.ts,
 * boardOptions/voteResetLedger.ts, docs/agents/realtime.md).
 *
 * A reset is one write from one revision, like every click of the
 * facilitator's: a teammate's vote landing first had it refused, and the heal
 * put every vote back, the teammates' included, since the facilitator claims
 * none of theirs. The facilitator's client claims the reset itself (the vote
 * round) and re-applies it until the server holds it; every other screen reads
 * a new round as the votes taken back on purpose, and drops its own
 * unconfirmed votes and finished mark rather than re-sending them.
 */

const FAC = 'fac';
const BOB = 'bob';
const NOW = 1_000_000;

const baseSettings: RetroSettings = {
  isAnonymous: false, maxVotes: 3, oneVotePerTicket: false, revealBrainstorm: true, revealHappiness: false, revealRoti: false,
  timerSeconds: 0, timerRunning: false, timerInitial: 0,
};

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 's1',
  teamId: 't1',
  name: 'Retro',
  date: '2026-12-20',
  status: 'IN_PROGRESS',
  phase: 'VOTE',
  participants: [],
  icebreakerQuestion: 'q',
  columns: [{ id: 'col', title: 'Went well', color: 'bg-emerald-500', border: 'border-emerald-500', icon: 'thumb_up', text: 'text-emerald-700', ring: 'ring-emerald-300' }],
  settings: { ...baseSettings },
  tickets: [
    { id: 'a', colId: 'col', text: 'Card a', authorId: BOB, groupId: null, votes: [BOB, FAC] },
    { id: 'b', colId: 'col', text: 'Card b', authorId: FAC, groupId: 'g', votes: [BOB] },
  ],
  groups: [{ id: 'g', title: 'Group g', colId: 'col', votes: ['carol'] }],
  actions: [],
  happiness: {},
  roti: {},
  finishedUsers: ['carol', FAC],
  autoFinishedUsers: ['carol'],
  ...overrides,
});

const reset = (session: RetroSession): RetroSession => {
  const next = structuredClone(session);
  resetAllVotes(next);
  return next;
};

const claiming = (before: RetroSession, after: RetroSession, userId: string, isFacilitator: boolean): OwnChangeLedger => {
  const ledger: OwnChangeLedger = new Map();
  registerOwnRetroChanges(ledger, before, after, userId, NOW, { isFacilitator });
  return ledger;
};

const merge = (
  incoming: RetroSession,
  prev: RetroSession,
  userId: string,
  ownChanges: OwnChangeLedger = new Map(),
  { now = NOW, facilitates }: { now?: number; facilitates?: (s: RetroSession) => boolean } = {},
) => mergeRemoteRetroSession(
  incoming,
  prev,
  { currentUserId: userId, preserveIcebreaker: false, editingGroupId: null, ownChanges, now, facilitates },
  new Map<string, PendingCreation>(),
);

const allVotes = (session: RetroSession) => [...session.tickets.map((t) => t.votes), ...session.groups.map((g) => g.votes)];

describe('the facilitator’s reset of everyone’s votes, as the merge sees it', () => {
  it('is claimed by the facilitator who reset, and by nobody else', () => {
    const before = retro();
    expect([...claiming(before, reset(before), FAC, true).keys()]).toContain('voteRound');
    expect([...claiming(before, reset(before), BOB, false).keys()]).not.toContain('voteRound');
  });

  it('answers a heal that lost the reset with the reset, over the server’s newer votes and the rest of its state', () => {
    const before = retro();
    const afterReset = reset(before);
    const ownChanges = claiming(before, afterReset, FAC, true);
    // Bob's vote landed first; carol wrote a card meanwhile.
    const healed = retro({
      tickets: [
        ...before.tickets.map((t) => (t.id === 'a' ? { ...t, votes: [...t.votes, BOB] } : t)),
        { id: 'c', colId: 'col', text: 'Card c', authorId: 'carol', groupId: null, votes: [] },
      ],
      finishedUsers: ['carol', FAC, BOB],
    });

    const { merged, divergent } = merge(healed, afterReset, FAC, ownChanges);

    expect(allVotes(merged)).toEqual([[], [], [], []]);
    expect(merged.finishedUsers).toEqual([]);
    expect(merged.autoFinishedUsers).toEqual([]);
    expect(merged.voteRound).toBe(1);
    expect(merged.tickets.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(divergent).toBe(true);
  });

  it('drops the claim once the server holds the reset, and takes the server’s word after that', () => {
    const before = retro();
    const afterReset = reset(before);
    const ownChanges = claiming(before, afterReset, FAC, true);

    const confirmed = merge(afterReset, afterReset, FAC, ownChanges);
    expect(confirmed.divergent).toBe(false);
    expect(ownChanges.has('voteRound')).toBe(false);

    // Bob votes again after the reset: his vote stays.
    const voted = structuredClone(afterReset);
    voted.tickets[0].votes = [BOB];
    const later = merge(voted, confirmed.merged, FAC, ownChanges);
    expect(later.merged.tickets[0].votes).toEqual([BOB]);
    expect(later.divergent).toBe(false);
  });

  it('never takes the round back below the server’s: another reset there settles the claim', () => {
    const before = retro();
    const afterReset = reset(before);
    const ownChanges = claiming(before, afterReset, FAC, true);
    const resetTwice = reset(afterReset);
    resetTwice.tickets[0].votes = [BOB];

    const { merged, divergent } = merge(resetTwice, afterReset, FAC, ownChanges);

    expect(merged.voteRound).toBe(2);
    expect(merged.tickets[0].votes).toEqual([BOB]);
    expect(divergent).toBe(false);
    expect(ownChanges.has('voteRound')).toBe(false);
  });

  it('stops re-asserting it once the claim has expired, or once the user no longer facilitates', () => {
    const before = retro();
    const afterReset = reset(before);

    const expired = merge(before, afterReset, FAC, claiming(before, afterReset, FAC, true), { now: NOW + 61_000 });
    expect(expired.merged.voteRound).toBeUndefined();
    expect(expired.merged.tickets[0].votes).toEqual([BOB, FAC]);

    const handedOn = merge(before, afterReset, FAC, claiming(before, afterReset, FAC, true), { facilitates: () => false });
    expect(handedOn.merged.voteRound).toBeUndefined();
    expect(handedOn.merged.tickets[0].votes).toEqual([BOB, FAC]);
  });
});

// The facilitator votes, or presses "I'm finished", right after a reset the
// server refused (a teammate's vote landed first). Re-applying the reset took
// those back as well, and the re-sent state then settled their claims as none:
// the vote was gone without a word.
describe('what the facilitator does after their own reset, before the server holds it', () => {
  const afterOwnReset = () => {
    const before = retro();
    const afterReset = reset(before);
    return { before, afterReset, ownChanges: claiming(before, afterReset, FAC, true) };
  };
  const doing = (afterReset: RetroSession, ownChanges: OwnChangeLedger, change: (s: RetroSession) => void) => {
    const after = structuredClone(afterReset);
    change(after);
    registerOwnRetroChanges(ownChanges, afterReset, after, FAC, NOW, { isFacilitator: true });
    return after;
  };
  // Bob's vote landed first, so the server still holds every vote from before.
  const healed = (before: RetroSession) =>
    retro({ tickets: before.tickets.map((t) => (t.id === 'a' ? { ...t, votes: [...t.votes, BOB] } : t)) });

  it('keeps their own votes cast since, over the re-applied reset, and re-sends them', () => {
    const { before, afterReset, ownChanges } = afterOwnReset();
    const afterVote = doing(afterReset, ownChanges, (s) => {
      s.tickets[0].votes = [FAC];
      s.groups[0].votes = [FAC];
    });

    const { merged, divergent } = merge(healed(before), afterVote, FAC, ownChanges);

    expect(merged.voteRound).toBe(1);
    expect(allVotes(merged)).toEqual([[FAC], [], [FAC]]);
    expect(divergent).toBe(true);
    expect([...ownChanges.keys()]).toEqual(expect.arrayContaining(['voteRound', 'ticketVotes:a', 'groupVotes:g']));
  });

  it('keeps their own finished mark set since', () => {
    const { before, afterReset, ownChanges } = afterOwnReset();
    const afterFinish = doing(afterReset, ownChanges, (s) => {
      s.tickets[0].votes = [FAC, FAC, FAC];
      s.finishedUsers = [FAC];
      s.autoFinishedUsers = [FAC];
    });

    const { merged } = merge(healed(before), afterFinish, FAC, ownChanges);

    expect(merged.tickets[0].votes).toEqual([FAC, FAC, FAC]);
    expect(merged.finishedUsers).toEqual([FAC]);
    expect(merged.autoFinishedUsers).toEqual([FAC]);
  });

  it('settles every claim once the server holds the reset and what came after it', () => {
    const { before, afterReset, ownChanges } = afterOwnReset();
    const afterVote = doing(afterReset, ownChanges, (s) => {
      s.tickets[0].votes = [FAC];
      s.finishedUsers = [FAC];
    });
    const resent = merge(healed(before), afterVote, FAC, ownChanges).merged;

    const confirmed = merge(structuredClone(resent), resent, FAC, ownChanges);

    expect(confirmed.divergent).toBe(false);
    expect(confirmed.merged.tickets[0].votes).toEqual([FAC]);
    expect(confirmed.merged.finishedUsers).toEqual([FAC]);
    expect(ownChanges.size).toBe(0);
  });

  it('keeps them when the server’s next state refuses the re-sent one again', () => {
    const { before, afterReset, ownChanges } = afterOwnReset();
    const afterVote = doing(afterReset, ownChanges, (s) => {
      s.tickets[0].votes = [FAC];
    });
    const resent = merge(healed(before), afterVote, FAC, ownChanges).merged;

    // Another of the facilitator's screens reset first: the server holds the
    // round, but not the vote this screen re-sent.
    const elsewhere = reset(before);
    const { merged, divergent } = merge(elsewhere, resent, FAC, ownChanges);

    expect(merged.voteRound).toBe(1);
    expect(merged.tickets[0].votes).toEqual([FAC]);
    expect(divergent).toBe(true);
  });

  it('lets them go with the rest when the server’s vote model tightened meanwhile', () => {
    const { before, afterReset, ownChanges } = afterOwnReset();
    const afterVote = doing(afterReset, ownChanges, (s) => {
      s.tickets[0].votes = [FAC];
      s.finishedUsers = [FAC];
    });
    const closed = healed(before);
    closed.settings = { ...closed.settings, votingDisabled: true };

    const { merged } = merge(closed, afterVote, FAC, ownChanges);

    expect(merged.voteRound).toBe(1);
    expect(allVotes(merged)).toEqual([[], [], []]);
    expect(merged.finishedUsers).toEqual([]);
    expect(ownChanges.has('ticketVotes:a')).toBe(false);
    expect(ownChanges.has('finished')).toBe(false);
  });
});

describe('a teammate’s screen when the reset arrives', () => {
  it('drops its own unconfirmed vote and finished mark instead of re-sending them', () => {
    const before = retro();
    // Bob votes once more and presses "I'm finished"; neither is confirmed.
    const mine = structuredClone(before);
    mine.tickets[0].votes = [...mine.tickets[0].votes, BOB];
    mine.finishedUsers = [...mine.finishedUsers, BOB];
    const ownChanges = claiming(before, mine, BOB, false);
    expect([...ownChanges.keys()]).toEqual(expect.arrayContaining(['ticketVotes:a', 'finished']));

    const { merged, divergent } = merge(reset(before), mine, BOB, ownChanges);

    expect(allVotes(merged)).toEqual([[], [], []]);
    expect(merged.finishedUsers).toEqual([]);
    expect(divergent).toBe(false);
    expect(ownChanges.size).toBe(0);
  });

  it('keeps re-sending an own vote that lost an ordinary race, with no reset', () => {
    const before = retro();
    const mine = structuredClone(before);
    mine.tickets[0].votes = [...mine.tickets[0].votes, BOB];
    const ownChanges = claiming(before, mine, BOB, false);

    const { merged, divergent } = merge(retro({ name: 'Renamed' }), mine, BOB, ownChanges);

    expect(merged.tickets[0].votes).toEqual([FAC, BOB, BOB]);
    expect(divergent).toBe(true);
  });
});

// With two pods, a broadcast another pod sent before the reset can arrive
// through the adapter after the screen has seen the reset (realtime.md). Read
// as a reset of its own, it dropped every claim and put the pre-reset votes and
// round back on screen; the next state then moved the round on again, and a
// vote cast since, refused meanwhile, was never re-sent.
describe('a state older than the one on screen, from before a reset the screen has seen', () => {
  it('neither takes the round back nor settles or drops a vote cast since, which the next heal re-sends', () => {
    const before = retro({ _rev: 3 });
    const afterReset = { ...reset(before), _rev: 5 };
    // Bob votes on a again, as he did before the reset; his write is refused.
    const mine = structuredClone(afterReset);
    mine.tickets[0].votes = [BOB];
    const ownChanges = claiming(afterReset, mine, BOB, false);
    expect([...ownChanges.keys()]).toEqual(['ticketVotes:a']);

    const late = merge(before, mine, BOB, ownChanges);

    expect(late.merged.voteRound).toBe(1);
    expect(allVotes(late.merged)).toEqual([[BOB], [], []]);
    expect(late.merged.finishedUsers).toEqual([]);
    expect(late.divergent).toBe(false);
    expect(ownChanges.has('ticketVotes:a')).toBe(true);

    // The heal of the refused vote: the reset, without Bob's vote.
    const healed = merge({ ...afterReset, _rev: 6 }, late.merged, BOB, ownChanges);

    expect(healed.merged.voteRound).toBe(1);
    expect(healed.merged.tickets[0].votes).toEqual([BOB]);
    expect(healed.divergent).toBe(true);
  });

  it('never settles the facilitator’s own reset, which the heal of a lost race still re-applies', () => {
    const atFive = retro({ _rev: 5 });
    const afterReset = reset(atFive);
    const ownChanges = claiming(atFive, afterReset, FAC, true);

    const late = merge(retro({ _rev: 3 }), afterReset, FAC, ownChanges);
    expect(late.merged.voteRound).toBe(1);
    expect(ownChanges.has('voteRound')).toBe(true);

    // Bob's vote landed first: the reset was refused.
    const lost = retro({ _rev: 6, tickets: atFive.tickets.map((t) => (t.id === 'a' ? { ...t, votes: [...t.votes, BOB] } : t)) });
    const healed = merge(lost, late.merged, FAC, ownChanges);
    expect(healed.merged.voteRound).toBe(1);
    expect(allVotes(healed.merged)).toEqual([[], [], []]);
    expect(healed.divergent).toBe(true);
  });

  it('still reads a newer state whose round is lower as the server’s word', () => {
    const before = retro({ _rev: 5 });
    const afterReset = reset(before);
    const ownChanges = claiming(before, afterReset, FAC, true);

    const handedOn = merge({ ...before, _rev: 6 }, afterReset, FAC, ownChanges, { facilitates: () => false });

    expect(handedOn.merged.voteRound).toBeUndefined();
    expect(handedOn.merged.tickets[0].votes).toEqual([BOB, FAC]);
    expect(handedOn.merged.finishedUsers).toEqual(['carol', FAC]);
  });
});

describe('the board options’ settings, as the merge sees them', () => {
  it('re-asserts the facilitator’s "every vote" and Discuss choice that a heal took back', () => {
    const before = retro();
    const chosen = retro({ settings: { ...baseSettings, mustCastAllVotes: true, discussScope: 'top', discussTopCount: 5 } });
    const ownChanges = claiming(before, chosen, FAC, true);
    expect([...ownChanges.keys()]).toEqual(expect.arrayContaining(['setting:mustCastAllVotes', 'setting:discussScope', 'setting:discussTopCount']));

    const { merged, divergent } = merge(retro({ name: 'Renamed' }), chosen, FAC, ownChanges);

    expect(merged.settings).toMatchObject({ mustCastAllVotes: true, discussScope: 'top', discussTopCount: 5 });
    expect(merged.name).toBe('Renamed');
    expect(divergent).toBe(true);
  });

  it('reads an unset choice as the default, so nothing is claimed for writing it', () => {
    const before = retro();
    const same = retro({ settings: { ...baseSettings, mustCastAllVotes: false, discussScope: 'all' } });
    expect(claiming(before, same, FAC, true).size).toBe(0);
  });

  it('claims nothing for a participant, whose screen takes the server’s choice', () => {
    const before = retro();
    const chosen = retro({ settings: { ...baseSettings, mustCastAllVotes: true } });
    expect(claiming(before, chosen, BOB, false).size).toBe(0);
    expect(merge(before, chosen, BOB).merged.settings.mustCastAllVotes).toBeUndefined();
  });
});
