/**
 * Team agreements: the rules the agreement routes
 * (server/routes/teamAgreementRoutes.js) and the screens share. See
 * docs/agents/agreements.md.
 *
 * The team record's `agreements` list is the truth for accepted agreements; a
 * session holds a mirror of it (`teamAgreements`, written by the server and by
 * the facilitator's own client), the proposals made in it
 * (`agreementProposals`, anyone) and the facilitator's decisions on them
 * (`agreementDecisions`). Everything stored is read as data until checked
 * here: an older or hand-edited record must never break a screen.
 */

import { cutCodeUnits } from './textCut.js';

/** One agreement is one sentence a team can read aloud; the input shows the same limit. */
export const AGREEMENT_TEXT_MAX_LENGTH = 280;

/** Agreements in force at once. A session mirrors all of them, so the list stays short. */
export const AGREEMENTS_MAX_ACTIVE = 50;

/** Agreements stored, archived ones included. */
export const AGREEMENTS_MAX_STORED = 200;

/** Proposals one session holds. */
export const AGREEMENT_PROPOSALS_MAX = 50;

/** The session name an agreement remembers, cut to this length. */
export const AGREEMENT_SOURCE_NAME_MAX_LENGTH = 200;

/** The straw votes a proposal takes, the same three as an action proposal. */
export const AGREEMENT_VOTES = Object.freeze(['up', 'neutral', 'down']);

/** The two session types an agreement can come from. */
export const AGREEMENT_SOURCE_KINDS = Object.freeze(['retrospective', 'healthcheck']);

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Text as one stored line: a control character becomes a space, half a
 * character (a lone surrogate) is dropped, every run of whitespace is one
 * space, and the ends are trimmed. PostgreSQL's `::jsonb` refuses the escapes
 * Node writes for a NUL and for a lone surrogate, and one such row fails every
 * read that projects the team records (docs/agents/data-persistence.md).
 */
export const oneLine = (value) => {
  let kept = '';
  // By code point: a pair of surrogates comes out whole, a lone one alone.
  for (const character of value) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x1f || codePoint === 0x7f) kept += ' ';
    else if (codePoint < 0xd800 || codePoint > 0xdfff) kept += character;
  }
  return kept.replace(/\s+/g, ' ').trim();
};

/** An agreement, proposal or session id as stored and sent: short and url-safe. */
export const isAgreementId = (value) => typeof value === 'string' && ID_PATTERN.test(value);

export const isAgreementVote = (value) => AGREEMENT_VOTES.includes(value);

/**
 * The text as stored: control characters and half characters removed, every
 * run of whitespace one space (an agreement is one line), trimmed, at most the
 * limit.
 *
 * @returns {{ ok: true, text: string } | { ok: false, reason: 'empty' | 'too_long' }}
 */
export const cleanAgreementText = (value) => {
  if (typeof value !== 'string') return { ok: false, reason: 'empty' };
  const text = oneLine(value);
  if (!text) return { ok: false, reason: 'empty' };
  if (text.length > AGREEMENT_TEXT_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, text };
};

/**
 * The name of the session an agreement came from, as the agreement keeps it:
 * cleaned as the text is, then cut at `AGREEMENT_SOURCE_NAME_MAX_LENGTH`
 * without ever halving an emoji (a session's name has no limit of its own).
 * Anything but text is no name.
 *
 * @returns {string}
 */
export const cleanAgreementSourceName = (value) =>
  (typeof value === 'string' ? cutCodeUnits(oneLine(value), AGREEMENT_SOURCE_NAME_MAX_LENGTH).trim() : '');

const isAgreement = (value) =>
  isPlainObject(value) && isAgreementId(value.id) && typeof value.text === 'string' && value.text.length > 0
  && typeof value.createdAt === 'number';

/** The well-formed agreements of a stored list, in their order. */
export const readAgreements = (value) => (Array.isArray(value) ? value.filter(isAgreement) : []);

const isProposal = (value) =>
  isPlainObject(value) && isAgreementId(value.id) && typeof value.text === 'string' && value.text.length > 0
  && typeof value.authorId === 'string' && typeof value.createdAt === 'number';

/** The well-formed proposals of a session, in their order. */
export const readAgreementProposals = (value) => (Array.isArray(value) ? value.filter(isProposal) : []);

const sourceIdOf = (entry) => (isPlainObject(entry.source) ? entry.source.id : undefined);

/**
 * What a session mirrors of the team's list: the agreements in force, and the
 * archived ones this session produced (its Review step lists them).
 */
export const sessionAgreementMirror = (agreements, sessionId) =>
  readAgreements(agreements).filter((entry) => !entry.archivedAt || sourceIdOf(entry) === sessionId);

/**
 * The agreements a session shows: its mirror when it has one (live, kept by the
 * server), else the viewer's copy of the team list (a session an older client
 * started has no mirror).
 */
export const shownAgreements = (session, teamAgreements) =>
  Array.isArray(session?.teamAgreements) ? readAgreements(session.teamAgreements) : readAgreements(teamAgreements);

/**
 * The number each agreement in force is shown with, so the team says
 * "agreement 3" instead of reading it aloud: its place among them, in the
 * list's order, by id. Derived, never stored. A session's copy leaves out only
 * archived agreements (`sessionAgreementMirror`), so every screen numbers them
 * alike. An archived agreement has none: the ones after it close the gap, and
 * it takes its place back once restored.
 *
 * @param {unknown} agreements  The team's list, or a session's copy of it.
 * @returns {Map<string, number>}
 */
export const agreementNumbers = (agreements) =>
  new Map(readAgreements(agreements).filter((entry) => !entry.archivedAt).map((entry, index) => [entry.id, index + 1]));

/** The agreements one session produced. */
export const agreementsAcceptedIn = (agreements, sessionId) =>
  readAgreements(agreements).filter((entry) => sourceIdOf(entry) === sessionId);

/**
 * Where a proposal stands: `accepted` when the facilitator accepted it (the
 * decision, or an agreement that names it — the team list is the truth),
 * `rejected`, or `open`.
 *
 * @returns {'accepted' | 'rejected' | 'open'}
 */
export const proposalDecision = (session, agreements, proposalId) => {
  if (readAgreements(agreements).some((entry) => isPlainObject(entry.source) && entry.source.proposalId === proposalId)) {
    return 'accepted';
  }
  const decisions = isPlainObject(session?.agreementDecisions) ? session.agreementDecisions : {};
  const decision = decisions[proposalId];
  if (isPlainObject(decision) && (decision.status === 'accepted' || decision.status === 'rejected')) return decision.status;
  return 'open';
};

/** How many people chose each straw vote. */
export const agreementTally = (votes) => {
  const tally = { up: 0, neutral: 0, down: 0 };
  if (!isPlainObject(votes)) return tally;
  for (const vote of Object.values(votes)) {
    if (isAgreementVote(vote)) tally[vote] += 1;
  }
  return tally;
};
