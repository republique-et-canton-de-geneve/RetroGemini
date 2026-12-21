import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MessageKey } from '../../../i18n/translate';
import type { PollPreset, SessionPoll } from '../../../types';
import { POLLS_PER_SESSION_MAX } from '../../../utils/polls.js';
import { SECONDARY_BUTTON, SECTION_LABEL } from '../../dashboard/dashboardLook';
import PollCard, { type PollTallyView } from './PollCard';
import PollForm from './PollForm';

/**
 * The polls tool of a session (docs/agents/session-tools.md): the form that
 * asks a new poll, and the session's polls, the open ones first. Presentational:
 * usePollsTool holds the writes.
 */

export interface PollView {
  poll: SessionPoll;
  tally: PollTallyView;
  myAnswer: string | undefined;
  askedBy: string | null;
  mayControl: boolean;
  /**
   * Asked from a card, or a Discuss topic's group, that is still in the
   * session: drawn and answered there too (CardPolls), which the poll says
   * here in words, never quoting the card.
   */
  onCard: boolean;
}

interface Props {
  polls: PollView[];
  /** The participants still in the session: the "m" of "n of m answered". */
  total: number;
  /** How many polls the session holds, deleted ones aside. */
  count: number;
  isLive: boolean;
  /** A card's words (card mode): the form is open with them as its question. */
  initialQuestion?: string;
  /** Told once that form is used or put away, so it is not opened again. */
  onDraftUsed?: () => void;
  onCreate: (question: string, preset: PollPreset, options: string[]) => MessageKey | null;
  onAnswer: (pollId: string, optionId: string) => void;
  onReveal: (pollId: string, revealed: boolean) => void;
  onClose: (pollId: string) => void;
  onDelete: (pollId: string) => void;
}

const PollsPanel: React.FC<Props> = ({ polls, total, count, isLive, initialQuestion, onDraftUsed, onCreate, onAnswer, onReveal, onClose, onDelete }) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const full = count >= POLLS_PER_SESSION_MAX;
  // A card's words open the form, unless the session holds as many polls as
  // it can: the list then, "New poll" saying why it waits, the words kept for
  // when a poll deleted makes room. Offline, the form opens all the same, to
  // be sent once the session is back.
  const [creating, setCreating] = useState(initialQuestion !== undefined && !full);
  const [focusNew, setFocusNew] = useState(false);
  const newButtonRef = useRef<HTMLButtonElement | null>(null);
  // Why nothing can be asked: said beside "New poll", and under the form,
  // which a card's words open straight away.
  const fullNotice = full && <p className="text-xs text-slate-600">{t('polls.full', { count: POLLS_PER_SESSION_MAX })}</p>;
  const offlineNotice = !isLive && <p className="text-xs text-slate-600">{t('polls.offline')}</p>;

  // Back on "New poll" once the form is put away or a poll deleted: the
  // control that had the focus is gone.
  useEffect(() => {
    if (!focusNew) return;
    newButtonRef.current?.focus();
    setFocusNew(false);
  }, [focusNew, creating]);

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-600">{t('polls.intro')}</p>

      {creating ? (
        <div className="space-y-2">
          <PollForm
            disabled={!isLive || full}
            initialQuestion={initialQuestion}
            onCancel={() => {
              setCreating(false);
              setFocusNew(true);
              onDraftUsed?.();
            }}
            onCreate={(question, preset, options) => {
              const error = onCreate(question, preset, options);
              if (!error) {
                setCreating(false);
                setFocusNew(true);
                onDraftUsed?.();
              }
              return error;
            }}
          />
          {fullNotice}
          {offlineNotice}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            ref={newButtonRef}
            type="button"
            className={`${SECONDARY_BUTTON} px-3 py-2 text-sm`}
            disabled={!isLive || full}
            onClick={() => setCreating(true)}
          >
            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">add</span>
            {t('polls.new')}
          </button>
          {fullNotice}
          {offlineNotice}
        </div>
      )}

      <section aria-labelledby={`${baseId}-list`}>
        <h3 id={`${baseId}-list`} className={`${SECTION_LABEL} mb-2`}>{t('polls.tab')}</h3>
        {polls.length === 0 ? (
          <p className="text-sm text-slate-600">{t('polls.none')}</p>
        ) : (
          <div className="space-y-3" data-testid="session-polls">
            {polls.map((view) => (
              <PollCard
                key={view.poll.id}
                poll={view.poll}
                tally={view.tally}
                total={total}
                myAnswer={view.myAnswer}
                askedBy={view.askedBy}
                mayControl={view.mayControl}
                onCard={view.onCard}
                isLive={isLive}
                onAnswer={(optionId) => onAnswer(view.poll.id, optionId)}
                onReveal={(revealed) => onReveal(view.poll.id, revealed)}
                onClose={() => onClose(view.poll.id)}
                onDelete={() => {
                  onDelete(view.poll.id);
                  setFocusNew(true);
                }}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default PollsPanel;
