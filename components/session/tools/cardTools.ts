import type { PollPlace, RetroSession } from '../../../types';
import { AGREEMENT_TEXT_MAX_LENGTH, oneLine } from '../../../utils/agreements.js';
import { canReadCard, canReadGroup, isOpenBoard } from '../../../utils/openBoard';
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
  /**
   * The card it was opened from, or the Discuss topic's group: its tools
   * close once that is gone or hidden from the viewer (`cardStillShown`), and
   * a poll asked from them is stored with it (`cardPlace`), to be drawn there.
   */
  ticketId?: string;
  groupId?: string;
}

/**
 * Where a poll asked from these tools belongs: the Discuss topic's group, else
 * the card; none for tools that name neither.
 */
export const cardPlace = (card: CardContext): PollPlace | undefined => {
  if (card.groupId !== undefined) return { groupId: card.groupId };
  if (card.ticketId !== undefined) return { ticketId: card.ticketId };
  return undefined;
};

/**
 * Whether the card, or the group, a poll was asked from is still in the
 * session, shown to the viewer or not: the side panel says so of the poll
 * ("On a card") without quoting a word of it. A session with no cards (a
 * health check) holds none.
 */
export const placeStillThere = (session: { tickets?: unknown; groups?: unknown }, place: PollPlace): boolean => {
  const [list, id] = 'ticketId' in place ? [session.tickets, place.ticketId] : [session.groups, place.groupId];
  return Array.isArray(list) && list.some((entry) => entry !== null && typeof entry === 'object' && (entry as { id?: unknown }).id === id);
};

/**
 * Whether what a card's tools were opened from still shows to this viewer:
 * the card, or the topic's group, is still there, and neither a board nor a
 * Brainstorm that hides the cards hides it from them (a group is read whole,
 * openBoard.ts). Its words are quoted and prefilled, and a poll or an
 * agreement sent from a card its viewer can no longer read would say what it
 * holds; and so would the poll and the kudos it carries, listed in the side
 * panel (cardExtras.ts, `withoutHiddenCards`). A card naming neither keeps
 * its tools.
 */
export const cardStillShown = (
  session: Pick<RetroSession, 'phase' | 'settings' | 'tickets' | 'groups'>,
  card: Partial<CardContext>,
  viewerId: string
): boolean => {
  const hidesCards = isOpenBoard(session) || session.phase === 'BRAINSTORM';
  if (card.groupId !== undefined) {
    const groupId = card.groupId;
    return session.groups.some((group) => group.id === groupId)
      && (!hidesCards || canReadGroup(session, groupId, viewerId));
  }
  if (card.ticketId === undefined) return true;
  const ticket = session.tickets.find((entry) => entry.id === card.ticketId);
  return !!ticket && (!hidesCards || canReadCard(session, ticket, viewerId));
};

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
  /**
   * Whom the viewer may thank (kudosRecipients.ts): the team's members, in
   * the room or not, and the guests still in it, the viewer aside.
   */
  recipientIds: ReadonlySet<string>;
}

/**
 * The card's author when the viewer may send them kudos from it: a named
 * author who is not the viewer and whom the kudos form offers (a member of
 * the team, who may have left the room, or a guest still in it), in a session
 * where kudos are on. Otherwise null, and the card's dialog offers no Kudos tab.
 */
export const cardKudosRecipient = ({ authorId, viewerId, anonymous, kudosOff, recipientIds }: RecipientRule): string | null => {
  if (!authorId || anonymous || kudosOff || authorId === viewerId) return null;
  return recipientIds.has(authorId) ? authorId : null;
};
