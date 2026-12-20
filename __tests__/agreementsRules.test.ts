import { describe, it, expect } from 'vitest';
import {
  AGREEMENT_TEXT_MAX_LENGTH,
  agreementsAcceptedIn,
  agreementTally,
  cleanAgreementText,
  isAgreementId,
  isAgreementVote,
  proposalDecision,
  readAgreementProposals,
  readAgreements,
  sessionAgreementMirror,
  shownAgreements
} from '../utils/agreements.js';

/**
 * The rules the agreement routes and the screens share (AGENTS.md, *Team
 * agreements*): what a valid text, id and vote are, which agreements a
 * session mirrors, and how a proposal's decision is read.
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
