/**
 * Quick polls: the rules the session screens and the meeting export share
 * (docs/agents/session-tools.md).
 *
 * Any participant asks a question in a retrospective or a health check and
 * offers a preset scale or options of their own; each participant answers
 * once and may change their answer until the poll is closed. The results are
 * shown from the start, as the answers come in, unless the author or the
 * facilitator hides them; who answered what is never shown, in any session. A
 * poll lives in the session's `polls` list, its answers inside it (`answers`,
 * person id → option id). Every client writes that list, so everything stored
 * is read as data until checked here.
 */

import { isAgreementId, oneLine } from './agreements.js';

/** A question is one line a room can read aloud; the field shows the same limit. */
export const POLL_QUESTION_MAX_LENGTH = 200;

/** One option of a poll of one's own. */
export const POLL_OPTION_MAX_LENGTH = 60;

/** A poll of one's own offers between two and ten options. */
export const POLL_OPTIONS_MIN = 2;
export const POLL_OPTIONS_MAX = 10;

/** Polls one session holds. */
export const POLLS_PER_SESSION_MAX = 20;

/**
 * The preset scales and their options, in the order they are offered and
 * shown. Each option's label is content: written onto the poll when it is
 * created, in the session's template language (`polls.option.<preset>.<id>`).
 */
export const POLL_PRESETS = Object.freeze({
  yesNo: Object.freeze(['yes', 'no']),
  agreeDisagree: Object.freeze(['agree', 'disagree']),
  agreement: Object.freeze(['stronglyAgree', 'agree', 'neutral', 'disagree', 'stronglyDisagree']),
  likelihood: Object.freeze(['veryLikely', 'likely', 'neutral', 'unlikely', 'veryUnlikely']),
  satisfaction: Object.freeze(['verySatisfied', 'satisfied', 'neutral', 'dissatisfied', 'veryDissatisfied']),
  tshirt: Object.freeze(['xs', 's', 'm', 'l', 'xl']),
  zeroToFive: Object.freeze(['0', '1', '2', '3', '4', '5'])
});

/** Every kind of poll: the presets, then options of one's own. */
export const POLL_PRESET_IDS = Object.freeze([...Object.keys(POLL_PRESETS), 'custom']);

const OPTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPersonId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128;

export const isPollPreset = (value) => POLL_PRESET_IDS.includes(value);

/**
 * The question as stored: one line, trimmed, at most the limit.
 *
 * @returns {{ ok: true, text: string } | { ok: false, reason: 'empty' | 'too_long' }}
 */
export const cleanPollQuestion = (value) => {
  if (typeof value !== 'string') return { ok: false, reason: 'empty' };
  const text = oneLine(value);
  if (!text) return { ok: false, reason: 'empty' };
  if (text.length > POLL_QUESTION_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, text };
};

/**
 * The options of a poll of one's own: each cleaned as one line, blank ones
 * left out; refused when fewer than two or more than ten remain, when one is
 * too long, or when two say the same thing (case and spacing aside).
 *
 * @param {unknown[]} values
 * @returns {{ ok: true, labels: string[] } | { ok: false, reason: 'few' | 'many' | 'too_long' | 'duplicate' }}
 */
export const cleanPollOptions = (values) => {
  const labels = (Array.isArray(values) ? values : [])
    .map((value) => (typeof value === 'string' ? oneLine(value) : ''))
    .filter(Boolean);
  if (labels.length < POLL_OPTIONS_MIN) return { ok: false, reason: 'few' };
  if (labels.length > POLL_OPTIONS_MAX) return { ok: false, reason: 'many' };
  if (labels.some((label) => label.length > POLL_OPTION_MAX_LENGTH)) return { ok: false, reason: 'too_long' };
  const seen = new Set(labels.map((label) => label.toLocaleLowerCase()));
  if (seen.size !== labels.length) return { ok: false, reason: 'duplicate' };
  return { ok: true, labels };
};

/**
 * The options a new poll stores: a preset's, labelled by `labelOf(preset,
 * optionId)` in the session's language, or the cleaned labels of one's own,
 * numbered.
 *
 * @param {string} preset
 * @param {string[]} customLabels  Already cleaned (`cleanPollOptions`).
 * @param {(preset: string, optionId: string) => string} labelOf
 * @returns {{ id: string, label: string }[]}
 */
export const pollOptionsFor = (preset, customLabels, labelOf) =>
  preset === 'custom'
    ? customLabels.map((label, index) => ({ id: `o${index + 1}`, label }))
    : (POLL_PRESETS[preset] ?? []).map((id) => ({ id, label: labelOf(preset, id) }));

const isOption = (value) =>
  isPlainObject(value) && typeof value.id === 'string' && OPTION_ID_PATTERN.test(value.id)
  && typeof value.label === 'string' && value.label.length > 0;

const hasWellFormedOptions = (options) =>
  Array.isArray(options)
  && options.length >= POLL_OPTIONS_MIN
  && options.length <= POLL_OPTIONS_MAX
  && options.every(isOption)
  && new Set(options.map((option) => option.id)).size === options.length;

const isPoll = (value) =>
  isPlainObject(value)
  && isAgreementId(value.id)
  && isPersonId(value.authorId)
  && typeof value.question === 'string'
  && value.question.length > 0
  && isPollPreset(value.preset)
  && hasWellFormedOptions(value.options)
  && typeof value.createdAt === 'number'
  && Number.isFinite(value.createdAt)
  && (value.answers === undefined || isPlainObject(value.answers))
  && (value.revealed === undefined || typeof value.revealed === 'boolean')
  && (value.closed === undefined || typeof value.closed === 'boolean');

/**
 * The well-formed polls of a session, in their stored order. Filtered, never
 * rewritten: a write that keeps the list keeps everyone's entries as they were.
 */
export const readPolls = (value) => (Array.isArray(value) ? value.filter(isPoll) : []);

/** The option `personId` chose, when it is one of the poll's; otherwise undefined. */
export const answerOf = (poll, personId) => {
  if (!isPlainObject(poll) || !isPlainObject(poll.answers) || !Array.isArray(poll.options)) return undefined;
  const answer = poll.answers[personId];
  return typeof answer === 'string' && poll.options.some((option) => isPlainObject(option) && option.id === answer) ? answer : undefined;
};

/**
 * What a poll's results say: how many counted people answered, and the count
 * and share of each option, in the poll's order. `counts(personId)` says whose
 * answer counts: the screens leave out who has left the session (their answer
 * is kept, and counts again if they come back).
 *
 * @param {{ options: { id: string, label: string }[], answers?: Record<string, unknown> }} poll
 * @param {(personId: string) => boolean} counts
 * @returns {{ answered: number, options: { id: string, label: string, count: number, share: number }[] }}
 */
export const pollTally = (poll, counts = () => true) => {
  const tally = new Map(poll.options.map((option) => [option.id, 0]));
  let answered = 0;
  for (const personId of Object.keys(isPlainObject(poll.answers) ? poll.answers : {})) {
    if (!counts(personId)) continue;
    const answer = answerOf(poll, personId);
    if (answer === undefined) continue;
    answered += 1;
    tally.set(answer, (tally.get(answer) ?? 0) + 1);
  }
  return {
    answered,
    options: poll.options.map((option) => {
      const count = tally.get(option.id) ?? 0;
      return { id: option.id, label: option.label, count, share: answered ? count / answered : 0 };
    })
  };
};

/** The open polls `personId` has not answered: what the session tools button says needs them. */
export const pollsAwaiting = (polls, personId) =>
  readPolls(polls).filter((poll) => poll.closed !== true && answerOf(poll, personId) === undefined);

/**
 * The polls in the order the Polls tab lists them: the open ones first, then
 * the closed ones, each newest first.
 */
export const pollsInOrder = (polls) =>
  readPolls(polls)
    .slice()
    .sort((a, b) => Number(a.closed === true) - Number(b.closed === true) || b.createdAt - a.createdAt);

// A card's or a group's id, as a poll stores the place it was asked from.
const isPlaceId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 128;

/**
 * Where a poll was asked from (docs/agents/session-tools.md, *Tools from a
 * card*): the card (`ticketId`) or the Discuss topic's group (`groupId`), on
 * which it is drawn and answered. A poll writes at most one. Anything else —
 * an id that is not a string of 1 to 128 characters, or both fields at once —
 * reads as no place: the poll is still read (`readPolls` does not look at
 * them), and shows in the side panel only.
 *
 * @returns {{ ticketId: string } | { groupId: string } | null}
 */
export const pollPlace = (poll) => {
  if (!isPlainObject(poll)) return null;
  const { ticketId, groupId } = poll;
  if (ticketId !== undefined && groupId !== undefined) return null;
  if (ticketId !== undefined) return isPlaceId(ticketId) ? { ticketId } : null;
  if (groupId !== undefined) return isPlaceId(groupId) ? { groupId } : null;
  return null;
};

/**
 * The polls asked from one place, a card (`{ ticketId }`) or a Discuss topic's
 * group (`{ groupId }`), in the order the Polls tab lists them (`pollsInOrder`).
 *
 * @param {unknown} polls
 * @param {{ ticketId?: string, groupId?: string }} place
 */
export const pollsAt = (polls, place) =>
  pollsInOrder(polls).filter((poll) => {
    const at = pollPlace(poll);
    if (!at) return false;
    return 'ticketId' in at ? at.ticketId === place.ticketId : at.groupId === place.groupId;
  });
