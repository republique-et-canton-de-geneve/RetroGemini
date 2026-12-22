import type { ActionItem, HealthCheckSession, RetroSession } from '../../../types';
import { isLanguage } from '../../../i18n/languages';
import { cardsVisibleToEveryone, isOpenBoard } from '../../../utils/openBoard';
import { effectiveSessionStatus } from '../../../utils/sessionStatus';
import { DEFAULT_MOOD_QUESTION, moodAnswersOf, moodQuestionOf, type MoodQuestionId } from '../../../utils/moodQuestions.js';
import { retroRotiSummary, type RetroRotiSummary, ROTI_MAX, rotiShown } from '../retroRoti';
import { kudosByCard, ownCardWords } from '../../session/tools/cardExtras';
import type { CardText } from './insightsWords';
import { readTimestamp, startOfDay } from './insightsPeriod';

/**
 * The sessions of a team record as the Insights tab reads them.
 *
 * The record is data any team credential can write, and an older or newer
 * release may have written it: every field is checked before it is read, and
 * a session or an action that is not an object with an id is skipped rather
 * than allowed to blank the tab.
 *
 * What a session shows everyone is what the tab may show: a ROTI or a mood
 * once the facilitator revealed it or the session is finished, the cards once
 * everyone could read them. The dashboard is open to every member, so the tab
 * must never tell what a session in progress still hides.
 */

export type SessionKind = 'retro' | 'healthCheck';

/** One session reduced to what the tab counts. */
export interface InsightsSession {
  id: string;
  kind: SessionKind;
  name: string;
  /** Midnight of its day, or null when its date cannot be read. */
  day: number | null;
  /** Its place in the record's list, newest first: orders two sessions of one day. */
  index: number;
  openBoard: boolean;
  inProgress: boolean;
  participants: number;
  /** How many cards it holds, hidden ones included: a count tells nothing a card says. */
  cards: number;
  roti: RetroRotiSummary | null;
  /** The opening check, on the question it asked (`moodQuestion`, docs/agents/mood.md). */
  mood: RetroRotiSummary | null;
  moodQuestion: MoodQuestionId;
  /** The cards everyone could read, with the language they are read in. */
  shownCards: CardText[];
}

type Session = RetroSession | HealthCheckSession;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const recordsOf = <T>(value: unknown): T[] => (Array.isArray(value) ? value.filter(isRecord) : []) as T[];

const recordOf = <T>(value: unknown): T => (isRecord(value) ? value : {}) as T;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

/** An action whose fields the date and impact helpers can read without throwing, or null. */
export const readAction = (value: unknown): ActionItem | null => {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  return {
    ...(value as unknown as ActionItem),
    type: value.type === 'proposal' ? 'proposal' : 'new',
    done: value.done === true,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : undefined,
    closedAt: typeof value.closedAt === 'string' ? value.closedAt : undefined,
    impactRatings: isRecord(value.impactRatings) ? (value.impactRatings as ActionItem['impactRatings']) : undefined
  };
};

export const readActions = (value: unknown): ActionItem[] =>
  (Array.isArray(value) ? value : []).map(readAction).filter((action): action is ActionItem => action != null);

/** A retrospective or open board whose every field the tab reads is of its type, or null. */
export const readRetro = (value: unknown): RetroSession | null => {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  return {
    ...(value as unknown as RetroSession),
    name: textOf(value.name),
    date: textOf(value.date),
    status: value.status === 'CLOSED' ? 'CLOSED' : 'IN_PROGRESS',
    phase: textOf(value.phase),
    templateLanguage: isLanguage(value.templateLanguage) ? value.templateLanguage : undefined,
    settings: recordOf(value.settings),
    participants: recordsOf(value.participants),
    tickets: recordsOf(value.tickets),
    actions: readActions(value.actions),
    happiness: recordOf(value.happiness),
    moodAnswers: recordOf(value.moodAnswers),
    roti: recordOf(value.roti)
  };
};

/** A health check whose every field the tab reads is of its type, or null. */
export const readHealthCheck = (value: unknown): HealthCheckSession | null => {
  if (!isRecord(value) || typeof value.id !== 'string') return null;
  const phase = textOf(value.phase) as HealthCheckSession['phase'];
  return {
    ...(value as unknown as HealthCheckSession),
    name: textOf(value.name),
    date: textOf(value.date),
    status: value.status === 'CLOSED' ? 'CLOSED' : 'IN_PROGRESS',
    phase,
    settings: recordOf(value.settings),
    participants: recordsOf(value.participants),
    ratings: recordOf(value.ratings),
    actions: readActions(value.actions),
    roti: recordOf(value.roti)
  };
};

const isFinished = (session: Pick<Session, 'status' | 'phase'>) => effectiveSessionStatus(session) === 'CLOSED';

/** Whether a session's ROTI is shown: revealed by its facilitator, or the session is finished (the Retros tab's rule too). */
export { rotiShown };

/** Whether a retrospective's opening mood is shown: revealed by its facilitator, or the retrospective is finished. */
export const moodShown = (retro: Pick<RetroSession, 'status' | 'phase' | 'settings'>): boolean =>
  isFinished(retro) || retro.settings?.revealHappiness === true;

/** The guided phases that show every card to everyone, whatever "Reveal cards" says. */
const PHASES_SHOWING_EVERY_CARD: readonly string[] = ['GROUP', 'VOTE', 'DISCUSS', 'REVIEW', 'CLOSE'];

/**
 * Whether everyone could read a retrospective's cards: revealed, or past
 * Brainstorm, or finished. On an open board, only once revealed: until then
 * each person reads only their own.
 */
export const cardsShownToEveryone = (retro: Pick<RetroSession, 'status' | 'phase' | 'settings'>): boolean => {
  if (cardsVisibleToEveryone(retro)) return true;
  if (isOpenBoard(retro)) return false;
  return isFinished(retro) || PHASES_SHOWING_EVERY_CARD.includes(retro.phase);
};

const addKeys = (ids: Set<string>, record: Record<string, unknown> | undefined) => {
  for (const id of Object.keys(record ?? {})) ids.add(id);
};

/** The people a session of either kind lists, and those who gave its ROTI. */
const listedOrRoti = (session: Session): Set<string> => {
  const ids = new Set<string>();
  for (const person of session.participants ?? []) if (typeof person?.id === 'string') ids.add(person.id);
  addKeys(ids, session.roti);
  return ids;
};

/**
 * Everyone who took part in a session: in its participant list, or who gave
 * its ROTI, and in a retrospective who gave a mood or wrote a card, in a
 * health check who rated. A session saved before the list existed still says
 * who was there through what they gave. Authors are only counted, never
 * named.
 *
 * Each kind reads its own fields, chosen by the kind and never by which
 * fields the record holds: a session is stored as its client sent it, so a
 * health check can carry `tickets` or `happiness` of any type, and a
 * retrospective `ratings`, which count as absent.
 */
export const retroParticipantCount = (retro: RetroSession): number => {
  const ids = listedOrRoti(retro);
  addKeys(ids, retro.happiness);
  addKeys(ids, retro.moodAnswers);
  for (const ticket of retro.tickets ?? []) if (typeof ticket?.authorId === 'string' && ticket.authorId) ids.add(ticket.authorId);
  return ids.size;
};

export const healthCheckParticipantCount = (healthCheck: HealthCheckSession): number => {
  const ids = listedOrRoti(healthCheck);
  addKeys(ids, healthCheck.ratings);
  return ids.size;
};

/** The scores a 1-to-5 scale can hold; anything else a client wrote is left out of the average. */
const onScale = (scores: Record<string, unknown>): Record<string, number> => {
  const kept: Record<string, number> = {};
  for (const [id, score] of Object.entries(scores)) {
    if (typeof score === 'number' && score >= 1 && score <= ROTI_MAX) kept[id] = score;
  }
  return kept;
};

/**
 * The words the team typed on its cards: of a card that gives kudos, the
 * message, not the line that names a person and the kind (kudosCard.ts), which
 * put colleagues' names among the team's most used words.
 */
const typedCards = (retro: RetroSession, language: CardText['language']): CardText[] => {
  const given = kudosByCard(retro);
  return retro.tickets
    .filter((ticket) => typeof ticket.text === 'string')
    .map((ticket) => ({ text: ownCardWords(ticket.text, given.get(ticket.id)), language }));
};

const dayOf = (date: string, now: Date): number | null => {
  const timestamp = readTimestamp(date, now);
  return timestamp == null ? null : startOfDay(timestamp);
};

export const retroInsightsSession = (retro: RetroSession, index: number, now: Date): InsightsSession => {
  const language = retro.templateLanguage ?? 'unknown';
  const moodQuestion = moodQuestionOf(retro);
  return {
    id: retro.id,
    kind: 'retro',
    name: retro.name,
    day: dayOf(retro.date, now),
    index,
    openBoard: isOpenBoard(retro),
    inProgress: !isFinished(retro),
    participants: retroParticipantCount(retro),
    cards: retro.tickets.length,
    roti: rotiShown(retro) ? retroRotiSummary({ roti: onScale(retro.roti) }) : null,
    // The mood is averaged by the ROTI's rule: the same 1-to-5 scale, null when
    // nobody answered. Only the answers to the question the retrospective
    // asked, read as the meeting export reads them (utils/moodQuestions.js).
    mood: moodShown(retro) ? retroRotiSummary({ roti: moodAnswersOf(retro, moodQuestion) }) : null,
    moodQuestion,
    shownCards: cardsShownToEveryone(retro) ? typedCards(retro, language) : []
  };
};

export const healthCheckInsightsSession = (healthCheck: HealthCheckSession, index: number, now: Date): InsightsSession => ({
  id: healthCheck.id,
  kind: 'healthCheck',
  name: healthCheck.name,
  day: dayOf(healthCheck.date, now),
  index,
  openBoard: false,
  inProgress: !isFinished(healthCheck),
  participants: healthCheckParticipantCount(healthCheck),
  cards: 0,
  roti: rotiShown(healthCheck) ? retroRotiSummary({ roti: onScale(healthCheck.roti) }) : null,
  mood: null,
  moodQuestion: DEFAULT_MOOD_QUESTION,
  shownCards: []
});

/** Date order: by day, a retrospective before a health check of the same day, then the order they were created in. */
export const byDate = (a: InsightsSession, b: InsightsSession): number =>
  (a.day ?? 0) - (b.day ?? 0) || (a.kind === b.kind ? 0 : a.kind === 'retro' ? -1 : 1) || b.index - a.index;
