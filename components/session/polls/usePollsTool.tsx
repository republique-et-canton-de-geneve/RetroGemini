import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { createTranslator, type MessageKey } from '../../../i18n/translate';
import type { Language } from '../../../i18n/languages';
import type { PollPlace, PollPreset, SessionPoll, SessionToolFields } from '../../../types';
import {
  POLLS_PER_SESSION_MAX,
  answerOf,
  cleanPollOptions,
  cleanPollQuestion,
  pollOptionsFor,
  pollPlace,
  pollTally,
  pollsAt,
  pollsInOrder,
  readPolls
} from '../../../utils/polls.js';
import { randomId } from '../../../utils/randomId';
import type { SessionTool } from '../tools/SessionToolsDialog';
import PollsPanel, { type PollView } from './PollsPanel';

/**
 * The polls tool of a session (docs/agents/session-tools.md): its writes, and
 * the panel the side panel's drawer and the dialog show (in card mode, the
 * new poll's form open with the card's words as its question). Anyone adds a
 * poll, its results shown from the start, and their own answer to the
 * session's `polls` list; the poll's author or the facilitator hides or shows
 * the results, closes it or deletes it. Who may control a poll is a rule of
 * the screens, the author being the id the poll stores (self-asserted,
 * HARDENING_STATUS.md D2), as for rewording an action. The own-change ledger
 * keeps each of these writes through a healed snapshot
 * (tools/sessionToolsLedger.ts).
 *
 * A poll asked from a card's tools stores that card, or the Discuss topic's
 * group (`ticketId`, `groupId`), and is drawn and answered there too
 * (CardPolls): the same views and the same writes, handed out by `viewsAt`,
 * `answer` and `reveal`, never a second copy of these rules.
 */

export type PollsSession = SessionToolFields;

interface Options<S extends PollsSession> {
  session: S;
  currentUserId: string;
  /** The participants still in the session: whose answers count, and how many could answer. */
  activeIds: ReadonlySet<string>;
  /** "Asked by …", or null where nobody reads who asked (an anonymous session). */
  askedByOf: (authorId: string) => string | null;
  isFacilitator: boolean;
  isLive: boolean;
  /** The session's template language: a preset's options are written in it. */
  contentLanguage: Language;
  /**
   * Whether the card or the group a poll was asked from is still in the
   * session (cardTools.ts, `placeStillThere`): the Polls section says the
   * poll is on a card only then. Omit where no card asks a poll.
   */
  placeExists?: (place: PollPlace) => boolean;
  updateSession: (updater: (draft: S) => void) => unknown;
}

export interface PollsTool {
  /** The Polls section of the side panel's drawer and of the dialogs. */
  tool: SessionTool;
  /** The polls asked from one card or one Discuss topic's group, as the Polls section shows them. */
  viewsAt: (place: PollPlace) => PollView[];
  /** The viewer's own answer to a poll, while it is open. */
  answer: (pollId: string, optionId: string) => void;
  /** Its results shown or hidden, by its author or the facilitator. */
  reveal: (pollId: string, revealed: boolean) => void;
  /** The participants still in the session: the "m" of "n of m answered". */
  total: number;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// The stored polls, as they are: an entry this release cannot read is kept.
const storedPolls = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const OPTION_ERRORS: Record<'few' | 'many' | 'too_long' | 'duplicate', MessageKey> = {
  few: 'polls.error.few',
  many: 'polls.error.many',
  too_long: 'polls.error.tooLong',
  duplicate: 'polls.error.duplicate'
};

export function usePollsTool<S extends PollsSession>({
  session,
  currentUserId,
  activeIds,
  askedByOf,
  isFacilitator,
  isLive,
  contentLanguage,
  placeExists,
  updateSession
}: Options<S>): PollsTool {
  const { t } = useTranslation();
  const polls = readPolls(session.polls) as SessionPoll[];

  // One poll of the draft changed by `change`, the others kept as stored.
  const changePoll = (pollId: string, change: (poll: SessionPoll) => SessionPoll | null) => {
    updateSession((draft) => {
      const next: unknown[] = [];
      for (const entry of storedPolls(draft.polls)) {
        if (!isPlainObject(entry) || entry.id !== pollId || readPolls([entry]).length === 0) {
          next.push(entry);
          continue;
        }
        const changed = change(entry as unknown as SessionPoll);
        if (changed) next.push(changed);
      }
      draft.polls = next as SessionPoll[];
    });
  };

  const mayControl = (poll: SessionPoll) => isFacilitator || poll.authorId === currentUserId;

  // `place`: the card or the topic's group of a card's tools, stored as read
  // back (`pollPlace`), so a poll never stores a place no screen would read.
  const create = (rawQuestion: string, preset: PollPreset, rawOptions: string[], place?: PollPlace): MessageKey | null => {
    const question = cleanPollQuestion(rawQuestion);
    if (!question.ok) return 'polls.error.question';
    let labels: string[] = [];
    if (preset === 'custom') {
      const cleaned = cleanPollOptions(rawOptions);
      if ('reason' in cleaned) return OPTION_ERRORS[cleaned.reason];
      labels = cleaned.labels;
    }
    if (polls.length >= POLLS_PER_SESSION_MAX) return null;
    const contentT = createTranslator(contentLanguage);
    const poll: SessionPoll = {
      id: `poll_${randomId(12)}`,
      authorId: currentUserId,
      question: question.text,
      preset,
      options: pollOptionsFor(preset, labels, (presetId: string, optionId: string) =>
        contentT(`polls.option.${presetId}.${optionId}` as MessageKey)),
      createdAt: Date.now(),
      // Said on the poll, never read into its absence: a poll asked before, or
      // by an older client, says nothing and stays hidden, as it was asked.
      revealed: true,
      ...(place ? pollPlace(place) : null)
    };
    updateSession((draft) => {
      if (readPolls(draft.polls).length >= POLLS_PER_SESSION_MAX) return;
      draft.polls = [...storedPolls(draft.polls), poll] as SessionPoll[];
    });
    return null;
  };

  const answer = (pollId: string, optionId: string) =>
    changePoll(pollId, (poll) => {
      if (poll.closed === true || !poll.options.some((option) => option.id === optionId)) return poll;
      return { ...poll, answers: { ...(poll.answers ?? {}), [currentUserId]: optionId } };
    });

  const reveal = (pollId: string, revealed: boolean) =>
    changePoll(pollId, (poll) => (mayControl(poll) ? { ...poll, revealed } : poll));

  const close = (pollId: string) =>
    changePoll(pollId, (poll) => (mayControl(poll) ? { ...poll, closed: true } : poll));

  const remove = (pollId: string) =>
    changePoll(pollId, (poll) => (mayControl(poll) ? null : poll));

  const viewOf = (poll: SessionPoll): PollView => {
    const place = pollPlace(poll) as PollPlace | null;
    return {
      poll,
      tally: pollTally(poll, (personId: string) => activeIds.has(personId)),
      myAnswer: answerOf(poll, currentUserId),
      askedBy: askedByOf(poll.authorId),
      mayControl: mayControl(poll),
      onCard: !!place && !!placeExists?.(place)
    };
  };
  const views = (pollsInOrder(polls) as SessionPoll[]).map(viewOf);

  return {
    tool: {
      id: 'polls',
      label: t('polls.tab'),
      icon: 'how_to_vote',
      render: (draft) => (
        <PollsPanel
          polls={views}
          total={activeIds.size}
          count={polls.length}
          isLive={isLive}
          onCreate={(question, preset, options) => create(question, preset, options, draft?.pollPlace)}
          onAnswer={answer}
          onReveal={reveal}
          onClose={close}
          onDelete={remove}
          initialQuestion={draft?.question}
          onDraftUsed={draft?.onUsed}
        />
      )
    },
    viewsAt: (place) => (pollsAt(polls, place) as SessionPoll[]).map(viewOf),
    answer,
    reveal,
    total: activeIds.size
  };
}
