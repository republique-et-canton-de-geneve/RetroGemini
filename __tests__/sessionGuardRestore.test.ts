// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  findProtectedFieldViolations,
  keepValidFacilitatorId,
  restoreProtectedFields,
  isSameSessionState,
  PROTECTED_SESSION_FIELDS,
  PROTECTED_SETTINGS_FIELDS
} from '../server/services/sessionGuard.js';

/**
 * Incident ISS (2026-10-12): a participant whose cached team record predated a
 * Dashboard rename sent the old `name` with every write. `name` is
 * facilitator-only, so the server refused the **whole** write — the tickets in
 * it included — healed the sender, and the client re-sent the same blob three
 * times a second, forever. Each unconfirmed card left the author's screen 60 s
 * later: "the tickets disappear one by one".
 *
 * The server now restores the facilitator-only fields from its own state and
 * keeps the rest. That is only safe if restoring is exactly as strict as
 * refusing was: these tests pin that equivalence for every protected entry, so
 * a field added to the guard later is covered the day it is added.
 */

type Blob = Record<string, unknown>;

const authoritative = (): Blob => ({
  id: 's1',
  teamId: 'teamA',
  name: 'Retro B',
  date: '2026-10-12',
  status: 'IN_PROGRESS',
  phase: 'BRAINSTORM',
  icebreakerQuestion: 'What made you smile?',
  columns: [{ id: 'c1', title: 'Went well' }],
  discussionFocusId: null,
  templateLanguage: 'en',
  closedActionsSnapshot: [{ id: 'a1', impactDeferredBy: null }],
  leftUsers: ['gone1'],
  settings: {
    isAnonymous: false,
    maxVotes: 3,
    oneVotePerTicket: false,
    revealBrainstorm: false,
    revealHappiness: false,
    revealRoti: false,
    revealActionImpact: false,
    colorBy: 'column',
    showParticipantVotes: false,
    timerInitial: 300,
    timerRunning: false,
    timerSeconds: 300
  },
  tickets: [{ id: 't0', colId: 'c1', text: 'Existing', authorId: 'fac1', votes: [] }],
  happiness: {},
  _rev: 4
});

// A value guaranteed to differ from whatever the authoritative state holds.
const differentValue = (current: unknown): unknown => {
  if (typeof current === 'boolean') return !current;
  if (typeof current === 'number') return current + 7;
  if (Array.isArray(current)) return [...current, { id: 'planted' }];
  if (current && typeof current === 'object') return { ...current, planted: true };
  if (current == null) return 'planted-value';
  return `${String(current)} (tampered)`;
};

describe('restoreProtectedFields', () => {
  it('restores every top-level facilitator-only field and leaves the rest alone', () => {
    // Guards the equivalence the whole fix rests on: after restoration the
    // guard finds nothing, for every protected field, so a participant can
    // never change one by riding a legitimate change along with it.
    for (const field of PROTECTED_SESSION_FIELDS) {
      const auth = authoritative();
      const incoming = structuredClone(auth);
      incoming[field] = differentValue(auth[field]);
      incoming.tickets = [...(auth.tickets as Blob[]), { id: 't1', colId: 'c1', text: 'Mine', authorId: 'par1', votes: [] }];

      const result = restoreProtectedFields(incoming, auth);

      expect('blob' in result, field).toBe(true);
      if (!('blob' in result)) continue;
      expect(findProtectedFieldViolations(result.blob, auth), field).toEqual([]);
      expect(result.restored, field).toEqual([field]);
      // The participant's own change survives restoration.
      expect(result.blob.tickets, field).toEqual(incoming.tickets);
    }
  });

  // The loop below tests the mechanism for whatever the list holds; this says
  // what it must hold. A participant who could write these would lift the vote
  // budget, reopen voting or show the totals the facilitator hid (42.1).
  it('protects the open board’s vote settings', () => {
    expect(PROTECTED_SETTINGS_FIELDS).toEqual(expect.arrayContaining([
      'unlimitedVotes', 'votingDisabled', 'voteCountHidden', 'revealBrainstorm', 'oneVotePerTicket', 'maxVotes', 'isAnonymous', 'colorBy',
    ]));
  });

  // Whether the actions of a session go to the AI on their own (49.0): the
  // facilitator's call, in retros and health checks. A participant who could
  // write it would turn the check off for everyone, or on against the
  // facilitator's choice.
  it('protects the switch of the automatic AI check of actions', () => {
    expect(PROTECTED_SETTINGS_FIELDS).toContain('aiActionReview');
  });

  // The Welcome step's opening question (docs/agents/mood.md): the facilitator
  // chooses it. A participant who could write it would change the question
  // everyone is answering, and the answers the screens count.
  it('protects the opening question, and puts it back when a participant writes it', () => {
    expect(PROTECTED_SETTINGS_FIELDS).toContain('moodQuestion');
    const auth = authoritative();
    (auth.settings as Blob).moodQuestion = 'energy';
    const incoming = structuredClone(auth);
    (incoming.settings as Blob).moodQuestion = 'safety';
    incoming.moodAnswers = { par1: { energy: 4 } };

    const result = restoreProtectedFields(incoming, auth);

    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    expect((result.blob.settings as Blob).moodQuestion).toBe('energy');
    // The participant's own answer rides along untouched.
    expect(result.blob.moodAnswers).toEqual({ par1: { energy: 4 } });
  });

  // Whether kudos can be given in the session (docs/agents/session-tools.md):
  // the facilitator's call, in retros and health checks. A participant who
  // could write it would turn kudos back on after the facilitator turned them
  // off, or off for everyone.
  it('protects the switch that turns kudos off for a session, and restores it', () => {
    expect(PROTECTED_SETTINGS_FIELDS).toContain('kudosDisabled');
    const auth = authoritative();
    (auth.settings as Blob).kudosDisabled = true;
    const incoming = structuredClone(auth);
    delete (incoming.settings as Blob).kudosDisabled;
    incoming.kudos = [{ id: 'k1', kind: 'thanks', fromId: 'par1', toId: 'fac1', createdAt: 1 }];
    const result = restoreProtectedFields(incoming, auth);
    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    expect((result.blob.settings as Blob).kudosDisabled).toBe(true);
    expect(result.restored).toEqual(['settings.kudosDisabled']);
    // The kudos a participant gives, and the polls, stay everyone's to write.
    expect(result.blob.kudos).toEqual(incoming.kudos);
  });

  // Which numbers of a retro's name go up decides the next retro's proposed
  // name (46.0): the facilitator chooses it when starting the retro.
  // 51.0 (utils/sessionFacilitator.js): who facilitates the session is the
  // facilitator's to choose, and the team's facilitator's to take back —
  // the one field the guard leaves to them while another member facilitates.
  it('protects who facilitates the session, and keeps it for the team’s facilitator to take back', () => {
    const named = { ...authoritative(), facilitatorId: 'm-alice' };
    const takeOver = { ...named, facilitatorId: 'm-bob', phase: 'VOTE' };
    expect(findProtectedFieldViolations(takeOver, named)).toEqual(['phase', 'facilitatorId']);
    const asParticipant = restoreProtectedFields(takeOver, named);
    expect(asParticipant.restored).toEqual(['phase', 'facilitatorId']);
    expect(asParticipant.blob).toMatchObject({ facilitatorId: 'm-alice', phase: 'BRAINSTORM' });
    const asTeamFacilitator = restoreProtectedFields(takeOver, named, { keep: ['facilitatorId'] });
    expect(asTeamFacilitator.restored).toEqual(['phase']);
    expect(asTeamFacilitator.blob).toMatchObject({ facilitatorId: 'm-bob', phase: 'BRAINSTORM' });
  });

  it('puts back a facilitator that is not a member id, whoever sends it', () => {
    const named = { ...authoritative(), facilitatorId: 'm-alice' };
    for (const planted of ['__proto__', '', 'a b', 42, {}, ['m-bob']]) {
      const shaped = keepValidFacilitatorId({ ...named, facilitatorId: planted }, named);
      expect(shaped.restored, JSON.stringify(planted)).toEqual(['facilitatorId']);
      expect(shaped.blob.facilitatorId).toBe('m-alice');
    }
    // Removed when the stored state names nobody, or when there is none yet.
    expect('facilitatorId' in keepValidFacilitatorId({ ...authoritative(), facilitatorId: 'a b' }, authoritative()).blob).toBe(false);
    expect('facilitatorId' in keepValidFacilitatorId({ ...authoritative(), facilitatorId: 'a b' }, null).blob).toBe(false);
    // A value of another shape already stored is dropped too, never written back.
    const corrupt = { ...authoritative(), facilitatorId: '__proto__' };
    expect('facilitatorId' in keepValidFacilitatorId(corrupt, corrupt).blob).toBe(false);
    // A member id, or nobody, is the sender's to choose: returned untouched.
    for (const chosen of ['m-bob', null, undefined]) {
      const incoming = { ...named, facilitatorId: chosen };
      expect(keepValidFacilitatorId(incoming, named)).toEqual({ blob: incoming, restored: [] });
    }
  });

  // A value of another shape already stored (written through a pod older than
  // 51.0, which does not guard the field, or by an edit of the database) names
  // nobody. The guard reads it as absent: the next write drops it, a
  // participant's included, and nothing writes it back.
  it('never writes back a facilitator of another shape already stored, whoever writes next', () => {
    const corrupt: Blob = { ...authoritative(), facilitatorId: 'not a member id' };
    const card = { ...structuredClone(corrupt), tickets: [...(corrupt.tickets as unknown[]), { id: 't1', colId: 'c1', text: 'New', authorId: 'par1', votes: [] }] };
    const shaped = keepValidFacilitatorId(card, corrupt).blob;
    expect(findProtectedFieldViolations(shaped, corrupt)).toEqual([]);
    expect(restoreProtectedFields(shaped, corrupt)).toEqual({ blob: shaped, restored: [] });
    // A member id a participant plants is removed, not swapped for that value.
    const takeOver = restoreProtectedFields({ ...structuredClone(corrupt), facilitatorId: 'm-bob' }, corrupt);
    expect(takeOver.restored).toEqual(['facilitatorId']);
    expect('facilitatorId' in takeOver.blob).toBe(false);
  });

  it('protects the numbers a retro name moves up', () => {
    expect(PROTECTED_SESSION_FIELDS).toContain('nameIncrements');
  });

  // The facilitator draws who answers the icebreaker (utils/speakerDraw.ts): a
  // participant who could write it would put another name on every screen, or
  // skip their own turn.
  it('protects who was drawn to answer the icebreaker', () => {
    expect(PROTECTED_SESSION_FIELDS).toContain('speakerDraw');
    const auth = { ...authoritative(), speakerDraw: { currentId: 'fac1', drawnIds: ['fac1'], round: 1 } };
    const incoming = { ...structuredClone(auth), speakerDraw: { currentId: 'par1', drawnIds: ['fac1', 'par1'], round: 1 } };
    const result = restoreProtectedFields(incoming, auth);
    expect('blob' in result && result.blob.speakerDraw).toEqual(auth.speakerDraw);
  });

  // The board options (utils/voteOptions.ts, utils/discussScope.ts): whether
  // "I'm finished" waits for every vote, and which topics Discuss takes up,
  // are the facilitator's call. A participant who could write them would
  // finish with votes in hand, or choose what the room discusses. The vote
  // round says that everyone's votes were reset: a participant who could move
  // it would make every screen drop its own unconfirmed votes.
  it('protects the board options and the round of a vote reset', () => {
    expect(PROTECTED_SETTINGS_FIELDS).toEqual(expect.arrayContaining(['mustCastAllVotes', 'discussScope', 'discussTopCount']));
    expect(PROTECTED_SESSION_FIELDS).toContain('voteRound');
    const auth: Blob = {
      ...authoritative(),
      voteRound: 2,
      settings: { ...(authoritative().settings as Blob), mustCastAllVotes: true, discussScope: 'top', discussTopCount: 3 },
    };
    const incoming = structuredClone(auth);
    incoming.voteRound = 3;
    incoming.settings = { ...(auth.settings as Blob), mustCastAllVotes: false, discussScope: 'all' };
    delete (incoming.settings as Blob).discussTopCount;

    const result = restoreProtectedFields(incoming, auth);

    expect(result.restored).toEqual(['voteRound', 'settings.mustCastAllVotes', 'settings.discussScope', 'settings.discussTopCount']);
    expect(result.blob).toMatchObject({ voteRound: 2, settings: { mustCastAllVotes: true, discussScope: 'top', discussTopCount: 3 } });
  });

  it('restores every facilitator-only setting and keeps the timer runtime fields', () => {
    for (const field of PROTECTED_SETTINGS_FIELDS) {
      const auth = authoritative();
      const incoming = structuredClone(auth);
      const settings = incoming.settings as Blob;
      settings[field] = differentValue((auth.settings as Blob)[field]);
      // Every client legitimately writes the timer runtime fields.
      settings.timerRunning = true;
      settings.timerStartedAt = 1234;

      const result = restoreProtectedFields(incoming, auth);

      expect('blob' in result, field).toBe(true);
      if (!('blob' in result)) continue;
      expect(findProtectedFieldViolations(result.blob, auth), field).toEqual([]);
      expect(result.restored, field).toEqual([`settings.${field}`]);
      expect((result.blob.settings as Blob).timerRunning, field).toBe(true);
      expect((result.blob.settings as Blob).timerStartedAt, field).toBe(1234);
    }
  });

  it('removes a protected field the authoritative state does not have', () => {
    // "Restore" means "make it what the server has", and the server may have
    // nothing: a legacy health check has no timerInitial, a retro no reviewSummary.
    const auth = authoritative();
    delete auth.reviewSummary;
    delete (auth.settings as Blob).timerInitial;
    const incoming = structuredClone(auth);
    incoming.reviewSummary = 'Planted summary';
    (incoming.settings as Blob).timerInitial = 420;

    const result = restoreProtectedFields(incoming, auth);

    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    expect(result.blob).not.toHaveProperty('reviewSummary');
    expect(result.blob.settings).not.toHaveProperty('timerInitial');
    expect(result.restored).toEqual(['reviewSummary', 'settings.timerInitial']);
    expect(findProtectedFieldViolations(result.blob, auth)).toEqual([]);
  });

  it('drops leftUsers additions but keeps removals', () => {
    // Only the facilitator marks someone as having left; anyone clears a mark,
    // because every client clears the mark of a participant who reconnects.
    const auth = { ...authoritative(), leftUsers: ['gone1', 'gone2'] };
    const incoming = { ...structuredClone(auth), leftUsers: ['gone2', 'par7'] };

    const result = restoreProtectedFields(incoming, auth);

    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    expect(result.blob.leftUsers).toEqual(['gone2']);
    expect(result.restored).toEqual(['leftUsers']);
    expect(findProtectedFieldViolations(result.blob, auth)).toEqual([]);
  });

  it('reports nothing restored for a pure removal from leftUsers', () => {
    const auth = { ...authoritative(), leftUsers: ['gone1', 'gone2'] };
    const incoming = { ...structuredClone(auth), leftUsers: ['gone2'] };

    const result = restoreProtectedFields(incoming, auth);

    expect(result).toEqual({ blob: incoming, restored: [] });
  });

  it('refuses shapes it cannot restore field by field', () => {
    const auth = authoritative();
    expect(restoreProtectedFields({ ...structuredClone(auth), leftUsers: 'par1' }, auth)).toEqual({ reject: 'malformed' });
    expect(restoreProtectedFields({ ...structuredClone(auth), settings: 'open' }, auth)).toEqual({ reject: 'malformed' });
    expect(restoreProtectedFields({ ...structuredClone(auth), settings: [1, 2] }, auth)).toEqual({ reject: 'malformed' });
  });

  it('rebuilds the protected settings when the blob carries none', () => {
    const auth = authoritative();
    const { settings: _dropped, ...withoutSettings } = structuredClone(auth);

    const result = restoreProtectedFields(withoutSettings, auth);

    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    expect(findProtectedFieldViolations(result.blob, auth)).toEqual([]);
  });

  it('never mutates its inputs, and never shares a restored value with the authoritative state', () => {
    const auth = authoritative();
    const incoming = structuredClone(auth);
    incoming.columns = [{ id: 'c9', title: 'Hijacked' }];
    (incoming.settings as Blob).revealBrainstorm = true;
    incoming.leftUsers = ['gone1', 'par1'];
    const authBefore = structuredClone(auth);
    const incomingBefore = structuredClone(incoming);

    const result = restoreProtectedFields(incoming, auth);

    expect(auth).toEqual(authBefore);
    expect(incoming).toEqual(incomingBefore);
    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    // A later edit of the saved blob must not reach into the cached state.
    expect(result.blob.columns).not.toBe(auth.columns);
    expect(result.blob.settings).not.toBe(auth.settings);
  });

  it('returns the incoming blob untouched when nothing protected differs', () => {
    const auth = authoritative();
    const incoming = { ...structuredClone(auth), happiness: { par1: 4 } };

    expect(restoreProtectedFields(incoming, auth)).toEqual({ blob: incoming, restored: [] });
  });
});

// Columns can be reordered now (38.0), and only the facilitator may: the
// guard catches a participant's pure reorder because it compares arrays in
// order. A later change making that comparison order-insensitive would let any
// participant rearrange the board for everyone, and nothing else would fail.
describe('a column reorder is facilitator-only', () => {
  it('reports a participant swapping two columns, and puts the stored order back', () => {
    const auth = authoritative();
    auth.columns = [{ id: 'c1', title: 'Went well' }, { id: 'c2', title: 'To improve' }];
    const incoming = structuredClone(auth);
    incoming.columns = [(auth.columns as Blob[])[1], (auth.columns as Blob[])[0]];

    expect(findProtectedFieldViolations(incoming, auth)).toContain('columns');
    const result = restoreProtectedFields(incoming, auth);
    expect('blob' in result).toBe(true);
    if (!('blob' in result)) return;
    expect((result.blob.columns as Blob[]).map((column) => column.id)).toEqual(['c1', 'c2']);
    expect(result.restored).toEqual(['columns']);
  });
});

describe('isSameSessionState', () => {
  it('ignores the revision stamp and the save time', () => {
    const auth = authoritative();
    expect(isSameSessionState({ ...structuredClone(auth), _rev: 1, _updatedAt: 'x' }, auth)).toBe(true);
  });

  it('sees a participant change, however small', () => {
    const auth = authoritative();
    expect(isSameSessionState({ ...structuredClone(auth), happiness: { par1: 4 } }, auth)).toBe(false);
  });
});
