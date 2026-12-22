/**
 * The opening question of a retrospective's Welcome step
 * (docs/agents/mood.md): the rules the Welcome step, the participants panel,
 * the header, the Insights tab, the meeting export and the AI requests all
 * read the question through. Plain JavaScript, so the summary e-mail and the
 * AI prompts the server builds read the question exactly as the screens do.
 *
 * ## Stored fields
 *
 * - `settings.moodQuestion`, facilitator-only (server/services/sessionGuard.js):
 *   the question in force. Absent, or a value this release does not know, is
 *   today's sprint question, so a retrospective saved before the setting
 *   existed reads as it always did.
 * - `happiness` (voter id → 1 to 5): the answers to the sprint question, written
 *   exactly as before. An older release shows that question only, and writes
 *   here.
 * - `moodAnswers` (voter id → question id → 1 to 5): the answers to every other
 *   question. An answer belongs to the question it was given to: it is never
 *   counted for another one, and it counts again if the facilitator comes back
 *   to its question.
 *
 * Every client writes the session, so nothing here trusts its shape.
 */

/** @typedef {'sprint' | 'energy' | 'safety' | 'collaboration' | 'workload' | 'confidence'} MoodQuestionId */

/**
 * The questions, in the order the facilitator is offered them: today's sprint
 * question first.
 *
 * @type {readonly MoodQuestionId[]}
 */
export const MOOD_QUESTION_IDS = Object.freeze(['sprint', 'energy', 'safety', 'collaboration', 'workload', 'confidence']);

/** @type {MoodQuestionId} */
export const DEFAULT_MOOD_QUESTION = 'sprint';

/** The five answers of every question, worst to best. */
export const MOOD_SCORES = Object.freeze([1, 2, 3, 4, 5]);

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * @param {unknown} value
 * @returns {value is MoodQuestionId}
 */
export const isMoodQuestion = (value) => typeof value === 'string' && MOOD_QUESTION_IDS.includes(/** @type {MoodQuestionId} */ (value));

/** A score a question can hold: 1 to 5. Anything else a client wrote is no answer. */
const isMoodScore = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 5;

/**
 * The question a retrospective asks: the facilitator's choice, or the sprint
 * question.
 *
 * @param {unknown} session
 * @returns {MoodQuestionId}
 */
export const moodQuestionOf = (session) => {
  const settings = isPlainObject(session) && isPlainObject(session.settings) ? session.settings : {};
  return isMoodQuestion(settings.moodQuestion) ? settings.moodQuestion : DEFAULT_MOOD_QUESTION;
};

/**
 * The answers to a question, voter id → score: the question in force unless
 * another is named. The caller leaves out who has left, where it must.
 *
 * @param {unknown} session
 * @param {MoodQuestionId} [question]
 * @returns {Record<string, number>}
 */
export const moodAnswersOf = (session, question = moodQuestionOf(session)) => {
  const record = isPlainObject(session) ? session : {};
  /** @type {Record<string, number>} */
  const answers = {};
  if (question === DEFAULT_MOOD_QUESTION) {
    for (const [voterId, score] of Object.entries(isPlainObject(record.happiness) ? record.happiness : {})) {
      if (isMoodScore(score)) answers[voterId] = score;
    }
    return answers;
  }
  for (const [voterId, entry] of Object.entries(isPlainObject(record.moodAnswers) ? record.moodAnswers : {})) {
    const score = isPlainObject(entry) ? entry[question] : undefined;
    if (isMoodScore(score)) answers[voterId] = score;
  }
  return answers;
};

/**
 * Writes a person's answer to the question in force onto a session being
 * changed: the happiness vote for the sprint question, as before; beside their
 * answers to the other questions otherwise.
 *
 * @param {{ settings?: unknown, happiness?: unknown, moodAnswers?: unknown }} draft
 * @param {string} voterId
 * @param {number} score
 */
export const writeMoodAnswer = (draft, voterId, score) => {
  const question = moodQuestionOf(draft);
  if (question === DEFAULT_MOOD_QUESTION) {
    if (!isPlainObject(draft.happiness)) draft.happiness = {};
    /** @type {Record<string, number>} */ (draft.happiness)[voterId] = score;
    return;
  }
  const all = isPlainObject(draft.moodAnswers) ? /** @type {Record<string, unknown>} */ (draft.moodAnswers) : {};
  const own = isPlainObject(all[voterId]) ? all[voterId] : {};
  draft.moodAnswers = { ...all, [voterId]: { ...own, [question]: score } };
};

/**
 * Sets the question on a session being changed. The sprint question is
 * stored as no setting at all, as before the setting existed.
 *
 * @param {{ settings: { moodQuestion?: string } }} draft
 * @param {unknown} question
 */
export const writeMoodQuestion = (draft, question) => {
  if (isMoodQuestion(question) && question !== DEFAULT_MOOD_QUESTION) draft.settings.moodQuestion = question;
  else delete draft.settings.moodQuestion;
};

/**
 * The dictionary key of a question's short name ("Energy level"), which the
 * picker, the Insights tab and the meeting export show.
 *
 * @param {MoodQuestionId} question
 */
export const moodQuestionNameKey = (question) => `mood.question.${question}.name`;

/**
 * The opening check as it is sent to the AI summary and the release analysis
 * (server/services/aiService.js). `happiness` holds the sprint question's
 * answers, as it always has, but only while that question is asked: the
 * sprint answers given before the facilitator changed the question, or by a
 * browser of the previous release, are never sent as the retrospective's
 * mood. Another question's answers go in `moodCheck`, with the question,
 * which a pod of the previous release ignores. Every valid answer to the
 * question asked is sent, as the happiness vote always was.
 *
 * @param {unknown} session
 * @returns {{ happiness: Record<string, number>, moodCheck?: { question: MoodQuestionId, answers: Record<string, number> } }}
 */
export const moodForAi = (session) => {
  const question = moodQuestionOf(session);
  const answers = moodAnswersOf(session, question);
  return question === DEFAULT_MOOD_QUESTION ? { happiness: answers } : { happiness: {}, moodCheck: { question, answers } };
};

/**
 * `moodCheck` read back on the server, which trusts nothing a client sends: a
 * question this release knows, other than the sprint one (whose answers come
 * as `happiness`, so never twice), and its valid scores. Null when there is no
 * such check.
 *
 * @param {unknown} value
 * @returns {{ question: MoodQuestionId, scores: number[] } | null}
 */
export const readMoodCheck = (value) => {
  if (!isPlainObject(value) || !isMoodQuestion(value.question) || value.question === DEFAULT_MOOD_QUESTION) return null;
  const scores = Object.values(isPlainObject(value.answers) ? value.answers : {}).filter(isMoodScore);
  return scores.length > 0 ? { question: value.question, scores } : null;
};
