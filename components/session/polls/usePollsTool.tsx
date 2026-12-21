import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { createTranslator, type MessageKey } from '../../../i18n/translate';
import type { Language } from '../../../i18n/languages';
import type { PollPreset, SessionPoll, SessionToolFields } from '../../../types';
import {
  POLLS_PER_SESSION_MAX,
  answerOf,
  cleanPollOptions,
  cleanPollQuestion,
  pollOptionsFor,
  pollTally,
  pollsInOrder,
  readPolls
} from '../../../utils/polls.js';
import { randomId } from '../../../utils/randomId';
import type { SessionTool } from '../tools/SessionToolsDialog';
import PollsPanel, { type PollView } from './PollsPanel';

/**
 * The polls tool of a session (docs/agents/session-tools.md): its writes, and
 * the panel the side panel's drawer and the dialog show (in card mode, the
 * new poll's form open with the card's words as its question). Anyone adds a poll and their own
 * answer to the session's `polls` list; its author or the facilitator shows
 * or hides its results, closes it or deletes it. Who may control a poll is a
 * rule of the screens, the author being the id the poll stores (self-asserted,
 * HARDENING_STATUS.md D2), as for rewording an action. The own-change ledger
 * keeps each of these writes through a healed snapshot
 * (tools/sessionToolsLedger.ts).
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
  updateSession: (updater: (draft: S) => void) => unknown;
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
  updateSession
}: Options<S>): SessionTool {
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

  const create = (rawQuestion: string, preset: PollPreset, rawOptions: string[]): MessageKey | null => {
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
      createdAt: Date.now()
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

  const views: PollView[] = pollsInOrder(polls).map((poll: SessionPoll) => ({
    poll,
    tally: pollTally(poll, (personId: string) => activeIds.has(personId)),
    myAnswer: answerOf(poll, currentUserId),
    askedBy: askedByOf(poll.authorId),
    mayControl: mayControl(poll)
  }));

  return {
    id: 'polls',
    label: t('polls.tab'),
    icon: 'how_to_vote',
    render: (draft) => (
      <PollsPanel
        polls={views}
        total={activeIds.size}
        count={polls.length}
        isLive={isLive}
        onCreate={create}
        onAnswer={answer}
        onReveal={reveal}
        onClose={close}
        onDelete={remove}
        initialQuestion={draft?.question}
        onDraftUsed={draft?.onUsed}
      />
    )
  };
}
