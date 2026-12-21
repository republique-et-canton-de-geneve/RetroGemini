import { AGREEMENT_TEXT_MAX_LENGTH, oneLine } from '../../../utils/agreements.js';
import { POLL_QUESTION_MAX_LENGTH } from '../../../utils/polls.js';
import { cutCodeUnits } from '../../../utils/textCut.js';

/**
 * The tools of one card, or of a Discuss topic (docs/agents/session-tools.md,
 * *Tools from a card*): what a card hands the tools dialog it opens. Pure.
 */

export interface CardContext {
  /** The card's words, or a group topic's title. */
  text: string;
  /** Who wrote it, for kudos: absent for a group, and where nobody is named. */
  authorId?: string | null;
}

/**
 * The texts a card prefills: the new poll's question and the agreement's
 * field, each its words on one line cut to that field's limit (an emoji is
 * never halved).
 */
export const cardDraftTexts = (text: unknown): { question: string; agreement: string } => {
  const line = oneLine(typeof text === 'string' ? text : '');
  return {
    question: cutCodeUnits(line, POLL_QUESTION_MAX_LENGTH).trimEnd(),
    agreement: cutCodeUnits(line, AGREEMENT_TEXT_MAX_LENGTH).trimEnd()
  };
};

interface RecipientRule {
  authorId: string | null | undefined;
  viewerId: string;
  /** Nobody reads who wrote a card there, nor who sent a kudos. */
  anonymous: boolean;
  /** The facilitator turned kudos off for this session. */
  kudosOff: boolean;
  /** Whom the viewer may thank: the people still in the room, the viewer aside. */
  recipientIds: ReadonlySet<string>;
}

/**
 * The card's author when the viewer may send them kudos from it: a named
 * author who is not the viewer, still in the room, in a session where kudos
 * are on. Otherwise null, and the card's dialog offers no Kudos tab.
 */
export const cardKudosRecipient = ({ authorId, viewerId, anonymous, kudosOff, recipientIds }: RecipientRule): string | null => {
  if (!authorId || anonymous || kudosOff || authorId === viewerId) return null;
  return recipientIds.has(authorId) ? authorId : null;
};
