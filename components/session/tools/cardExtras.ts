import type { Notice } from '../../../i18n/notice';
import type { KudosKind, PollPlace, PollPreset, RetroSession, SessionKudos, SessionPoll, SessionToolFields } from '../../../types';
import { cleanKudosMessage, kudosCardId, readKudos } from '../../../utils/kudos.js';
import { pollPlace, readPolls } from '../../../utils/polls.js';
import { deleteTicket } from '../../../utils/retroGrouping';
import { kudosCardMessage, withKudosMessage } from '../kudos/kudosCard';
import { cardDraftTexts } from './cardTools';

/**
 * What a card carries: the kudos it gives, the poll its author asked with it
 * (docs/agents/session-tools.md, *Written with the card*). To its author the
 * card and what it carries are one thing, so every write of the card's words,
 * and its deletion, writes them too, in the same session write; and what a
 * hidden card carries is hidden with it. Pure rules.
 *
 * A poll someone else asked on the card, from its tools, is theirs: rewording
 * or deleting the card changes nothing of it.
 */

/** What a card's author chose to write it with, beside its words (CardComposer). */
export type CardExtra =
  /** `options`: the labels typed, for options of one's own; none for a preset. */
  | { kind: 'poll'; preset: PollPreset; options: string[] }
  | { kind: 'kudos'; kudos: KudosKind; toId: string };

/** What to say of why a poll or a kudos cannot be written. */
export type Refusal = Extract<Notice, { key: unknown }>;

/**
 * A poll or a kudos ready to be added by a session write (`add` answers
 * whether the state it is given took it), or why it may not be.
 */
export type Prepared<S> = { refusal: Refusal } | { add: (draft: S) => boolean };

type Cards = Pick<RetroSession, 'tickets' | 'kudos' | 'polls'>;
type Card = RetroSession['tickets'][number];

/** The kudos each card gives, by the card's id. */
export const kudosByCard = (session: Pick<Cards, 'kudos'>): ReadonlyMap<string, SessionKudos> => {
  const byCard = new Map<string, SessionKudos>();
  for (const entry of readKudos(session.kudos) as SessionKudos[]) {
    const ticketId = kudosCardId(entry);
    if (ticketId !== null && !byCard.has(ticketId)) byCard.set(ticketId, entry);
  }
  return byCard;
};

type GivenKudos = Pick<SessionKudos, 'kind'> | undefined;

/**
 * The words a card's author typed: the message of the kudos it gives (empty
 * for one without), else the whole card.
 */
export const ownCardWords = (text: string, kudos: GivenKudos): string =>
  (kudos ? kudosCardMessage(text, kudos.kind) : null) ?? text;

/** Whether the card's words may be all taken away: a kudos needs no message, any other card says something. */
export const mayEmptyCard = (text: string, kudos: GivenKudos): boolean =>
  !!kudos && kudosCardMessage(text, kudos.kind) !== null;

const authorsPollsOn = (session: Pick<Cards, 'polls'>, card: Card): SessionPoll[] =>
  (readPolls(session.polls) as SessionPoll[]).filter((poll) => {
    const place = pollPlace(poll);
    return poll.authorId === card.authorId && !!place && 'ticketId' in place && place.ticketId === card.id;
  });

/**
 * Writes what was typed in the card's editor: a kudos' message, on the card and
 * on the kudos; else the card's words, and the question of the poll its author
 * asked with them, so long as that question was those words.
 */
export const writeCardWords = (session: Cards, ticketId: string, typed: string): void => {
  const card = session.tickets.find((entry) => entry.id === ticketId);
  if (!card) return;
  const words = typed.trim();
  const kudos = kudosByCard(session).get(ticketId);
  if (kudos && mayEmptyCard(card.text, kudos)) {
    card.text = withKudosMessage(card.text, words);
    const reworded: SessionKudos = { ...kudos, message: cleanKudosMessage(words) };
    if (!reworded.message) delete reworded.message;
    session.kudos = session.kudos?.map((entry) => (entry === kudos ? reworded : entry));
    return;
  }
  if (!words) return;
  const asked = cardDraftTexts(card.text).question;
  const { question } = cardDraftTexts(words);
  const reworded = new Set(question ? authorsPollsOn(session, card).filter((poll) => poll.question === asked) : []);
  card.text = words;
  if (reworded.size > 0) session.polls = session.polls?.map((poll) => (reworded.has(poll) ? { ...poll, question } : poll));
};

/** Deletes a card with what it carries; false when it is already gone. */
export const deleteCard = (session: RetroSession, ticketId: string): boolean => {
  const card = session.tickets.find((entry) => entry.id === ticketId);
  if (!card) return false;
  if (kudosByCard(session).has(ticketId)) session.kudos = session.kudos?.filter((entry) => kudosCardId(entry) !== ticketId);
  const polls = new Set(authorsPollsOn(session, card));
  if (polls.size > 0) session.polls = session.polls?.filter((poll) => !polls.has(poll));
  return deleteTicket(session, ticketId);
};

/**
 * The session without the polls and the kudos of the cards hidden from the
 * viewer (`isHidden`, a card still there that they cannot read): what the side
 * panel lists for them, counts as news and says. Listed there, they gave away
 * the words of a card its reader is not shown yet. The limits and the writes
 * read the whole session.
 */
export const withoutHiddenCards = <S extends SessionToolFields>(session: S, isHidden: (place: PollPlace) => boolean): S => {
  const listsPoll = (entry: unknown) => {
    const place = pollPlace(entry) as PollPlace | null;
    return !place || !isHidden(place);
  };
  const listsKudos = (entry: unknown) => {
    const ticketId = kudosCardId(entry);
    return ticketId === null || !isHidden({ ticketId });
  };
  return {
    ...session,
    ...(Array.isArray(session.polls) ? { polls: session.polls.filter(listsPoll) } : {}),
    ...(Array.isArray(session.kudos) ? { kudos: session.kudos.filter(listsKudos) } : {})
  };
};
