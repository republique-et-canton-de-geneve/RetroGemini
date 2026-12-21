import type { RetroSession } from '../../../types';

/**
 * The viewer's own answers to the opening questions other than the sprint
 * one (`moodAnswers`, utils/moodQuestions.js) in the own-change ledger
 * (mergeRemoteSession.ts, docs/agents/realtime.md): one slice, claimed and
 * re-applied as `happiness` is, next to it. The question itself is a
 * facilitator setting, claimed with the others (CLAIMED_SETTINGS).
 */

export const MOOD_ANSWER_KEY = 'moodAnswer';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

type MoodAnswerFields = Pick<RetroSession, 'moodAnswers'>;

const ownAnswersOf = (session: MoodAnswerFields, userId: string): Record<string, number> | undefined => {
  const all = isPlainObject(session.moodAnswers) ? session.moodAnswers : {};
  return isPlainObject(all[userId]) ? (all[userId] as Record<string, number>) : undefined;
};

/** The same answers whatever order a client wrote them in. */
const sameAnswers = (a: Record<string, number> | undefined, b: Record<string, number> | undefined): boolean => {
  const canonical = (answers: Record<string, number> | undefined) =>
    answers === undefined ? '' : JSON.stringify(Object.keys(answers).sort().map((question) => [question, answers[question]]));
  return canonical(a) === canonical(b);
};

/** Claims the viewer's answers when one local change touched them. */
export const registerOwnMoodAnswers = (
  before: MoodAnswerFields,
  after: MoodAnswerFields,
  userId: string,
  claim: (key: string) => void
) => {
  if (!sameAnswers(ownAnswersOf(before, userId), ownAnswersOf(after, userId))) claim(MOOD_ANSWER_KEY);
};

/**
 * Re-applies the viewer's claimed answers from `prev` onto `merged` (built
 * from the broadcast `incoming`), everyone else's as the server has them.
 * `wins(key, matches)` is the ledger's rule (`ownValueWins`). Returns whether
 * anything was re-applied.
 */
export const mergeOwnMoodAnswers = (
  merged: MoodAnswerFields,
  incoming: MoodAnswerFields,
  prev: MoodAnswerFields,
  userId: string,
  wins: (key: string, matches: boolean) => boolean
): boolean => {
  const own = ownAnswersOf(prev, userId);
  if (!wins(MOOD_ANSWER_KEY, sameAnswers(own, ownAnswersOf(incoming, userId)))) return false;
  const next = { ...(isPlainObject(merged.moodAnswers) ? merged.moodAnswers : {}) };
  if (own === undefined) delete next[userId];
  else next[userId] = own;
  merged.moodAnswers = next;
  return true;
};
