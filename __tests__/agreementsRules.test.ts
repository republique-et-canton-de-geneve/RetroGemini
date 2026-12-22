import { describe, it, expect } from 'vitest';
import {
  AGREEMENT_SOURCE_NAME_MAX_LENGTH,
  AGREEMENT_TEXT_MAX_LENGTH,
  agreementNumbers,
  agreementsAcceptedIn,
  agreementTally,
  cleanAgreementSourceName,
  cleanAgreementText,
  isAgreementId,
  isAgreementVote,
  proposalDecision,
  readAgreementProposals,
  readAgreements,
  sessionAgreementMirror,
  shownAgreements
} from '../utils/agreements.js';

// Half a surrogate pair, which PostgreSQL's `::jsonb` refuses.
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/**
 * The rules the agreement routes and the screens share (AGENTS.md, *Team
 * agreements*): what a valid text, id and vote are, which agreements a
 * session mirrors, the number each one in force is shown with, and how a
 * proposal's decision is read.
 */

const agreement = (id: string, extra: Record<string, unknown> = {}) => ({ id, text: `Text ${id}`, createdAt: 1, ...extra });

describe('cleanAgreementText', () => {
  it('trims, folds every run of whitespace into one space and keeps the wording', () => {
    expect(cleanAgreementText('  We  start\non time\t ')).toEqual({ ok: true, text: 'We start on time' });
  });

  it('refuses an empty text, a non-string and a text over the limit', () => {
    expect(cleanAgreementText('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(cleanAgreementText(42)).toEqual({ ok: false, reason: 'empty' });
    expect(cleanAgreementText('a'.repeat(AGREEMENT_TEXT_MAX_LENGTH))).toEqual({ ok: true, text: 'a'.repeat(AGREEMENT_TEXT_MAX_LENGTH) });
    expect(cleanAgreementText('a'.repeat(AGREEMENT_TEXT_MAX_LENGTH + 1))).toEqual({ ok: false, reason: 'too_long' });
  });

  it('drops control characters rather than storing them', () => {
    expect(cleanAgreementText('Be\u0000 kind\u0007')).toEqual({ ok: true, text: 'Be kind' });
  });

  // PostgreSQL's ::jsonb refuses the escape Node writes for half an emoji
  // (docs/agents/data-persistence.md): a lone surrogate is never stored, a
  // whole emoji always is.
  it('drops half an emoji and keeps a whole one', () => {
    const cleaned = cleanAgreementText('Ship \ud83d it \ude00 \ud83d\ude00');
    expect(cleaned).toEqual({ ok: true, text: 'Ship it \ud83d\ude00' });
    expect(cleaned.ok && LONE_SURROGATE.test(cleaned.text)).toBe(false);
  });
});

describe('cleanAgreementSourceName', () => {
  // A session's name has no length limit of its own: the agreement keeps it
  // cut, and a cut never halves an emoji (utils/textCut.js).
  it('cuts a long name without ever halving an emoji', () => {
    const name = `${'a'.repeat(AGREEMENT_SOURCE_NAME_MAX_LENGTH - 1)}\ud83d\ude00 and more`;
    const kept = cleanAgreementSourceName(name);
    expect(kept).toBe('a'.repeat(AGREEMENT_SOURCE_NAME_MAX_LENGTH - 1));
    expect(LONE_SURROGATE.test(kept)).toBe(false);
  });

  it('keeps a whole emoji that fits, and the wording', () => {
    expect(cleanAgreementSourceName('  Sprint\t12 \ud83d\ude80 ')).toBe('Sprint 12 \ud83d\ude80');
  });

  it('drops control characters and half an emoji, as the text rule does', () => {
    expect(cleanAgreementSourceName('Sprint\u0000 12\ud83d')).toBe('Sprint 12');
  });

  it('reads anything but text as no name', () => {
    expect(cleanAgreementSourceName(undefined)).toBe('');
    expect(cleanAgreementSourceName(42)).toBe('');
  });
});

describe('ids and votes', () => {
  it('accepts short url-safe ids only', () => {
    expect(isAgreementId('agr_abc-12')).toBe(true);
    expect(isAgreementId('')).toBe(false);
    expect(isAgreementId('a b')).toBe(false);
    expect(isAgreementId('x'.repeat(65))).toBe(false);
    expect(isAgreementId(7)).toBe(false);
  });

  it('knows the three straw votes and nothing else', () => {
    expect(['up', 'neutral', 'down'].every(isAgreementVote)).toBe(true);
    expect(isAgreementVote('maybe')).toBe(false);
  });
});

describe('reading stored data', () => {
  it('keeps only well-formed agreements, in their order', () => {
    expect(readAgreements([agreement('a'), { id: 'b' }, null, 'x', agreement('c')]).map((a) => a.id)).toEqual(['a', 'c']);
    expect(readAgreements(undefined)).toEqual([]);
    expect(readAgreements({ a: 1 })).toEqual([]);
  });

  it('keeps only well-formed proposals', () => {
    const good = { id: 'p1', text: 'Cameras on', authorId: 'u1', createdAt: 2 };
    expect(readAgreementProposals([good, { id: 'p2', text: '' }, 3])).toEqual([good]);
  });
});

describe('what a session shows', () => {
  const list = [
    agreement('a'),
    agreement('b', { archivedAt: 5 }),
    agreement('c', { archivedAt: 6, source: { kind: 'retrospective', id: 's1', name: 'Retro 1' } }),
    agreement('d', { source: { kind: 'retrospective', id: 's1', name: 'Retro 1', proposalId: 'p9' } })
  ];

  it('mirrors the active agreements and the ones this session produced', () => {
    expect(sessionAgreementMirror(list, 's1').map((a) => a.id)).toEqual(['a', 'c', 'd']);
    expect(sessionAgreementMirror(list, 'other').map((a) => a.id)).toEqual(['a', 'd']);
  });

  it('prefers the session mirror over the team copy, and falls back to the team copy', () => {
    expect(shownAgreements({ teamAgreements: [agreement('m')] }, list).map((a) => a.id)).toEqual(['m']);
    expect(shownAgreements({}, list).map((a) => a.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(shownAgreements(null, undefined)).toEqual([]);
  });

  it('lists the agreements accepted in one session', () => {
    expect(agreementsAcceptedIn(list, 's1').map((a) => a.id)).toEqual(['c', 'd']);
  });
});

describe('agreementNumbers', () => {
  const list = [
    agreement('a'),
    agreement('b', { archivedAt: 5 }),
    agreement('c', { archivedAt: 6, source: { kind: 'retrospective', id: 's1', name: 'Retro 1' } }),
    agreement('d', { source: { kind: 'retrospective', id: 's1', name: 'Retro 1' } }),
    agreement('e')
  ];

  it('numbers the agreements in force from 1, in the list’s order, and no archived one', () => {
    expect([...agreementNumbers(list)]).toEqual([['a', 1], ['d', 2], ['e', 3]]);
  });

  it('gives the same numbers to a session’s copy of the list, whichever session it is', () => {
    expect([...agreementNumbers(sessionAgreementMirror(list, 's1'))]).toEqual([...agreementNumbers(list)]);
    expect([...agreementNumbers(sessionAgreementMirror(list, 'other'))]).toEqual([...agreementNumbers(list)]);
  });

  it('closes the gap when one is archived, and gives it back its place once restored', () => {
    const archived = list.map((entry) => (entry.id === 'a' ? { ...entry, archivedAt: 9 } : entry));
    expect([...agreementNumbers(archived)]).toEqual([['d', 1], ['e', 2]]);
    expect(agreementNumbers(list).get('a')).toBe(1);
  });

  it('counts nothing it cannot read', () => {
    expect([...agreementNumbers([null, { id: 'x' }, agreement('a'), 'text', agreement('b')])]).toEqual([['a', 1], ['b', 2]]);
    expect(agreementNumbers(undefined).size).toBe(0);
  });
});

describe('proposal decisions and tallies', () => {
  it('reads an acceptance from the decisions or from an agreement that names the proposal', () => {
    expect(proposalDecision({ agreementDecisions: { p1: { status: 'rejected' } } }, [], 'p1')).toBe('rejected');
    expect(proposalDecision({ agreementDecisions: { p1: { status: 'accepted', agreementId: 'a' } } }, [], 'p1')).toBe('accepted');
    expect(proposalDecision({}, [agreement('d', { source: { kind: 'retrospective', id: 's', name: 'n', proposalId: 'p9' } })], 'p9')).toBe('accepted');
    expect(proposalDecision({ agreementDecisions: { p1: { status: 'bogus' } } }, [], 'p1')).toBe('open');
    expect(proposalDecision(undefined, [], 'p1')).toBe('open');
  });

  it('counts each kind of vote and ignores anything else', () => {
    expect(agreementTally({ u1: 'up', u2: 'up', u3: 'down', u4: 'neutral', u5: 'nope' })).toEqual({ up: 2, neutral: 1, down: 1 });
    expect(agreementTally(undefined)).toEqual({ up: 0, neutral: 0, down: 0 });
  });
});
