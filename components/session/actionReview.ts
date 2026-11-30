import { useCallback, useRef, useState } from 'react';
import type { ActionItem, RetroSession, Ticket } from '../../types';
import { appFetch } from '../../services/publicPath';
import { dataService } from '../../services/dataService';
import { noteRevokedResponse } from '../../services/sessionRevocation';

/**
 * The facilitator's AI review of the actions proposed on a Discuss topic
 * (46.0): each proposal judged concrete, too vague, or not an action ("Mieux
 * communiquer" is a goal), with a few concrete actions to propose instead.
 *
 * Only the facilitator asks, one topic at a time, so the AI is called when
 * someone means it. The answer stays on the facilitator's screen: nothing is
 * added to the session until they propose a suggestion, which then goes to the
 * vote like any proposal. A reconnection keeps it (React state); a reload
 * loses it, and the facilitator asks again.
 */

export type ActionReviewVerdict = 'concrete' | 'vague' | 'not_an_action';

export interface ActionReview {
  id: string;
  verdict: ActionReviewVerdict;
  reason: string;
  suggestions: string[];
}

export interface TopicActionReview {
  status: 'loading' | 'done' | 'error';
  reviews: ActionReview[];
  /** `${proposalId}:${index}` of each suggestion already proposed. */
  proposed: string[];
  /**
   * Each proposal's text as it was sent. A saved edit keeps the proposal's
   * id, so a verdict is drawn only beside the text it was given.
   */
  reviewedTexts: Record<string, string>;
}

interface ReviewTopic {
  id: string;
  text: string;
  type: 'group' | 'ticket';
  ref: { colId?: string } & Partial<Ticket>;
}

/** The proposals of a topic the review reads: neither rejected nor empty. */
export const reviewableProposals = (actions: ActionItem[], onTopic: (action: ActionItem) => boolean): ActionItem[] =>
  actions.filter((action) => onTopic(action) && !action.rejected && (action.type === 'proposal' || action.type === 'new') && action.text?.trim());

/**
 * What the review route reads (`POST /api/ai/review-actions`): the topic, its
 * cards with their comments, its proposals, and the other topics for context.
 * No author: the review needs what was said, never who said it.
 */
export const buildActionReviewRequest = (
  session: Pick<RetroSession, 'name' | 'templateLanguage' | 'columns'>,
  topic: ReviewTopic,
  cards: Ticket[],
  proposals: ActionItem[],
  otherTopics: string[]
) => ({
  retroName: session.name,
  language: session.templateLanguage ?? 'en',
  topic: {
    title: topic.text,
    column: session.columns.find((column) => column.id === topic.ref.colId)?.title,
    isGroup: topic.type === 'group'
  },
  cards: cards.map((card) => ({
    text: card.text,
    comments: (card.comments ?? []).map((comment) => comment.text).filter(Boolean)
  })),
  proposals: proposals.map((proposal) => ({ id: proposal.id, text: proposal.text, accepted: proposal.type === 'new' })),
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

/** The reviews asked during this Discuss, one per topic, and how to ask one. */
export const useActionReviews = () => {
  const [reviews, setReviews] = useState<Record<string, TopicActionReview>>({});
  // A second request for a topic replaces the first: the slower answer of the
  // two never overwrites the newer one.
  const latestRequest = useRef<Record<string, number>>({});

  const run = useCallback(async (topicId: string, request: ReturnType<typeof buildActionReviewRequest>) => {
    const requestNumber = (latestRequest.current[topicId] ?? 0) + 1;
    latestRequest.current[topicId] = requestNumber;
    const reviewedTexts = Object.fromEntries(request.proposals.map((proposal) => [proposal.id, proposal.text]));
    const settled = (status: TopicActionReview['status'], reviews: ActionReview[] = []): TopicActionReview =>
      ({ status, reviews, proposed: [], reviewedTexts });
    setReviews((all) => ({ ...all, [topicId]: settled('loading') }));
    let next: TopicActionReview;
    try {
      const sentToken = dataService.getSessionToken();
      const response = await appFetch('/api/ai/review-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionToken: sentToken, ...request })
      });
      if (response.ok) {
        next = settled('done', readReviews(await response.json()));
      } else {
        // Decision D3b: a password change signs the session out, which the
        // session screen then says.
        void noteRevokedResponse(response, sentToken);
        next = settled('error');
      }
    } catch {
      next = settled('error');
    }
    if (latestRequest.current[topicId] !== requestNumber) return;
    setReviews((all) => ({ ...all, [topicId]: next }));
  }, []);

  const markProposed = useCallback((topicId: string, key: string) => {
    setReviews((all) => {
      const review = all[topicId];
      if (!review || review.proposed.includes(key)) return all;
      return { ...all, [topicId]: { ...review, proposed: [...review.proposed, key] } };
    });
  }, []);

  const close = useCallback((topicId: string) => {
    latestRequest.current[topicId] = (latestRequest.current[topicId] ?? 0) + 1;
    setReviews((all) => {
      const { [topicId]: _closed, ...rest } = all;
      return rest;
    });
  }, []);

  return { reviews, run, markProposed, close };
};
