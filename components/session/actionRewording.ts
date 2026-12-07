import type { ActionItem } from '../../types';

/**
 * An action added in a session, by either session type (49.0): a proposal or
 * an action added directly, on a topic (a Discuss card or group, a health
 * check dimension, the ROTI follow-up) or on none. `authorId` is the adder's
 * participant id, written as a card's is (types.ts → Ticket.authorId) and
 * kept in an anonymous session too: it is never shown, only read to offer
 * the rewording to the action's author as well as to the facilitator.
 */
export const newSessionAction = ({
  id,
  text,
  type,
  linkedTicketId,
  authorId,
  now = new Date()
}: {
  id: string;
  text: string;
  type: 'proposal' | 'new';
  linkedTicketId?: string;
  authorId: string;
  now?: Date;
}): ActionItem => ({
  id,
  text,
  assigneeId: null,
  done: false,
  type,
  linkedTicketId,
  proposalVotes: {},
  createdAt: now.toISOString(),
  authorId
});

const hasOriginal = (action: ActionItem): action is ActionItem & { originalText: string } =>
  typeof action.originalText === 'string' && action.originalText.trim() !== '';

/**
 * A rewording the asker chose replaces the action's text (on a draft, inside
 * `updateSession`). The first text is kept in `originalText` the first time,
 * so the team can go back to it whatever rewordings follow; the votes stay. A
 * rewording that is the first text again goes back to it. An empty one, or
 * the text the action already has, changes nothing.
 */
export const applyRewording = (action: ActionItem, rewording: string): void => {
  const text = rewording.trim();
  if (!text || text === action.text) return;
  if (hasOriginal(action) && text === action.originalText) {
    restoreOriginalText(action);
    return;
  }
  if (!hasOriginal(action)) action.originalText = action.text;
  action.text = text;
};

/** Back to the first text, which is then forgotten; the votes stay. */
export const restoreOriginalText = (action: ActionItem): void => {
  if (!hasOriginal(action)) return;
  action.text = action.originalText;
  delete action.originalText;
};

/**
 * Who is offered the rewording and the way back: the facilitator, or the
 * action's author. A screen rule, as the facilitator's edit of a proposal
 * is: applying either is an ordinary write of the session, which the server
 * does not check by author (docs/agents/session-shared.md).
 */
export const mayRewordAction = (action: ActionItem, userId: string, isFacilitator: boolean): boolean =>
  isFacilitator || (typeof action.authorId === 'string' && action.authorId !== '' && action.authorId === userId);
