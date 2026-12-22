import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { SessionPoll } from '../../../types';
import { CHIP } from '../../dashboard/dashboardLook';
import { formatPercent } from '../../dashboard/insights/insightsFormat';
import { WORD_BAR, WORD_TRACK } from '../../dashboard/insights/insightsLook';
import PollDeleteDialog from './PollDeleteDialog';
import { COUNT_ROOM, POLL_CONTROL, POLL_CONTROL_LOCKED, POLL_FOCUS_RING } from './pollLook';

/**
 * One poll of the Polls tab (docs/agents/session-tools.md): its question, who
 * asked it (not in an anonymous session), how many of the participants
 * answered, the viewer's own answer while it is open, and its results while
 * they are shown (from the start, unless hidden), as a list whose counts and
 * shares are written out (the bars are decoration). Who answered what is never
 * shown. Its author and the facilitator hide or show the results, close it and
 * delete it. A poll asked from a card says so in words while that card, or its
 * group, is still there ("On a card"): it is drawn and answered there too
 * (CardPolls). Never a word of the card: a card hidden from the viewer, or a
 * poll asked from a card the viewer cannot read, would tell what it holds.
 *
 * Closing takes "Close poll" away, and moves the poll below the open ones:
 * the focus it held goes to the poll's results button, which stays, once the
 * closed poll is drawn (a node React moves loses the focus), never to the page.
 *
 * A control that cannot act (an answer of a closed poll, every control while
 * the session is not live) stays in the tab order, `aria-disabled`, and a
 * press there changes nothing: disabled, the one holding the keyboard dropped
 * it to the page when the poll was closed by someone else or the connection
 * went (docs/agents/accessibility.md, "A button that waits says why, and
 * keeps its place"). The poll says it is closed in words; offline, the panel
 * says so above its polls.
 */

export interface PollTallyView {
  answered: number;
  options: { id: string; label: string; count: number; share: number }[];
}

interface Props {
  poll: SessionPoll;
  tally: PollTallyView;
  /** The participants still in the session. */
  total: number;
  myAnswer: string | undefined;
  /** "Asked by …", or null in an anonymous session. */
  askedBy: string | null;
  /** The viewer is the poll's author or the facilitator. */
  mayControl: boolean;
  /** Asked from a card, or a Discuss topic's group, that is still in the session. */
  onCard?: boolean;
  isLive: boolean;
  onAnswer: (optionId: string) => void;
  onReveal: (revealed: boolean) => void;
  onClose: () => void;
  onDelete: () => void;
}

// An answer is a radio drawn as a pill; the chosen one is outlined and ticked.
const OPTION = 'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-600';
const OPTION_ON = 'border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-600';
const OPTION_OFF = 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50';
const OPTION_CLOSED = 'cursor-not-allowed';
const DANGER_CONTROL = `inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 hover:border-rose-300 transition ${POLL_FOCUS_RING}`;

const PollCard: React.FC<Props> = ({ poll, tally, total, myAnswer, askedBy, mayControl, onCard = false, isLive, onAnswer, onReveal, onClose, onDelete }) => {
  const { t, tp, locale } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [confirming, setConfirming] = useState(false);
  const [closing, setClosing] = useState(false);
  const revealRef = useRef<HTMLButtonElement | null>(null);
  const closed = poll.closed === true;
  const revealed = poll.revealed === true;
  const question = poll.question;
  // An answer is taken while the poll is open and the session live; a
  // control acts while the session is live.
  const locked = closed || !isLive;
  const control = isLive ? POLL_CONTROL : POLL_CONTROL_LOCKED;
  const lockedControl = isLive ? undefined : true;
  const widestCount = tp('polls.optionResult', total, { share: formatPercent(1, locale) });

  // After the commit that draws the close: the card may have moved meanwhile.
  // A close that was not applied puts the request down, so a later close by
  // someone else never takes the focus.
  useLayoutEffect(() => {
    if (!closing) return;
    setClosing(false);
    if (closed) revealRef.current?.focus();
  }, [closing, closed]);

  return (
    <article aria-labelledby={`${baseId}-question`} className="rounded-lg border border-slate-200 bg-white px-3 py-3 @sm:px-4" data-poll-id={poll.id}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 id={`${baseId}-question`} className="min-w-0 text-sm font-semibold text-slate-900 wrap-break-word">{question}</h4>
        <div className="flex flex-wrap gap-1.5">
          {onCard && (
            <span className={`${CHIP} border bg-white text-slate-700 border-slate-300`} data-testid="poll-on-card">{t('polls.onCard')}</span>
          )}
          <span className={`${CHIP} border ${closed ? 'bg-slate-100 text-slate-700 border-slate-300' : 'bg-emerald-50 text-emerald-800 border-emerald-300'}`}>
            {closed ? t('polls.status.closed') : t('polls.status.open')}
          </span>
          <span className={`${CHIP} border ${revealed ? 'bg-indigo-50 text-indigo-700 border-indigo-300' : 'bg-white text-slate-700 border-slate-300'}`}>
            {revealed ? t('polls.status.shown') : t('polls.status.hidden')}
          </span>
        </div>
      </div>
      <p className="mt-1 text-xs text-slate-600">
        {askedBy && <>{askedBy} · </>}
        <span data-testid="poll-answered">{tp('polls.answered', tally.answered, { total })}</span>
      </p>

      <fieldset className="mt-3">
        <legend className="sr-only">{t('polls.yourAnswer', { question })}</legend>
        <div className="flex flex-wrap gap-2">
          {poll.options.map((option) => {
            const chosen = option.id === myAnswer;
            return (
              <label key={option.id} className={`${OPTION} ${chosen ? OPTION_ON : OPTION_OFF} ${locked ? OPTION_CLOSED : 'cursor-pointer'}`}>
                <input
                  type="radio"
                  name={`${baseId}-answer`}
                  value={option.id}
                  checked={chosen}
                  aria-disabled={locked ? true : undefined}
                  // Locked, a press is cancelled and a change is not written:
                  // the radio checked stays the answer.
                  onClick={locked ? (event) => event.preventDefault() : undefined}
                  onChange={() => {
                    if (!locked) onAnswer(option.id);
                  }}
                  // Drawn by its pill; the brand accent all the same (fieldEdgeContrast.test.ts).
                  className="sr-only accent-indigo-600"
                />
                {chosen && <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">check</span>}
                <span className="wrap-break-word">{option.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {revealed ? (
        <ul aria-label={t('polls.results', { question })} className="mt-3 space-y-2" data-testid="poll-results">
          {tally.options.map((option) => (
            <li key={option.id}>
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 text-sm text-slate-900 wrap-break-word">{option.label}</span>
                <span className={`shrink-0 text-xs tabular-nums text-slate-700 ${COUNT_ROOM}`} data-widest={widestCount}>
                  {tp('polls.optionResult', option.count, { share: formatPercent(option.share, locale) })}
                </span>
              </span>
              <span className={`mt-1 ${WORD_TRACK}`} aria-hidden="true">
                <span className={WORD_BAR} style={{ width: `${Math.round(option.share * 100)}%` }} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-slate-600">{t('polls.hiddenResults')}</p>
      )}

      {mayControl && (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <button
            ref={revealRef}
            type="button"
            className={control}
            aria-disabled={lockedControl}
            onClick={() => {
              if (isLive) onReveal(!revealed);
            }}
            aria-label={revealed ? t('polls.hideNamed', { question }) : t('polls.revealNamed', { question })}
          >
            <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">{revealed ? 'visibility_off' : 'visibility'}</span>
            {revealed ? t('polls.hide') : t('polls.reveal')}
          </button>
          {!closed && (
            <button
              type="button"
              className={control}
              aria-disabled={lockedControl}
              onClick={() => {
                if (!isLive) return;
                setClosing(true);
                onClose();
              }}
              aria-label={t('polls.closeNamed', { question })}
            >
              <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">lock</span>
              {t('polls.close')}
            </button>
          )}
          <button
            type="button"
            className={isLive ? DANGER_CONTROL : POLL_CONTROL_LOCKED}
            aria-disabled={lockedControl}
            onClick={() => {
              if (isLive) setConfirming(true);
            }}
            aria-label={t('polls.deleteNamed', { question })}
          >
            <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">delete</span>
            {t('polls.delete')}
          </button>
        </div>
      )}
      {confirming && (
        <PollDeleteDialog
          question={question}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onDelete();
          }}
        />
      )}
    </article>
  );
};

export default PollCard;
