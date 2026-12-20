import { describe, it, expect } from 'vitest';
import {
  mergeRemoteRetroSession,
  mergeRemoteHealthCheckSession,
  registerOwnRetroChanges,
  registerOwnHealthCheckChanges,
  OwnChangeLedger,
  PendingCreation
} from '../components/session/mergeRemoteSession';
import { AgreementProposal, HealthCheckSession, RetroSession } from '../types';

/**
 * Each person's own proposals and straw votes on team agreements survive a
 * healed snapshot (docs/agents/realtime.md, the own-change ledger), in a
 * retrospective and in a health check alike: the client claims the slice it
 * changed, and re-applies it over a broadcast that does not carry it yet,
 * until the server agrees or the claim expires. What others did is never
 * touched.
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

const proposal = (id: string, extra: Partial<AgreementProposal> = {}): AgreementProposal => ({
  id, text: `Proposal ${id}`, authorId: OTHER, createdAt: 1, ...extra
});

const retroCtx = (ownChanges: OwnChangeLedger) => ({ currentUserId: ME, preserveIcebreaker: false, editingGroupId: null, ownChanges, now: NOW + 10 });
const noPending = () => new Map<string, PendingCreation>();

describe('agreement proposals and votes in the own-change ledger', () => {
  it('re-applies my vote over a broadcast that lost it, and keeps everyone else\'s', () => {
    const before = retro({ agreementProposals: [proposal('p1', { votes: { [OTHER]: 'down' } })] });
    const after = retro({ agreementProposals: [proposal('p1', { votes: { [OTHER]: 'down', [ME]: 'up' } })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);

    const incoming = retro({ agreementProposals: [proposal('p1', { votes: { [OTHER]: 'neutral' } })] });
    const { merged, divergent } = mergeRemoteRetroSession(incoming, after, retroCtx(ledger), noPending());
    expect(divergent).toBe(true);
    expect(merged.agreementProposals?.[0].votes).toEqual({ [OTHER]: 'neutral', [ME]: 'up' });
  });

  it('re-applies a withdrawn vote too, and stops once the server agrees', () => {
    const before = retro({ agreementProposals: [proposal('p1', { votes: { [ME]: 'up' } })] });
    const after = retro({ agreementProposals: [proposal('p1', { votes: {} })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);

    const stale = retro({ agreementProposals: [proposal('p1', { votes: { [ME]: 'up' } })] });
    expect(mergeRemoteRetroSession(stale, after, retroCtx(ledger), noPending()).merged.agreementProposals?.[0].votes).toEqual({});

    const agreed = retro({ agreementProposals: [proposal('p1', { votes: {} })] });
    expect(mergeRemoteRetroSession(agreed, after, retroCtx(ledger), noPending()).divergent).toBe(false);
    // The claim is settled: a later broadcast is taken as it comes.
    const later = retro({ agreementProposals: [proposal('p1', { votes: { [ME]: 'down' } })] });
    expect(mergeRemoteRetroSession(later, after, retroCtx(ledger), noPending()).merged.agreementProposals?.[0].votes).toEqual({ [ME]: 'down' });
  });

  it('keeps my new proposal until the server shows it, and never brings back someone else\'s', () => {
    const before = retro({ agreementProposals: [proposal('p1')] });
    const mine = proposal('p2', { authorId: ME, text: 'Cameras on' });
    const after = retro({ agreementProposals: [proposal('p1'), mine] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);

    const incoming = retro({ agreementProposals: [] });
    const { merged } = mergeRemoteRetroSession(incoming, after, retroCtx(ledger), noPending());
    expect(merged.agreementProposals?.map((p) => p.id)).toEqual(['p2']);
  });

  it('takes the broadcast as it comes when I changed nothing', () => {
    const prev = retro({ agreementProposals: [proposal('p1', { votes: { [ME]: 'up' } })] });
    const incoming = retro({ agreementProposals: [proposal('p1', { votes: {} })] });
    const { merged, divergent } = mergeRemoteRetroSession(incoming, prev, retroCtx(new Map()), noPending());
    expect(divergent).toBe(false);
    expect(merged.agreementProposals?.[0].votes).toEqual({});
  });

  it('keeps the facilitator\'s decision on a proposal over a broadcast that lost it', () => {
    const before = retro({ agreementProposals: [proposal('p1')] });
    const after = retro({ agreementProposals: [proposal('p1')], agreementDecisions: { p1: { status: 'rejected' } } });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW);
    const { merged } = mergeRemoteRetroSession(retro({ agreementProposals: [proposal('p1')] }), after, retroCtx(ledger), noPending());
    expect(merged.agreementDecisions).toEqual({ p1: { status: 'rejected' } });
  });

  // The decisions are facilitator-only (sessionGuard.js): handed on or taken
  // back, the role is gone, and the server puts the field back whenever this
  // user writes it. A claim kept past it re-sent the refused value at every
  // heal, and under the sync-stall hold it never expired (realtime.md).
  it('drops the decision claims once this user no longer facilitates, in a retrospective', () => {
    const before = retro({ agreementProposals: [proposal('p1')] });
    const after = retro({ agreementProposals: [proposal('p1')], agreementDecisions: { p1: { status: 'rejected' } } });
    const ledger: OwnChangeLedger = new Map();
    registerOwnRetroChanges(ledger, before, after, ME, NOW, { isFacilitator: true });
    expect(ledger.has('agreementDecision:p1')).toBe(true);

    const handedOn = retro({ agreementProposals: [proposal('p1')], facilitatorId: OTHER });
    const { merged, divergent } = mergeRemoteRetroSession(
      handedOn,
      after,
      { ...retroCtx(ledger), facilitates: () => false },
      noPending()
    );
    expect(divergent).toBe(false);
    expect(merged.agreementDecisions).toBeUndefined();
    expect([...ledger.keys()].filter((key) => key.startsWith('agreementDecision:'))).toEqual([]);
  });

  it('drops the decision claims once this user no longer facilitates, in a health check', () => {
    const before = check({ agreementProposals: [proposal('p1')] });
    const after = check({ agreementProposals: [proposal('p1')], agreementDecisions: { p1: { status: 'rejected' } } });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, after, ME, NOW);
    expect(ledger.has('agreementDecision:p1')).toBe(true);

    const { merged, divergent } = mergeRemoteHealthCheckSession(
      check({ agreementProposals: [proposal('p1')] }),
      after,
      { currentUserId: ME, ownChanges: ledger, now: NOW + 10, facilitates: () => false },
      noPending()
    );
    expect(divergent).toBe(false);
    expect(merged.agreementDecisions).toBeUndefined();
    expect([...ledger.keys()].filter((key) => key.startsWith('agreementDecision:'))).toEqual([]);
  });

  it("keeps the facilitator's own votes and proposals when the role ends: only the decisions go", () => {
    const before = check({ agreementProposals: [proposal('p1')] });
    const after = check({ agreementProposals: [proposal('p1', { votes: { [ME]: 'up' } })], agreementDecisions: { p1: { status: 'rejected' } } });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, after, ME, NOW);
    const { merged } = mergeRemoteHealthCheckSession(
      check({ agreementProposals: [proposal('p1')] }),
      after,
      { currentUserId: ME, ownChanges: ledger, now: NOW + 10, facilitates: () => false },
      noPending()
    );
    expect(merged.agreementProposals?.[0].votes).toEqual({ [ME]: 'up' });
    expect(merged.agreementDecisions).toBeUndefined();
  });

  it('works the same in a health check', () => {
    const before = check({ agreementProposals: [proposal('p1')] });
    const after = check({ agreementProposals: [proposal('p1', { votes: { [ME]: 'neutral' } })] });
    const ledger: OwnChangeLedger = new Map();
    registerOwnHealthCheckChanges(ledger, before, after, ME, NOW);
    const { merged, divergent } = mergeRemoteHealthCheckSession(check({ agreementProposals: [proposal('p1')] }), after, { currentUserId: ME, ownChanges: ledger, now: NOW + 10 }, noPending());
    expect(divergent).toBe(true);
    expect(merged.agreementProposals?.[0].votes).toEqual({ [ME]: 'neutral' });
  });
});
