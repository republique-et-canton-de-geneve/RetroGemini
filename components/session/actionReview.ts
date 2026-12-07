import { useCallback, useRef, useState } from 'react';
import type { ActionItem, RetroSession, Ticket } from '../../types';
import { appFetch } from '../../services/publicPath';
import { dataService } from '../../services/dataService';
import { noteRevokedResponse } from '../../services/sessionRevocation';

/**
 * The facilitator's AI review of an action proposed on a Discuss topic
 * (46.0): the proposal judged concrete, too vague, or not an action ("Mieux
 * communiquer" is a goal), with a few concrete actions to propose instead.
 *
 * One proposal at a time (48.0): the facilitator asks from the row of a
 * proposal still to decide, and the answer is drawn inside that proposal's
 * card (`ProposalReview.tsx`). Reviewing a topic's proposals all at once drew
 * one large block under the list, far from the proposals it judged (a field
 * request). The topic's other proposals still go with the request, for
 * context only, so that a suggestion never repeats one of them.
 *
 * Only the facilitator asks, so the AI is called when someone means it. The
 * answer stays on the facilitator's screen: nothing is added to the session
 * until they propose a suggestion, which then goes to the vote like any
 * proposal. A reconnection keeps it (React state); a reload loses it, and the
 * facilitator asks again.
 */

export type ActionReviewVerdict = 'concrete' | 'vague' | 'not_an_action';

export interface ActionReview {
  id: string;
  verdict: ActionReviewVerdict;
  reason: string;
  suggestions: string[];
}

export interface ProposalActionReview {
  status: 'loading' | 'done' | 'error';
  /** The proposal's review, once an answer holds one for it. */
  review: ActionReview | null;
  /** The index of each suggestion already proposed. */
  proposed: number[];
  /**
   * The proposal's text as it was sent. A saved edit keeps the proposal's
   * id, so a verdict is drawn only beside the text it was given.
   */
  reviewedText: string;
}

interface ReviewTopic {
  id: string;
  text: string;
  type: 'group' | 'ticket';
  ref: { colId?: string } & Partial<Ticket>;
}

/** Whether the facilitator may ask about this proposal: one still to decide, with words in it. */
export const isReviewable = (action: ActionItem): boolean =>
  action.type === 'proposal' && !action.rejected && !!action.text?.trim();

/**
 * What the review route reads (`POST /api/ai/review-actions`) for one
 * proposal: the topic, its cards with their comments, the proposal, and for
 * context the topic's other proposals (decided ones included: the AI
 * suggests none of them again) and the other topics. No author: the review
 * needs what was said, never who said it.
 */
export const buildActionReviewRequest = (
  retro: Pick<RetroSession, 'name' | 'templateLanguage' | 'columns'>,
  topic: ReviewTopic,
  cards: Ticket[],
  proposal: ActionItem,
  topicProposals: ActionItem[],
  otherTopics: string[]
) => ({
  retroName: retro.name,
  language: retro.templateLanguage ?? 'en',
  topic: {
    title: topic.text,
    column: retro.columns.find((column) => column.id === topic.ref.colId)?.title,
    isGroup: topic.type === 'group'
  },
  cards: cards.map((card) => ({
    text: card.text,
    comments: (card.comments ?? []).map((comment) => comment.text).filter(Boolean)
  })),
  proposals: [{ id: proposal.id, text: proposal.text, accepted: proposal.type === 'new' }],
  otherProposals: topicProposals
    .filter((other) => other.id !== proposal.id && other.text?.trim())
    .map((other) => other.text),
  otherTopics
});

const VERDICTS: ReadonlySet<string> = new Set(['concrete', 'vague', 'not_an_action']);

/** The reviews of an answer, without anything the panel could not draw. */
const readReviews = (data: unknown): ActionReview[] => {
  const reviews = (data as { reviews?: unknown })?.reviews;
  if (!Array.isArray(reviews)) return [];
  return reviews.filter((review): review is ActionReview =>
    !!review && typeof review.id === 'string' && VERDICTS.has(review.verdict) &&
    typeof review.reason === 'string' && Array.isArray(review.suggestions) &&
    review.suggestions.every((suggestion: unknown) => typeof suggestion === 'string'));
};

/** The reviews asked during this Discuss, one per proposal, and how to ask one. */
export const useActionReviews = () => {
  const [reviews, setReviews] = useState<Record<string, ProposalActionReview>>({});
  // A second request for a proposal replaces the first: the slower answer of
  // the two never overwrites the newer one, and a review closed while it runs
  // stays closed.
  const latestRequest = useRef<Record<string, number>>({});

  const run = useCallback(async (proposalId: string, request: ReturnType<typeof buildActionReviewRequest>) => {
    const requestNumber = (latestRequest.current[proposalId] ?? 0) + 1;
    latestRequest.current[proposalId] = requestNumber;
    const reviewedText = request.proposals.find((proposal) => proposal.id === proposalId)?.text ?? '';
    const settled = (status: ProposalActionReview['status'], review: ActionReview | null = null): ProposalActionReview =>
      ({ status, review, proposed: [], reviewedText });
    setReviews((all) => ({ ...all, [proposalId]: settled('loading') }));
    let next: ProposalActionReview;
    try {
      const sentToken = dataService.getSessionToken();
      const response = await appFetch('/api/ai/review-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken: sentToken, ...request })
      });
      if (response.ok) {
        // A review of another proposal is no review of this one.
        next = settled('done', readReviews(await response.json()).find((review) => review.id === proposalId) ?? null);
      } else {
        // Decision D3b: a password change signs the session out, which the
        // session screen then says.
        void noteRevokedResponse(response, sentToken);
        next = settled('error');
      }
    } catch {
      next = settled('error');
    }
    if (latestRequest.current[proposalId] !== requestNumber) return;
    setReviews((all) => ({ ...all, [proposalId]: next }));
  }, []);

  const markProposed = useCallback((proposalId: string, index: number) => {
    setReviews((all) => {
      const review = all[proposalId];
      if (!review || review.proposed.includes(index)) return all;
      return { ...all, [proposalId]: { ...review, proposed: [...review.proposed, index] } };
    });
  }, []);

  const close = useCallback((proposalId: string) => {
    latestRequest.current[proposalId] = (latestRequest.current[proposalId] ?? 0) + 1;
    setReviews((all) => {
      const { [proposalId]: _closed, ...rest } = all;
      return rest;
    });
  }, []);

  return { reviews, run, markProposed, close };
};
