import { describe, expect, it, vi } from 'vitest';
import {
  ACTION_CHECK_BOUNDS,
  ACTION_CHECK_TIMING,
  NO_OP_PROPOSAL_REVIEWS,
  REVIEW_LIMITS,
  ROTI_FOLLOW_UP_LINK,
  buildCheckContext,
  claimDueChecks,
  createProposalReviews,
  fillClaim,
  isCheckDue,
  keepStoredChecks,
  withoutChecks
} from '../server/services/proposalReviews.js';
import { actionTextKey } from '../utils/actionCheck.js';
import { ROTI_FOLLOW_UP_LINK_ID } from '../components/session/retroConstants';
import { effectiveSessionStatus, type SessionStatus } from '../utils/sessionStatus';

// The AI's check of an action is the server's (49.0): `actions` is not a
// protected session field, so every client writes whole actions, and a check
// written by any of them — the facilitator's included — would be shown to the
// whole team as the AI's words. On every write the server keeps each action's
// check exactly as stored and removes it from an action the stored state lacks
// (`keepStoredChecks`). It runs before the save on every blob that passed the
// shape check, so it must never throw, whatever the blob holds.

type Json = Record<string, any>;

const AT = '2026-12-07T10:00:00.000Z';
const done = (text: string, verdict = 'concrete', reason = 'Clear.') =>
  ({ state: 'done', key: actionTextKey(text), at: AT, verdict, reason });
const action = (id: string, text: string, extra: Json = {}): Json =>
  ({ id, text, assigneeId: null, done: false, type: 'proposal', proposalVotes: {}, ...extra });
const session = (actions: unknown, extra: Json = {}): Json =>
  ({ id: 's1', teamId: 'teamA', phase: 'DISCUSS', actions, _rev: 4, ...extra });

describe('keepStoredChecks', () => {
  it('leaves a write with no check and nothing stored as it is, the same object', () => {
    const incoming = session([action('a1', 'Write the wiki page')]);
    const result = keepStoredChecks(incoming, session([action('a1', 'Write the wiki page')]));
    expect(result.changed).toBe(false);
    expect(result.blob).toBe(incoming);
  });

  it('leaves a write that carries the stored check as it is, whatever the order of its keys', () => {
    const stored = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') })]);
    const { reason, verdict, ...rest } = done('Write the wiki page');
    const incoming = session([action('a1', 'Write the wiki page', { aiReview: { verdict, reason, ...rest } })]);
    const result = keepStoredChecks(incoming, stored);
    expect(result.changed).toBe(false);
    expect(result.blob).toBe(incoming);
  });

  it('puts the stored check back on an action the write sent without it, its text unchanged but for spaces', () => {
    const stored = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') })]);
    const result = keepStoredChecks(session([action('a1', ' Write the  wiki page ')]), stored);
    expect(result.changed).toBe(true);
    expect(result.blob.actions[0]).toEqual(action('a1', ' Write the  wiki page ', { aiReview: done('Write the wiki page') }));
  });

  // A check belongs to the text the AI read. It is tied to that text by a
  // 32-bit hash only (`key`), so a crafted text that shares the old text's key
  // (zero-width characters the normalisation keeps) would have kept the old
  // verdict beside words the AI never read. The stored text is the reference.
  it('drops the stored check of an action whose text the write changes, even when the two texts share a key', () => {
    const stored = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') })]);
    const reworded = keepStoredChecks(session([action('a1', 'Write the wiki page, today', { aiReview: done('Write the wiki page') })]), stored);
    expect(reworded.changed).toBe(true);
    expect(reworded.blob.actions[0]).toEqual(action('a1', 'Write the wiki page, today'));

    // A collision, as if 'Be more agile' hashed like the stored text.
    const colliding = session([action('a1', 'Communicate better', { aiReview: done('Be more agile') })]);
    const result = keepStoredChecks(session([action('a1', 'Be more agile', { aiReview: done('Be more agile') })]), colliding);
    expect(result.blob.actions[0]).toEqual(action('a1', 'Be more agile'));
  });

  // Each step picked its own copy of a duplicated id (the guard the last, the
  // claim the first due, the fill the first pending), so a second copy carried
  // the first one's verdict and every later write claimed it again.
  it('keeps no check for an id the write or the stored state holds twice', () => {
    const stored = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') }), action('a2', 'Pair on reviews', { aiReview: done('Pair on reviews') })]);
    const twiceSent = keepStoredChecks(session([
      action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') }),
      action('a1', 'Write the wiki page'),
      action('a2', 'Pair on reviews')
    ]), stored);
    expect(twiceSent.blob.actions).toEqual([
      action('a1', 'Write the wiki page'),
      action('a1', 'Write the wiki page'),
      action('a2', 'Pair on reviews', { aiReview: done('Pair on reviews') })
    ]);

    const twiceStored = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') }), action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page', 'vague') })]);
    expect(keepStoredChecks(session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') })]), twiceStored).blob.actions)
      .toEqual([action('a1', 'Write the wiki page')]);
  });

  it('lets the stored check win over another one the write carries', () => {
    const stored = session([action('a1', 'Communicate better', { aiReview: done('Communicate better', 'not_an_action', 'A wish.') })]);
    const forged = session([action('a1', 'Communicate better', { aiReview: done('Communicate better', 'concrete', 'Perfect.') })]);
    const result = keepStoredChecks(forged, stored);
    expect(result.changed).toBe(true);
    expect(result.blob.actions[0].aiReview).toEqual(done('Communicate better', 'not_an_action', 'A wish.'));
  });

  it('removes a check from an action the stored state holds without one, or does not hold', () => {
    const stored = session([action('a1', 'Communicate better')]);
    const forged = session([
      action('a1', 'Communicate better', { aiReview: done('Communicate better') }),
      action('a2', 'Be more agile', { aiReview: { state: 'pending', key: actionTextKey('Be more agile'), at: AT, claim: 'mine' } })
    ]);
    const result = keepStoredChecks(forged, stored);
    expect(result.changed).toBe(true);
    expect(result.blob.actions).toEqual([action('a1', 'Communicate better'), action('a2', 'Be more agile')]);
  });

  it('removes every check from the first write of a session, which nothing is stored for', () => {
    const result = keepStoredChecks(session([action('a1', 'Communicate better', { aiReview: done('Communicate better') })]), null);
    expect(result.changed).toBe(true);
    expect(result.blob.actions).toEqual([action('a1', 'Communicate better')]);
  });

  it('keeps the rest of the write, and changes nothing in the blob it was given', () => {
    const stored = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') })]);
    const incoming = session(
      [action('a1', 'Write the wiki page', { proposalVotes: { u1: 'up' } }), action('a2', 'Pair on reviews', { aiReview: done('x') })],
      { tickets: [{ id: 't1' }], phase: 'DISCUSS' }
    );
    const before = structuredClone(incoming);
    const result = keepStoredChecks(incoming, stored);
    expect(incoming).toEqual(before);
    expect(result.blob).toEqual({
      ...before,
      actions: [
        action('a1', 'Write the wiki page', { proposalVotes: { u1: 'up' }, aiReview: done('Write the wiki page') }),
        action('a2', 'Pair on reviews')
      ]
    });
  });

  it('reads a null check as none', () => {
    const incoming = session([action('a1', 'Write the wiki page', { aiReview: null })]);
    const result = keepStoredChecks(incoming, session([action('a1', 'Write the wiki page')]));
    expect(result.changed).toBe(false);
    expect(result.blob).toBe(incoming);
  });

  it('never throws, and never lets a check through, whatever the blob and the stored state hold', () => {
    const forged = { state: 'done', key: actionTextKey('x'), at: AT, verdict: 'concrete', reason: 'x' };
    const shapes: unknown[] = [
      null, undefined, 42, 'text', [], {},
      session(null), session('actions'), session({ a1: action('a1', 'x') }),
      session([null, undefined, 7, 'x', [], [forged], { aiReview: forged }, { id: 42, aiReview: forged }, { id: '__proto__', text: 'x', aiReview: forged }]),
      session([action('a1', 'x', { aiReview: forged }), action('a1', 'x', { aiReview: forged })])
    ];
    const storedShapes: unknown[] = [
      null, undefined, 42, [], {}, session(null), session('x'),
      session([null, 3, { id: 9, aiReview: forged }, { id: '__proto__', text: 'x' }, { id: 'a1' }])
    ];
    for (const incoming of shapes) {
      for (const stored of storedShapes) {
        let result: { blob: any; changed: boolean } | undefined;
        expect(() => { result = keepStoredChecks(incoming, stored); }).not.toThrow();
        const actions = result?.blob?.actions;
        if (Array.isArray(actions)) {
          for (const entry of actions) {
            if (entry && typeof entry === 'object' && !Array.isArray(entry)) expect(entry.aiReview).toBeUndefined();
          }
        }
      }
    }
  });
});

describe('withoutChecks: the actions as the team record stores them', () => {
  it('drops every check and keeps the rest of each action', () => {
    expect(withoutChecks([
      action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page'), jira: { key: 'R-1' } }),
      action('a2', 'Pair on reviews')
    ])).toEqual([action('a1', 'Write the wiki page', { jira: { key: 'R-1' } }), action('a2', 'Pair on reviews')]);
  });

  it('returns anything that is not a list of actions as it is', () => {
    for (const notAList of [null, undefined, 42, 'x', {}]) expect(withoutChecks(notAList)).toBe(notAList);
    const odd = [null, 7, 'x', [done('x')]];
    expect(withoutChecks(odd)).toEqual(odd);
  });
});

// ---------------------------------------------------------------------------
// The claim (T3): before the save of every write, each action whose text needs
// a check is stamped "in progress" with a claim of its own, in that same write.
// The compare-and-swap then lets one write — one pod — hold it.

const MINUTE = 60_000;
const NOW = Date.parse('2026-12-07T10:10:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const pending = (text: string, at: string, claim = 'old') => ({ state: 'pending', key: actionTextKey(text), at, claim });
const failed = (text: string, at: string) => ({ state: 'failed', key: actionTextKey(text), at });

describe('isCheckDue: which actions need a check now', () => {
  const due = (a: unknown) => isCheckDue(a, NOW);

  it('is every proposal and every action added in the session that has words and no check for them', () => {
    expect(due(action('a1', 'Communicate better'))).toBe(true);
    expect(due(action('a2', 'Write the wiki page', { type: 'new' }))).toBe(true);
    expect(due(action('a3', 'Write the wiki page', { aiReview: done('Write the old wiki page') }))).toBe(true);
    expect(due(action('a4', 'Write the wiki page', { aiReview: { state: 'done', verdict: 'nonsense' } }))).toBe(true);
  });

  it('is not an action already checked for its text, nor one rejected, of another type or without words', () => {
    expect(due(action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') }))).toBe(false);
    expect(due(action('a2', 'Communicate better', { rejected: true }))).toBe(false);
    expect(due(action('a3', 'Communicate better', { type: 'prev' }))).toBe(false);
    expect(due(action('a4', '   '))).toBe(false);
    for (const notAnAction of [null, undefined, 42, 'x', [], { text: 'no id', type: 'proposal' }, { id: '', text: 'x', type: 'proposal' }]) {
      expect(due(notAnAction)).toBe(false);
    }
  });

  it('waits two minutes on a claim in progress, then claims its text again', () => {
    expect(due(action('a1', 'x', { aiReview: pending('x', ago(2 * MINUTE - 1)) }))).toBe(false);
    expect(due(action('a1', 'x', { aiReview: pending('x', ago(2 * MINUTE)) }))).toBe(true);
    expect(due(action('a1', 'x', { aiReview: pending('x', 'not a date') }))).toBe(true);
    expect(due(action('a1', 'y', { aiReview: pending('x', ago(0)) }))).toBe(true);
  });

  it('tries a failed check again two minutes after the failure', () => {
    expect(due(action('a1', 'x', { aiReview: failed('x', ago(2 * MINUTE - 1)) }))).toBe(false);
    expect(due(action('a1', 'x', { aiReview: failed('x', ago(2 * MINUTE)) }))).toBe(true);
  });
});

describe('claimDueChecks', () => {
  let n = 0;
  const newClaim = () => `claim-${++n}`;
  const claimAll = (blob: unknown) => claimDueChecks(blob, { now: NOW, newClaim });

  it('stamps each due action in progress with a claim of its own, and lists the claims', () => {
    n = 0;
    const blob = session([
      action('a1', 'Communicate better'),
      action('a2', 'Write the wiki page', { aiReview: done('Write the wiki page') }),
      action('a3', '  Pair on   reviews ', { type: 'new' })
    ]);
    const result = claimAll(blob);
    expect(result.claims).toEqual([
      { actionId: 'a1', key: actionTextKey('Communicate better'), claim: 'claim-1' },
      { actionId: 'a3', key: actionTextKey('Pair on reviews'), claim: 'claim-2' }
    ]);
    expect(result.blob.actions).toEqual([
      action('a1', 'Communicate better', { aiReview: { state: 'pending', key: actionTextKey('Communicate better'), at: new Date(NOW).toISOString(), claim: 'claim-1' } }),
      blob.actions[1],
      action('a3', '  Pair on   reviews ', { type: 'new', aiReview: { state: 'pending', key: actionTextKey('Pair on reviews'), at: new Date(NOW).toISOString(), claim: 'claim-2' } })
    ]);
    expect(blob.actions[0]).not.toHaveProperty('aiReview');
  });

  it('returns the very blob, and no claim, when nothing is due', () => {
    const blob = session([action('a1', 'Write the wiki page', { aiReview: done('Write the wiki page') })]);
    const result = claimAll(blob);
    expect(result.blob).toBe(blob);
    expect(result.claims).toEqual([]);
  });

  it('claims nothing in a session whose facilitator switched the automatic check off', () => {
    const blob = session([action('a1', 'Communicate better')], { settings: { aiActionReview: false } });
    expect(claimAll(blob).claims).toEqual([]);
    expect(claimAll(session([action('a1', 'x')], { settings: { aiActionReview: true } })).claims).toHaveLength(1);
    expect(claimAll(session([action('a1', 'x')], { settings: null })).claims).toHaveLength(1);
  });

  it('claims no action whose id the write holds twice', () => {
    const result = claimAll(session([action('a1', 'x'), action('a2', 'y'), action('a1', 'x')]));
    expect(result.claims.map((entry) => entry.actionId)).toEqual(['a2']);
    expect(result.blob.actions[0]).not.toHaveProperty('aiReview');
    expect(result.blob.actions[2]).not.toHaveProperty('aiReview');
  });

  // One write used to claim every due action, and each claim asked the AI at
  // once: the first write to a session saved before 49.0, or the facilitator
  // turning the switch back on, sent one request per action in a burst.
  it(`claims at most ${ACTION_CHECK_BOUNDS.claimsPerWrite} actions in one write, those it adds or rewords first; the others stay due`, () => {
    expect(ACTION_CHECK_BOUNDS.claimsPerWrite).toBe(10);
    const older = Array.from({ length: 12 }, (_, i) => action(`old${i}`, `Older action ${i}`));
    const baseline = session([...older, action('re1', 'Book a room')]);
    const blob = session([...older, action('re1', 'Book the demo room'), action('new1', 'Pair on reviews')]);

    const result = claimDueChecks(blob, { now: NOW, newClaim, baseline });
    expect(result.claims).toHaveLength(10);
    const claimed = result.claims.map((entry) => entry.actionId);
    expect(claimed).toEqual(expect.arrayContaining(['re1', 'new1']));
    expect(claimed.filter((id) => id.startsWith('old'))).toEqual(['old0', 'old1', 'old2', 'old3', 'old4', 'old5', 'old6', 'old7']);
    // The others are untouched, and due for the next write.
    const left = result.blob.actions.filter((entry: Json) => !claimed.includes(entry.id));
    expect(left.map((entry: Json) => entry.id)).toEqual(['old8', 'old9', 'old10', 'old11']);
    for (const entry of left) expect(isCheckDue(entry, NOW)).toBe(true);

    // The cap is the service's to set.
    expect(claimDueChecks(blob, { now: NOW, newClaim, baseline, maxClaims: 2 }).claims.map((entry) => entry.actionId)).toEqual(['re1', 'new1']);
  });

  // A finished session (it reached Close) still takes proposals: the ROTI
  // follow-up is made at Close. A write to it checks those, and claims again a
  // check that is due again, but never the actions it left unchecked (made
  // while AI or the switch was off, or before 49.0): reading an old retro, or
  // its facilitator going back through its phases, asks the AI nothing.
  it('in a finished session, claims only what the write adds or rewords, and the checks due again', () => {
    const left = [
      action('a1', 'Communicate better'),
      action('a2', 'Write the wiki page', { aiReview: failed('Write the wiki page', ago(3 * MINUTE)) }),
      action('a3', 'Rotate the on-call', { aiReview: pending('Rotate the on-call', ago(3 * MINUTE)) }),
      action('a4', 'Book a room')
    ];
    const closed = { status: 'CLOSED', phase: 'CLOSE' };
    const baseline = session(left, closed);
    const blob = session([
      ...left.slice(0, 3),
      action('a4', 'Book the demo room'),
      action('f1', 'Shorten the retro to one hour', { linkedTicketId: ROTI_FOLLOW_UP_LINK })
    ], closed);

    expect(claimDueChecks(blob, { now: NOW, newClaim, baseline }).claims.map((entry) => entry.actionId)).toEqual(['a2', 'a3', 'a4', 'f1']);
    // With no stored state to tell what the write adds, only the checks due again.
    expect(claimDueChecks(blob, { now: NOW, newClaim, baseline: null }).claims.map((entry) => entry.actionId)).toEqual(['a2', 'a3']);
  });

  it('reads a session as finished as the screens do (utils/sessionStatus.ts)', () => {
    const unchecked = [action('a1', 'Communicate better')];
    for (const status of ['IN_PROGRESS', 'CLOSED'] as SessionStatus[]) {
      for (const phase of ['ICEBREAKER', 'BRAINSTORM', 'DISCUSS', 'REVIEW', 'SURVEY', 'CLOSE']) {
        const claims = claimDueChecks(session(unchecked, { status, phase }), { now: NOW, newClaim, baseline: session(unchecked, { status, phase }) }).claims;
        expect(claims.length === 0, `${status} at ${phase}`).toBe(effectiveSessionStatus({ status, phase }) === 'CLOSED');
      }
    }
  });

  it('never throws, whatever the blob holds', () => {
    for (const blob of [null, undefined, 42, 'x', [], {}, session(null), session('x'), session([null, 7, [], { id: 3 }])]) {
      expect(() => claimAll(blob)).not.toThrow();
      expect(claimAll(blob).claims).toEqual([]);
    }
  });
});

describe('fillClaim: what the run writes into the live session', () => {
  const claim = { actionId: 'a1', key: actionTextKey('Communicate better'), claim: 'mine' };
  const at = new Date(NOW).toISOString();
  const live = (aiReview: unknown, text = 'Communicate better') => session([action('a1', text, { aiReview }), action('a2', 'Other')]);

  it('fills its own claim with the verdict and its reason, or with the failure', () => {
    const current = live(pending('Communicate better', ago(MINUTE), 'mine'));
    expect(fillClaim(current, claim, { state: 'done', verdict: 'not_an_action', reason: 'A wish.' }, at)?.actions[0].aiReview)
      .toEqual({ state: 'done', key: claim.key, at, verdict: 'not_an_action', reason: 'A wish.' });
    expect(fillClaim(current, claim, { state: 'failed' }, at)?.actions[0].aiReview)
      .toEqual({ state: 'failed', key: claim.key, at });
    expect(fillClaim(current, claim, { state: 'failed' }, at)?.actions[1]).toBe(current.actions[1]);
  });

  it('changes nothing once the claim is not its own, the text changed or the action is gone', () => {
    const outcome = { state: 'done', verdict: 'concrete', reason: 'Clear.' } as const;
    expect(fillClaim(live(pending('Communicate better', ago(0), 'another')), claim, outcome, at)).toBeNull();
    expect(fillClaim(live(done('Communicate better')), claim, outcome, at)).toBeNull();
    expect(fillClaim(live(pending('Communicate better', ago(0), 'mine'), 'Communicate better, weekly'), claim, outcome, at)).toBeNull();
    expect(fillClaim(session([action('a2', 'Other')]), claim, outcome, at)).toBeNull();
    for (const notASession of [null, 42, [], {}, session(null)]) expect(fillClaim(notASession, claim, outcome, at)).toBeNull();
  });

  it('changes nothing on an id the live session holds twice', () => {
    const mine = { aiReview: pending('Communicate better', ago(MINUTE), 'mine') };
    const twice = session([action('a1', 'Communicate better', mine), action('a1', 'Communicate better', mine)]);
    expect(fillClaim(twice, claim, { state: 'done', verdict: 'concrete', reason: 'Clear.' }, at)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The context (T3, shared with the rewording route): what the AI reads about
// one action, built from the stored session alone, for each kind of link.

describe('buildCheckContext: what the AI reads about one action', () => {
  const retro = (extra: Json = {}): Json => ({
    id: 'r1',
    teamId: 'teamA',
    name: 'Sprint 189',
    templateLanguage: 'fr',
    phase: 'DISCUSS',
    columns: [{ id: 'c1', title: 'Went badly' }, { id: 'c2', title: 'Went well' }],
    tickets: [
      { id: 't1', colId: 'c1', text: 'Releases surprise us', authorId: 'u1', groupId: 'g1', votes: ['u1'], comments: [{ id: 'k1', authorId: 'u2', authorName: 'Léa', text: 'Again this sprint', createdAt: AT }] },
      { id: 't2', colId: 'c1', text: 'PO and devs talk past each other', authorId: 'u2', groupId: 'g1', votes: [] },
      { id: 't3', colId: 'c1', text: 'CI is slow', authorId: 'u1', groupId: null, votes: ['u1', 'u2', 'u3'] },
      { id: 't4', colId: 'c2', text: 'Pairing went well', authorId: 'u3', groupId: null, votes: [] }
    ],
    groups: [{ id: 'g1', title: 'Communication', colId: 'c1', votes: ['u1', 'u2'] }],
    actions: [
      action('a1', 'Mieux communiquer', { linkedTicketId: 'g1' }),
      action('a2', 'Weekly PO/dev sync', { linkedTicketId: 'g1', type: 'new' }),
      action('a3', 'Speed up CI', { linkedTicketId: 't3', type: 'new' }),
      action('a4', 'Shorter retros', { linkedTicketId: '__roti_follow_up__' }),
      action('a5', 'Something', { linkedTicketId: 'gone' })
    ],
    ...extra
  });

  it('reads a group topic: its title, its column, its cards and their comments, never an author', () => {
    const context = buildCheckContext(retro(), 'a1');
    expect(context).toEqual({
      sessionKind: 'retrospective',
      sessionName: 'Sprint 189',
      language: 'fr',
      topic: { kind: 'group', title: 'Communication', column: 'Went badly' },
      cards: [
        { text: 'Releases surprise us', comments: ['Again this sprint'] },
        { text: 'PO and devs talk past each other', comments: [] }
      ],
      otherTopics: ['CI is slow', 'Pairing went well'],
      otherProposals: ['Weekly PO/dev sync'],
      action: { id: 'a1', text: 'Mieux communiquer', accepted: false }
    });
    expect(JSON.stringify(context)).not.toContain('Léa');
  });

  it('reads a card topic, a ROTI follow-up and an action linked to nothing', () => {
    expect(buildCheckContext(retro(), 'a3')).toMatchObject({
      topic: { kind: 'card', title: 'CI is slow', column: 'Went badly' },
      cards: [{ text: 'CI is slow', comments: [] }],
      otherTopics: ['Communication', 'Pairing went well'],
      otherProposals: [],
      action: { id: 'a3', text: 'Speed up CI', accepted: true }
    });
    expect(buildCheckContext(retro(), 'a4')).toMatchObject({ topic: { kind: 'follow_up' }, cards: [], otherTopics: [], otherProposals: [] });
    expect(buildCheckContext(retro(), 'a5')).toMatchObject({
      topic: { kind: 'none' },
      cards: [],
      otherTopics: ['CI is slow', 'Communication', 'Pairing went well']
    });
  });

  it('writes in the template language, English for a retro from before it or in a language it does not know', () => {
    expect(buildCheckContext(retro({ templateLanguage: undefined }), 'a1')?.language).toBe('en');
    expect(buildCheckContext(retro({ templateLanguage: 'de' }), 'a1')?.language).toBe('en');
  });

  it('reads a health check dimension and what the team wrote when rating it', () => {
    const healthCheck: Json = {
      id: 'h1',
      teamId: 'teamA',
      name: 'Health Q4',
      templateId: 'team_health_fr',
      templateName: 'Santé',
      phase: 'DISCUSS',
      dimensions: [
        { id: 'd1', name: 'Vitesse', goodDescription: 'Nous livrons vite', badDescription: 'Tout traîne' },
        { id: 'd2', name: 'Plaisir', goodDescription: 'On aime', badDescription: 'Ennui' }
      ],
      ratings: { u1: { d1: { rating: 2, comment: 'Les revues bloquent' } }, u2: { d1: { rating: 3 }, d2: { rating: 5, comment: 'Top' } } },
      actions: [action('a1', 'Aller plus vite', { linkedTicketId: 'd1' }), action('a2', 'Limiter le WIP', { linkedTicketId: 'd1' })]
    };
    expect(buildCheckContext(healthCheck, 'a1')).toEqual({
      sessionKind: 'healthcheck',
      sessionName: 'Health Q4',
      language: 'fr',
      topic: { kind: 'dimension', title: 'Vitesse', good: 'Nous livrons vite', bad: 'Tout traîne' },
      cards: [{ text: 'Les revues bloquent', comments: [] }],
      otherTopics: ['Plaisir'],
      otherProposals: ['Limiter le WIP'],
      action: { id: 'a1', text: 'Aller plus vite', accepted: false }
    });
    // A team's own template carries no language: the AI writes in the action's.
    expect(buildCheckContext({ ...healthCheck, templateId: 'custom-1' }, 'a1')?.language).toBeNull();
    expect(buildCheckContext({ ...healthCheck, templateId: 'team_health_en' }, 'a1')?.language).toBe('en');
  });

  it('bounds what it hands the AI as the 48.0 review route does', () => {
    const comments = Array.from({ length: 12 }, (_, j) => ({ id: `k${j}`, text: 'm'.repeat(600) }));
    const context = buildCheckContext(retro({
      name: 'n'.repeat(500),
      tickets: Array.from({ length: 40 }, (_, i) => ({ id: `t${i}`, colId: 'c1', text: 'c'.repeat(1200), groupId: 'g1', votes: [], comments })),
      actions: [
        action('a1', 'p'.repeat(700), { linkedTicketId: 'g1' }),
        ...Array.from({ length: 25 }, (_, i) => action(`o${i}`, 'o'.repeat(600), { linkedTicketId: 'g1' }))
      ]
    }), 'a1');
    expect(context?.sessionName).toHaveLength(REVIEW_LIMITS.retroNameChars);
    expect(context?.action.text).toHaveLength(REVIEW_LIMITS.proposalChars);
    expect(context?.cards).toHaveLength(REVIEW_LIMITS.cards);
    expect(context?.cards[0].text).toHaveLength(REVIEW_LIMITS.cardChars);
    expect(context?.cards[0].comments).toHaveLength(REVIEW_LIMITS.comments);
    expect(context?.cards[0].comments[0]).toHaveLength(REVIEW_LIMITS.commentChars);
    expect(context?.otherProposals).toHaveLength(REVIEW_LIMITS.proposals);
    expect(context?.otherProposals[0]).toHaveLength(REVIEW_LIMITS.proposalChars);
  });

  // The server reads the link the screens write: plain JS cannot import it.
  it('knows the ROTI follow-up link the screens write', () => {
    expect(ROTI_FOLLOW_UP_LINK).toBe(ROTI_FOLLOW_UP_LINK_ID);
  });

  it('reads nothing for an action it cannot find or that has no words, and never throws', () => {
    expect(buildCheckContext(retro(), 'missing')).toBeNull();
    expect(buildCheckContext(retro({ actions: [action('a1', '  ')] }), 'a1')).toBeNull();
    expect(buildCheckContext(retro({ actions: [action('a1', 'Pair on reviews'), action('a1', 'Pair on reviews')] }), 'a1')).toBeNull();
    const odd = { actions: [null, 7, { id: 'a1', text: 'x', type: 'proposal', linkedTicketId: {} }], tickets: 'x', groups: [null], columns: 7, ratings: 'x', dimensions: [null] };
    for (const shape of [null, 42, [], {}, { actions: 'x' }, odd]) {
      expect(() => buildCheckContext(shape, 'a1')).not.toThrow();
    }
    expect(buildCheckContext(odd, 'a1')).toMatchObject({ topic: { kind: 'none' }, action: { id: 'a1', text: 'x' } });
  });
});

// ---------------------------------------------------------------------------
// The service (T3): the claim before the save — the AI switch read only when
// something is due, at most once per 30 s — and the run after the answer,
// which writes only into its own claim and never throws.

describe('createProposalReviews', () => {
  const AI = { enabled: true, apiUrl: 'http://127.0.0.1:1/v1' };
  const live = () => session([action('a1', 'Communicate better', { linkedTicketId: 'g1' })], {
    groups: [{ id: 'g1', title: 'Communication', colId: 'c1', votes: [] }],
    tickets: [],
    columns: [{ id: 'c1', title: 'Went badly' }]
  });

  const makeReviews = (overrides: Json = {}) => {
    let clock = NOW;
    let claims = 0;
    const aiService = {
      getAiSettings: vi.fn(async () => AI as unknown),
      checkAction: vi.fn(async (_context: unknown) => ({ verdict: 'vague', reason: 'Too broad.' }) as unknown)
    };
    const livePatch = vi.fn(async (_patch: { teamId: string; sessionId: string; purpose: string; mutate: (s: Json) => Json | null }) => 'patched');
    const log = { warn: vi.fn() };
    const reviews = createProposalReviews({
      aiService,
      livePatch,
      now: () => clock,
      newClaim: () => `c${++claims}`,
      log,
      ...overrides
    });
    return { reviews, aiService, livePatch, log, advance: (ms: number) => { clock += ms; } };
  };

  it('claims nothing, and reads no setting, when no action is due', async () => {
    const { reviews, aiService } = makeReviews();
    const blob = session([action('a1', 'x', { aiReview: done('x') })]);
    const result = await reviews.claim(blob);
    expect(result).toEqual({ blob, claims: [] });
    expect(aiService.getAiSettings).not.toHaveBeenCalled();
  });

  it('claims the due actions while AI is on', async () => {
    const { reviews } = makeReviews();
    const result = await reviews.claim(live());
    expect(result.claims).toEqual([{ actionId: 'a1', key: actionTextKey('Communicate better'), claim: 'c1' }]);
    expect(result.blob.actions[0].aiReview).toMatchObject({ state: 'pending', claim: 'c1' });
  });

  it('claims nothing while AI is off, or when its settings cannot be read', async () => {
    const off = makeReviews();
    off.aiService.getAiSettings.mockResolvedValue(null);
    expect((await off.reviews.claim(live())).claims).toEqual([]);

    const unreadable = makeReviews();
    unreadable.aiService.getAiSettings.mockRejectedValue(new Error('database down'));
    const blob = live();
    expect(await unreadable.reviews.claim(blob)).toEqual({ blob, claims: [] });
  });

  it('reads the AI switch at most once per 30 seconds', async () => {
    const { reviews, aiService, advance } = makeReviews();
    await reviews.claim(live());
    advance(29_999);
    await reviews.claim(live());
    expect(aiService.getAiSettings).toHaveBeenCalledTimes(1);
    advance(1);
    await reviews.claim(live());
    expect(aiService.getAiSettings).toHaveBeenCalledTimes(2);
  });

  // A super-admin who saves the AI settings: the pod that saved them reads the
  // switch again at its next due write (superAdminRoutes.js), the others
  // within the 30 seconds above.
  it('reads the AI switch again once it is told the settings were saved', async () => {
    const { reviews, aiService, advance } = makeReviews();
    aiService.getAiSettings.mockResolvedValueOnce(null);
    expect((await reviews.claim(live())).claims).toEqual([]);
    advance(1_000);
    reviews.forgetAiSwitch();
    expect((await reviews.claim(live())).claims).toHaveLength(1);
    expect(aiService.getAiSettings).toHaveBeenCalledTimes(2);
  });

  it('checks each claimed action with its context, then fills its own claim in the live session', async () => {
    const { reviews, aiService, livePatch } = makeReviews();
    const { blob, claims } = await reviews.claim(live());
    const saved: Json = { ...blob, _rev: 5 };

    await reviews.start('s1', saved, claims);

    expect(aiService.checkAction).toHaveBeenCalledWith(buildCheckContext(saved, 'a1'));
    expect(livePatch).toHaveBeenCalledTimes(1);
    const { teamId, sessionId, mutate } = livePatch.mock.calls[0][0];
    expect({ teamId, sessionId }).toEqual({ teamId: 'teamA', sessionId: 's1' });
    expect(mutate(saved)?.actions[0].aiReview).toEqual({
      state: 'done', key: actionTextKey('Communicate better'), at: new Date(NOW).toISOString(), verdict: 'vague', reason: 'Too broad.'
    });
    // Another claim holds the text by then: nothing is written.
    const reclaimed = { ...saved, actions: [{ ...saved.actions[0], aiReview: { ...saved.actions[0].aiReview, claim: 'c9' } }] };
    expect(mutate(reclaimed)).toBeNull();
  });

  // One write can claim many actions at once (the facilitator turns the switch
  // on, or the first write to a session saved before 49.0), and their answers
  // can land together. Each fill used to be a patch of its own, so they raced
  // one another through the same compare-and-swap: as few as three landed, and
  // the rest stayed "in progress" until a write claimed them again 2 minutes
  // later, for one more AI call each. The fills of one session now go through
  // one patch at a time, and those ready together through one patch.
  it('fills every claim of a burst whose answers land together, in fewer patches than claims', async () => {
    const texts = ['Pair on the release job', 'Write the onboarding page', 'Book the demo room', 'Rotate the on-call', 'Share the calendar'];
    let stored: Json = session(texts.map((text, i) => action(`a${i + 1}`, text, { linkedTicketId: 'g1' })), {
      groups: [{ id: 'g1', title: 'Communication', colId: 'c1', votes: [] }],
      tickets: [],
      columns: [{ id: 'c1', title: 'Went badly' }]
    });
    // A compare-and-swap like the store's: a patch saves only on the revision
    // it read, and reads again (three attempts) when another landed meanwhile.
    const livePatch = vi.fn(async ({ mutate }: { mutate: (s: Json) => Json | null }) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const read = stored;
        await new Promise((resolve) => setTimeout(resolve, 1));
        const next = mutate(read);
        if (!next) return 'unchanged';
        if (stored._rev !== read._rev) continue;
        stored = { ...next, _rev: read._rev + 1 };
        return 'patched';
      }
      return 'conflict';
    });
    const { reviews } = makeReviews({ livePatch });
    const { blob, claims } = await reviews.claim(stored);
    expect(claims).toHaveLength(5);
    stored = { ...blob, _rev: 5 };

    await reviews.start('s1', stored, claims);

    expect(stored.actions.map((entry: Json) => entry.aiReview?.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(livePatch.mock.calls.length).toBeLessThan(claims.length);
  });

  // What every patch of a run writes, applied in order to the saved state.
  const patched = (saved: Json, livePatch: ReturnType<typeof makeReviews>['livePatch']) => {
    let state: Json = saved;
    for (const call of livePatch.mock.calls) state = call[0].mutate(state) ?? state;
    return state;
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
  const sixActions = () => session([
    'Pair on the release job', 'Write the onboarding page', 'Book the demo room',
    'Rotate the on-call', 'Share the calendar', 'Shorten the stand-up'
  ].map((text, i) => action(`a${i + 1}`, text)));

  // Every claim used to ask the AI at once, with no bound on a pod: writes to
  // several sessions sent it as many requests together as they held actions.
  it(`asks the AI about at most ${ACTION_CHECK_BOUNDS.runsPerPod} actions at once on a pod; the others wait their turn`, async () => {
    expect(ACTION_CHECK_BOUNDS.runsPerPod).toBe(4);
    const answers: Array<(value: unknown) => void> = [];
    const { reviews, aiService, livePatch } = makeReviews();
    aiService.checkAction.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const { blob, claims } = await reviews.claim(sixActions());
    expect(claims).toHaveLength(6);

    const running = reviews.start('s1', blob, claims);
    await flush();
    expect(aiService.checkAction).toHaveBeenCalledTimes(4);
    answers[0]({ verdict: 'concrete', reason: 'Clear.' });
    await flush();
    expect(aiService.checkAction).toHaveBeenCalledTimes(5);
    answers[1]({ verdict: 'concrete', reason: 'Clear.' });
    await flush();
    expect(aiService.checkAction).toHaveBeenCalledTimes(6);
    for (const answer of answers.slice(2)) answer({ verdict: 'vague', reason: 'Too broad.' });
    await running;
    expect(patched(blob, livePatch).actions.map((entry: Json) => entry.aiReview.state)).toEqual(Array(6).fill('done'));
  });

  it('gives a turn back at the deadline of a check the AI never answers', async () => {
    const { reviews, aiService } = makeReviews({ runsPerPod: 1, runDeadlineMs: 20 });
    aiService.checkAction.mockImplementationOnce(() => new Promise(() => {}));
    const { blob, claims } = await reviews.claim(session([action('a1', 'Pair on reviews'), action('a2', 'Book the demo room')]));
    await reviews.start('s1', blob, claims);
    expect(aiService.checkAction).toHaveBeenCalledTimes(2);
  });

  // A check that waited too long for its turn could be answered after its
  // claim expired, when a later write may have claimed the text again: it asks
  // the AI nothing, and is stored as a failure, tried again 2 minutes later.
  it('stores a failure, and asks the AI nothing, for a check whose turn does not come in time', async () => {
    // gstack-timing-ok: compares configured bounds with each other, never a measured time.
    expect(ACTION_CHECK_TIMING.turnWaitMs + ACTION_CHECK_TIMING.runDeadlineMs).toBeLessThanOrEqual(ACTION_CHECK_TIMING.claimLifetimeMs);
    const { reviews, aiService, livePatch } = makeReviews({ runsPerPod: 1, turnWaitMs: 20, runDeadlineMs: 200 });
    aiService.checkAction.mockImplementation(() => new Promise(() => {}));
    const { blob, claims } = await reviews.claim(session([action('a1', 'Pair on reviews'), action('a2', 'Book the demo room')]));
    await reviews.start('s1', blob, claims);
    expect(aiService.checkAction).toHaveBeenCalledTimes(1);
    expect(patched(blob, livePatch).actions.map((entry: Json) => entry.aiReview.state)).toEqual(['failed', 'failed']);
  });

  it(`claims at most ${ACTION_CHECK_BOUNDS.claimsPerWrite} actions in one write, unless told otherwise`, async () => {
    const twelve = session(Array.from({ length: 12 }, (_, i) => action(`a${i}`, `Action ${i}`)));
    expect((await makeReviews().reviews.claim(twelve)).claims).toHaveLength(10);
    expect((await makeReviews({ claimsPerWrite: 1 }).reviews.claim(twelve)).claims).toHaveLength(1);
  });

  it('claims, in a finished session, only what the write adds, and reads no setting for the rest', async () => {
    const { reviews, aiService } = makeReviews();
    const closed = session([action('a1', 'Communicate better')], { status: 'CLOSED', phase: 'CLOSE' });
    const reread = await reviews.claim(closed, closed);
    expect(reread).toEqual({ blob: closed, claims: [] });
    expect(aiService.getAiSettings).not.toHaveBeenCalled();

    const followUp = { ...closed, actions: [...closed.actions, action('f1', 'Shorten the retro', { linkedTicketId: ROTI_FOLLOW_UP_LINK })] };
    expect((await reviews.claim(followUp, closed)).claims.map((entry) => entry.actionId)).toEqual(['f1']);
  });

  it('writes the claims of different sessions independently, each into its own session', async () => {
    const states: Record<string, Json> = {};
    const livePatch = vi.fn(async ({ sessionId, mutate }: { sessionId: string; mutate: (s: Json) => Json | null }) => {
      const next = mutate(states[sessionId]);
      if (!next) return 'unchanged';
      states[sessionId] = next;
      return 'patched';
    });
    const { reviews } = makeReviews({ livePatch });
    const first = await reviews.claim(live());
    const second = await reviews.claim(live());
    states.s1 = first.blob;
    states.s2 = second.blob;

    await Promise.all([reviews.start('s1', first.blob, first.claims), reviews.start('s2', second.blob, second.claims)]);

    expect(livePatch).toHaveBeenCalledTimes(2);
    expect(livePatch.mock.calls.map(([patch]) => patch.sessionId).sort()).toEqual(['s1', 's2']);
    expect(states.s1.actions[0].aiReview).toMatchObject({ state: 'done', verdict: 'vague' });
    expect(states.s2.actions[0].aiReview).toMatchObject({ state: 'done', verdict: 'vague' });
  });

  it('stores a failure when the AI fails, answers nothing, or is slower than the deadline', async () => {
    for (const answer of [
      () => Promise.reject(new Error('AI API error 502')),
      () => Promise.resolve(null),
      () => new Promise(() => {})
    ]) {
      const { reviews, aiService, livePatch } = makeReviews({ runDeadlineMs: 20 });
      aiService.checkAction.mockImplementation(answer);
      const { blob, claims } = await reviews.claim(live());
      await reviews.start('s1', blob, claims);
      const { mutate } = livePatch.mock.calls[0][0];
      expect(mutate(blob)?.actions[0].aiReview).toEqual({ state: 'failed', key: actionTextKey('Communicate better'), at: new Date(NOW).toISOString() });
    }
  });

  it('never throws once the write is answered, whatever fails', async () => {
    const { reviews, aiService, livePatch } = makeReviews();
    aiService.checkAction.mockImplementation(() => { throw new Error('synchronous'); });
    livePatch.mockRejectedValue(new Error('store down'));
    const { blob, claims } = await reviews.claim(live());
    await expect(reviews.start('s1', blob, claims)).resolves.toBeUndefined();
    for (const [state, list] of [[null, claims], [blob, null], [blob, 'x'], [42, [{ actionId: 7 }]]] as const) {
      expect(() => reviews.start('s1', state, list)).not.toThrow();
      await expect(reviews.start('s1', state, list)).resolves.toBeUndefined();
    }
  });

  it('does nothing as the no-op the socket handlers default to', async () => {
    const blob = live();
    expect(await NO_OP_PROPOSAL_REVIEWS.claim(blob)).toEqual({ blob, claims: [] });
    await expect(NO_OP_PROPOSAL_REVIEWS.start('s1', blob, [])).resolves.toBeUndefined();
    expect(() => NO_OP_PROPOSAL_REVIEWS.forgetAiSwitch()).not.toThrow();
  });
});
