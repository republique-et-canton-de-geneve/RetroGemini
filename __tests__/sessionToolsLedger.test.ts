import { describe, it, expect } from 'vitest';
import {
  mergeRemoteRetroSession,
  mergeRemoteHealthCheckSession,
  registerOwnRetroChanges,
  registerOwnHealthCheckChanges,
  OwnChangeLedger,
  PendingCreation
} from '../components/session/mergeRemoteSession';
import type { HealthCheckSession, RetroSession, SessionKudos, SessionPoll } from '../types';

/**
 * Each person's own kudos, polls and answers survive a healed snapshot
 * (docs/agents/realtime.md, the own-change ledger; docs/agents/session-tools.md),
 * in a retrospective and in a health check alike, and so do a poll's controls
 * and the facilitator's kudos switch. What others did is never touched: a
 * poll someone else deleted stays deleted, and closing is final.
 */

const ME = 'me';
const OTHER = 'other';
const NOW = 1_000_000;

const retro = (overrides: Partial<RetroSession> = {}): RetroSession => ({
  id: 's1',
  teamId: 't1',
  name: 'Retro',
  date: '2026-01-01',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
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
  ...overrides
});

const check = (overrides: Partial<HealthCheckSession> = {}): HealthCheckSession => ({
  id: 'h1',
  teamId: 't1',
  name: 'HC',
  date: '2026-01-01',
  status: 'IN_PROGRESS',
  phase: 'SURVEY',
  templateId: 'tpl',
  templateName: 'Default',
  dimensions: [],
  participants: [],
  settings: { isAnonymous: false, revealRoti: false },
  ratings: {},
  actions: [],
  roti: {},
  finishedUsers: [],
  ...overrides
});

const kudos = (id: string, fromId: string, toId: string): SessionKudos => ({ id, kind: 'thanks', fromId, toId, createdAt: 1 });

const poll = (id: string, extra: Partial<SessionPoll> = {}): SessionPoll => ({
  id,
  authorId: OTHER,
  question: `Question ${id}`,
  preset: 'yesNo',
  options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
  createdAt: 1,
  ...extra
});

const retroCtx = (ownChanges: OwnChangeLedger, extra: Record<string, unknown> = {}) => ({
  currentUserId: ME, preserveIcebreaker: false, editingGroupId: null, ownChanges, now: NOW + 10, ...extra
});
const checkCtx = (ownChanges: OwnChangeLedger, extra: Record<string, unknown> = {}) => ({ currentUserId: ME, ownChanges, now: NOW + 10, ...extra });
const noPending = () => new Map<string, PendingCreation>();

describe('kudos in the own-change ledger', () => {
  it('re-adds my kudos to a broadcast that lost it, beside everyone else’s, until the server carries it', () => {
    const before = retro({ kudos: [kudos('k0', OTHER, ME)] });
    const after = retro({ kudos: [kudos('k0', OTHER, ME), kudos('k1', ME, OTHER)] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);

    const healed = retro({ kudos: [kudos('k0', OTHER, ME), kudos('k2', OTHER, ME)] });
    const { merged, divergent } = mergeRemoteRetroSession(healed, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.kudos?.map((entry) => entry.id)).toEqual(['k0', 'k2', 'k1']);

    // Once the server carries it, the claim is settled: nothing re-applied.
    const confirmed = retro({ kudos: [kudos('k0', OTHER, ME), kudos('k2', OTHER, ME), kudos('k1', ME, OTHER)] });
    expect(mergeRemoteRetroSession(confirmed, merged, retroCtx(ledger), noPending()).divergent).toBe(false);
    expect(ledger.has('kudos:k1')).toBe(false);
  });

  it('never claims, nor re-adds, a kudos someone else gave', () => {
    const before = check();
    const after = check({ kudos: [kudos('k1', OTHER, ME)] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, after, ME, NOW);
    expect(ledger.size).toBe(0);
  });

  it('keeps my kudos through a health check’s healed snapshot too', () => {
    const before = check();
    const after = check({ kudos: [kudos('k1', ME, OTHER)] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, after, ME, NOW);
    const { merged, divergent } = mergeRemoteHealthCheckSession(check(), after, checkCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.kudos).toEqual([kudos('k1', ME, OTHER)]);
  });
});

describe('polls in the own-change ledger', () => {
  it('re-adds my new poll and re-applies my answer, keeping everyone else’s answers', () => {
    const before = retro({ polls: [poll('p1', { answers: { [OTHER]: 'no' } })] });
    const after = retro({
      polls: [poll('p1', { answers: { [OTHER]: 'no', [ME]: 'yes' } }), poll('p2', { authorId: ME, createdAt: 2 })]
    });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);

    const healed = retro({ polls: [poll('p1', { answers: { [OTHER]: 'yes', third: 'no' } })] });
    const { merged, divergent } = mergeRemoteRetroSession(healed, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.polls?.map((entry) => entry.id)).toEqual(['p1', 'p2']);
    expect(merged.polls?.[0].answers).toEqual({ [OTHER]: 'yes', third: 'no', [ME]: 'yes' });
  });

  it('re-applies an answer I changed back, and one I took back', () => {
    const before = check({ polls: [poll('p1', { answers: { [ME]: 'yes' } })] });
    const after = check({ polls: [poll('p1', { answers: { [ME]: 'no' } })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, after, ME, NOW);
    const healed = check({ polls: [poll('p1', { answers: { [ME]: 'yes', [OTHER]: 'no' } })] });
    const { merged } = mergeRemoteHealthCheckSession(healed, after, checkCtx(ledger), noPending());
    expect(merged.polls?.[0].answers).toEqual({ [ME]: 'no', [OTHER]: 'no' });
  });

  it('stops re-applying my answer once the broadcast closed the poll', () => {
    const before = retro({ polls: [poll('p1')] });
    const after = retro({ polls: [poll('p1', { answers: { [ME]: 'yes' } })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const closed = retro({ polls: [poll('p1', { closed: true })] });
    const { merged, divergent } = mergeRemoteRetroSession(closed, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(false);
    expect(merged.polls?.[0].answers).toBeUndefined();
    expect(ledger.has('pollAnswer:p1')).toBe(false);
  });

  it('re-applies a reveal I made, but never reopens a poll the broadcast closed', () => {
    const before = retro({ polls: [poll('p1', { authorId: ME })] });
    const after = retro({ polls: [poll('p1', { authorId: ME, revealed: true })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const closedElsewhere = retro({ polls: [poll('p1', { authorId: ME, closed: true })] });
    const { merged, divergent } = mergeRemoteRetroSession(closedElsewhere, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.polls?.[0]).toMatchObject({ revealed: true, closed: true });
  });

  // A blind vote: hidden, the results come back with an answer written from
  // the state of before, until the one who hid them hides them again.
  it('re-applies the results I hid over a broadcast that still shows them, keeping the answer it brings', () => {
    const before = retro({ polls: [poll('p1', { authorId: ME, revealed: true })] });
    const after = retro({ polls: [poll('p1', { authorId: ME, revealed: false })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const answered = retro({ polls: [poll('p1', { authorId: ME, revealed: true, answers: { [OTHER]: 'yes' } })] });
    const { merged, divergent } = mergeRemoteRetroSession(answered, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.polls?.[0]).toMatchObject({ revealed: false, answers: { [OTHER]: 'yes' } });
  });

  // Every poll starts with its results shown: claimed as one with them, a
  // close showed again what the facilitator hid at the same moment.
  it('re-applies my close alone, never the results someone else hid meanwhile', () => {
    const before = retro({ polls: [poll('p1', { authorId: ME, revealed: true })] });
    const after = retro({ polls: [poll('p1', { authorId: ME, revealed: true, closed: true })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const hidden = retro({ polls: [poll('p1', { authorId: ME, revealed: false })] });
    const { merged, divergent } = mergeRemoteRetroSession(hidden, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.polls?.[0]).toMatchObject({ revealed: false, closed: true });

    // The server carries the close: nothing is left to re-send.
    const both = retro({ polls: [poll('p1', { authorId: ME, revealed: false, closed: true })] });
    expect(mergeRemoteRetroSession(both, after, retroCtx(ledger), noPending()).divergent).toBe(false);
  });

  it('keeps my own closing, and my answer given just before it, through a healed snapshot', () => {
    const before = check({ polls: [poll('p1', { authorId: ME })] });
    const answered = check({ polls: [poll('p1', { authorId: ME, answers: { [ME]: 'no' } })] });
    const closed = check({ polls: [poll('p1', { authorId: ME, answers: { [ME]: 'no' }, closed: true })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, answered, ME, NOW);
    registerOwnHealthCheckChanges(ledger, answered, closed, ME, NOW);
    const { merged } = mergeRemoteHealthCheckSession(check({ polls: [poll('p1', { authorId: ME })] }), closed, checkCtx(ledger), noPending());
    expect(merged.polls?.[0]).toMatchObject({ closed: true, answers: { [ME]: 'no' } });
  });

  // Review of PR #608 (Codex): with several pods, a broadcast older than the
  // one on screen can arrive after it, and a poll someone else had closed
  // showed open again until the next broadcast. Closing is final, claimed or
  // not; the server holds the newer state, so nothing is re-sent.
  it('keeps a poll closed under a broadcast older than the one on screen, and re-sends nothing', () => {
    const shown = { ...retro({ polls: [poll('p1', { closed: true, answers: { [OTHER]: 'yes' } })] }), _rev: 7 };
    const older = { ...retro({ polls: [poll('p1')] }), _rev: 6 };
    const { merged, divergent } = mergeRemoteRetroSession(older, shown, retroCtx(new Map()), noPending());
    expect(merged.polls?.[0]).toMatchObject({ id: 'p1', closed: true });
    expect(divergent).toBe(false);

    const shownCheck = { ...check({ polls: [poll('p1', { closed: true })] }), _rev: 4 };
    const olderCheck = { ...check({ polls: [poll('p1')] }), _rev: 3 };
    const checked = mergeRemoteHealthCheckSession(olderCheck, shownCheck, checkCtx(new Map()), noPending());
    expect(checked.merged.polls?.[0]).toMatchObject({ id: 'p1', closed: true });
    expect(checked.divergent).toBe(false);
  });

  it('takes a newer broadcast’s poll as it is, and an older one’s open poll the screen holds open', () => {
    // Only what the screen holds closed is kept: a newer state is the server's word.
    const shown = { ...retro({ polls: [poll('p1')] }), _rev: 7 };
    const newer = { ...retro({ polls: [poll('p1', { revealed: true })] }), _rev: 8 };
    expect(mergeRemoteRetroSession(newer, shown, retroCtx(new Map()), noPending()).merged.polls?.[0]).toMatchObject({ revealed: true });
    const older = { ...retro({ polls: [poll('p1', { revealed: true })] }), _rev: 6 };
    const kept = mergeRemoteRetroSession(older, shown, retroCtx(new Map()), noPending()).merged.polls?.[0];
    expect(kept?.closed).not.toBe(true);
  });

  it('takes a poll I deleted out of a broadcast that still carries it, and keeps a new poll of someone else’s', () => {
    const before = retro({ polls: [poll('p1', { authorId: ME })] });
    const after = retro({ polls: [] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const healed = retro({ polls: [poll('p1', { authorId: ME }), poll('p9')] });
    const { merged, divergent } = mergeRemoteRetroSession(healed, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.polls?.map((entry) => entry.id)).toEqual(['p9']);
  });

  it('never brings back a poll someone else deleted, whatever I had claimed on it', () => {
    const before = retro({ polls: [poll('p1', { answers: {} })] });
    const after = retro({ polls: [poll('p1', { answers: { [ME]: 'yes' }, revealed: true })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const { merged } = mergeRemoteRetroSession(retro({ polls: [] }), after, retroCtx(ledger), noPending());
    expect(merged.polls).toEqual([]);
  });
});

// A card and what was written with it (its kudos, its author's poll) are one
// thing, and travel in one write: they are lost, kept and healed together.
describe('a card and what it carries, in the own-change ledger', () => {
  const card = (id: string) => ({ id, colId: 'c', text: 'Keep the daily?', authorId: ME, groupId: null, votes: [] });
  const carried = () => retro({
    tickets: [card('t1'), card('t2')],
    kudos: [{ ...kudos('k1', ME, OTHER), ticketId: 't2' }],
    polls: [poll('p1', { authorId: ME, ticketId: 't1' })]
  });

  it('puts back the card I wrote with its poll and its kudos when a broadcast lost them', () => {
    const before = retro();
    const after = carried();
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const pending = new Map<string, PendingCreation>(['t1', 't2'].map((id) => [id, { kind: 'ticket', expiresAt: NOW + 60_000 }]));
    const { merged, divergent } = mergeRemoteRetroSession(retro(), after, retroCtx(ledger), pending);
    expect(divergent).toBe(true);
    expect(merged.tickets.map((entry) => entry.id)).toEqual(['t1', 't2']);
    expect(merged.kudos?.map((entry) => entry.ticketId)).toEqual(['t2']);
    expect(merged.polls?.map((entry) => entry.ticketId)).toEqual(['t1']);
  });

  it('brings a card back whole when its deletion is refused: a card’s deletion is not claimed, nor its poll’s with it', () => {
    const before = carried();
    const after = retro({ tickets: [], kudos: [], polls: [] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    expect(ledger.size).toBe(0);
    const { merged, divergent } = mergeRemoteRetroSession(carried(), after, retroCtx(ledger), noPending());
    expect(divergent).toBe(false);
    expect(merged.tickets).toHaveLength(2);
    expect(merged.kudos).toHaveLength(1);
    expect(merged.polls).toHaveLength(1);
  });

  it('claims a poll I deleted on its own, its card still there or long gone', () => {
    const gone = retro({ tickets: [card('t1')], polls: [poll('p1', { authorId: ME, ticketId: 't1' }), poll('p2', { authorId: ME, ticketId: 'deleted-before' }), poll('p3', { authorId: ME, groupId: 'g1' })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, gone, { ...gone, polls: [] }, ME, NOW);
    expect([...ledger.keys()].sort()).toEqual(['pollControl:p1', 'pollControl:p2', 'pollControl:p3']);
  });
});

describe('the facilitator’s kudos switch in the own-change ledger', () => {
  it('re-applies the switch over a healed snapshot while I facilitate, and drops it once I no longer do', () => {
    const before = retro();
    const after = retro({ settings: { ...retro().settings, kudosDisabled: true } });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW, { isFacilitator: true });

    const healed = retro();
    const facilitating = mergeRemoteRetroSession(healed, after, retroCtx(ledger, { facilitates: () => true }), noPending());
    expect(facilitating.merged.settings.kudosDisabled).toBe(true);
    expect(facilitating.divergent).toBe(true);

    const handedOn = mergeRemoteHealthCheckSession(
      check(),
      check({ settings: { isAnonymous: false, revealRoti: false, kudosDisabled: true } }),
      checkCtx(ledger, { facilitates: () => false }),
      noPending()
    );
    expect(handedOn.merged.settings.kudosDisabled).toBeUndefined();
    expect(ledger.has('kudosSwitch')).toBe(false);
  });
});
