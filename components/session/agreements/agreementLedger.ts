import type { AgreementDecision, AgreementProposal, SessionAgreementFields } from '../../../types';
import { isAgreementId, readAgreementProposals } from '../../../utils/agreements.js';

/**
 * Team agreements in the own-change ledger (mergeRemoteSession.ts,
 * docs/agents/realtime.md): one slice per own straw vote, per own new
 * proposal, and per facilitator decision. `registerOwnRetroChanges` and
 * `registerOwnHealthCheckChanges` claim them through
 * `registerOwnAgreementChanges`; both merges re-apply them through
 * `mergeOwnAgreementChanges`, which only ever touches the viewer's own entries.
 */

const voteKey = (proposalId: string) => `agreementVote:${proposalId}`;
const proposalKey = (proposalId: string) => `agreementProposal:${proposalId}`;
const decisionKey = (proposalId: string) => `agreementDecision:${proposalId}`;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const decisionsOf = (session: SessionAgreementFields): Record<string, AgreementDecision> =>
  (isPlainObject(session.agreementDecisions) ? session.agreementDecisions : {});

const sameDecision = (a: AgreementDecision | undefined, b: AgreementDecision | undefined) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const voteOf = (proposal: AgreementProposal | undefined, userId: string) =>
  (proposal && isPlainObject(proposal.votes) ? proposal.votes[userId] : undefined);

/**
 * Drops the decision claims: the merges call it once the viewer no longer
 * facilitates the session (handed on or taken back, 51.0). Decisions are
 * facilitator-only (sessionGuard.js) and the server puts them back whenever
 * this user writes them, so a claim kept past the role re-sent the refused
 * value at every heal — and, under the sync-stall hold, never expired. The
 * viewer's own votes and proposals are everyone's to write and stay claimed.
 */
export const dropAgreementDecisionClaims = (ledger: Map<string, unknown>) => {
  for (const key of [...ledger.keys()]) {
    if (key.startsWith('agreementDecision:')) ledger.delete(key);
  }
};

/** Claims the agreement slices one local change touched. */
export const registerOwnAgreementChanges = (
  before: SessionAgreementFields,
  after: SessionAgreementFields,
  userId: string,
  claim: (key: string) => void
) => {
  const previous = new Map(readAgreementProposals(before.agreementProposals).map((entry) => [entry.id, entry as AgreementProposal]));
  for (const proposal of readAgreementProposals(after.agreementProposals) as AgreementProposal[]) {
    const was = previous.get(proposal.id);
    if (!was && proposal.authorId === userId) claim(proposalKey(proposal.id));
    if (voteOf(was, userId) !== voteOf(proposal, userId)) claim(voteKey(proposal.id));
  }
  const beforeDecisions = decisionsOf(before);
  const afterDecisions = decisionsOf(after);
  for (const id of new Set([...Object.keys(beforeDecisions), ...Object.keys(afterDecisions)])) {
    if (!sameDecision(beforeDecisions[id], afterDecisions[id])) claim(decisionKey(id));
  }
};

/**
 * Re-applies the viewer's claimed agreement slices from `prev` onto `merged`
 * (built from the broadcast). `wins(key, matches)` is the ledger's own rule
 * (`ownValueWins`): `matches` says the broadcast already agrees, which settles
 * the claim. Returns whether anything was re-applied.
 */
export const mergeOwnAgreementChanges = (
  merged: SessionAgreementFields,
  prev: SessionAgreementFields,
  userId: string,
  wins: (key: string, matches: boolean) => boolean
): boolean => {
  let changed = false;
  const mine = readAgreementProposals(prev.agreementProposals) as AgreementProposal[];
  let proposals: AgreementProposal[] = Array.isArray(merged.agreementProposals) ? merged.agreementProposals.slice() : [];

  // My new proposals the server has not shown yet.
  for (const own of mine) {
    if (own.authorId !== userId) continue;
    const present = proposals.some((entry) => isPlainObject(entry) && entry.id === own.id);
    if (wins(proposalKey(own.id), present)) {
      proposals.push(own);
      changed = true;
    }
  }

  // My straw votes, removals included.
  proposals = proposals.map((entry) => {
    if (!isPlainObject(entry) || !isAgreementId(entry.id)) return entry;
    const known = mine.find((candidate) => candidate.id === entry.id);
    if (!known) return entry;
    const own = voteOf(known, userId);
    if (!wins(voteKey(entry.id), own === voteOf(entry, userId))) return entry;
    changed = true;
    const votes = { ...(isPlainObject(entry.votes) ? entry.votes : {}) };
    if (own === undefined) delete votes[userId];
    else votes[userId] = own;
    return { ...entry, votes };
  });

  // The facilitator's decisions.
  const decisions = { ...decisionsOf(merged) };
  const previousDecisions = decisionsOf(prev);
  let decided = false;
  for (const id of new Set([...Object.keys(decisions), ...Object.keys(previousDecisions)])) {
    if (!wins(decisionKey(id), sameDecision(decisions[id], previousDecisions[id]))) continue;
    decided = true;
    if (previousDecisions[id] === undefined) delete decisions[id];
    else decisions[id] = previousDecisions[id];
  }

  if (changed) merged.agreementProposals = proposals;
  if (decided) merged.agreementDecisions = decisions;
  return changed || decided;
};
