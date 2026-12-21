import React, { useContext, useId } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { PollPlace } from '../../../types';
import { CHIP } from '../../dashboard/dashboardLook';
import { formatPercent } from '../../dashboard/insights/insightsFormat';
import { cardDraftTexts } from '../tools/cardTools';
import { SessionToolsContext, type CardPollsController } from '../tools/sessionToolsContext';
import type { PollView } from './PollsPanel';
import { POLL_CONTROL } from './pollLook';

/**
 * The polls asked from one card, or one Discuss topic's group, drawn and
 * answered on it (docs/agents/session-tools.md, *Tools from a card*), as
 * TeamRetro draws them: each a white inset under the card's words, titled
 * "Poll", its question written only when it says something else than the
 * card, its options as the full-width rows of one radio group. Once the
 * results are shown each row writes its count and share, a bar behind it;
 * while they are hidden, one line says so. Its foot counts the participants
 * still in the session who answered, and gives the poll's author and the
 * facilitator the one control a card has: show or hide the results. Closing
 * and deleting stay in the side panel; who asked it and who answered what are
 * never written here.
 *
 * The views and the writes are the Polls section's (usePollsTool), read from
 * the session tools (`cardPolls`): without them, nothing is drawn. A tap or a
 * drag that starts here is the poll's, never the card's (cardPollsArea.ts):
 * the board reads `data-card-polls`.
 */

interface Props {
  place: PollPlace;
  /** The card's words, or the topic group's title: a question that repeats them is not written again. */
  words: string;
  /** Its place on the card: a margin, and above a Discuss topic's stretched focus button. */
  className?: string;
}

// An option: a native radio at its start, its words, the tick of the
// viewer's answer, and its count once shown. The row shows the keyboard's
// focus, as a choice card does (dashboardLook.ts, CHOICE_CARD).
const ROW = 'relative flex items-start gap-2 overflow-hidden rounded-md border bg-white px-2 py-1.5 text-sm leading-5 text-slate-900 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-600';
const ROW_ON = 'border-indigo-600 ring-1 ring-indigo-600';
const ROW_OFF = 'border-slate-200';
const ROW_OPEN = 'cursor-pointer hover:border-slate-400';

const CardPoll: React.FC<{ view: PollView; words: string; polls: CardPollsController }> = ({ view, words, polls }) => {
  const { t, tp, locale } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const { poll, tally, myAnswer, mayControl } = view;
  const closed = poll.closed === true;
  const revealed = poll.revealed === true;
  const locked = closed || !polls.isLive;
  const { question } = poll;
  // Asked as its tools prefill it, the question is the card's words: under
  // them, it only said them again.
  const asksOther = question !== cardDraftTexts(words).question;
  const results = new Map(tally.options.map((option) => [option.id, option]));

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2 text-slate-900" data-poll-id={poll.id}>
      <div className="flex items-center gap-1.5">
        <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-slate-700">
          <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">how_to_vote</span>
          <span>{t('polls.card.title')}</span>
        </span>
        {closed && <span className={`${CHIP} ml-auto border border-slate-300 bg-slate-100 text-slate-700`}>{t('polls.status.closed')}</span>}
      </div>
      {asksOther && <p className="mt-1 text-sm font-semibold text-slate-900 wrap-break-word">{question}</p>}

      <fieldset className="mt-1.5 min-w-0" disabled={locked}>
        <legend className="sr-only">{t('polls.yourAnswer', { question })}</legend>
        <div className="space-y-1">
          {poll.options.map((option, index) => {
            const chosen = option.id === myAnswer;
            const result = results.get(option.id);
            const share = result ? formatPercent(result.share, locale) : '';
            const labelId = `${baseId}-option-${index}`;
            const resultId = `${baseId}-result-${index}`;
            return (
              <label key={option.id} className={`${ROW} ${chosen ? ROW_ON : ROW_OFF} ${locked ? 'cursor-not-allowed' : ROW_OPEN}`}>
                {revealed && result && (
                  // Decoration: the share is written at the end of the row.
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-indigo-200" style={{ width: `${Math.round(result.share * 100)}%` }} />
                )}
                <input
                  type="radio"
                  name={`${baseId}-answer`}
                  value={option.id}
                  checked={chosen}
                  onChange={() => polls.answer(poll.id, option.id)}
                  aria-labelledby={labelId}
                  aria-describedby={revealed && result ? resultId : undefined}
                  className="relative mt-0.5 size-4 shrink-0 accent-indigo-600"
                />
                <span id={labelId} className="relative min-w-0 flex-1 wrap-break-word">{option.label}</span>
                {chosen && <span className="material-symbols-outlined relative text-base! leading-5 text-indigo-700" aria-hidden="true">check</span>}
                {revealed && result && (
                  <>
                    <span aria-hidden="true" className="relative shrink-0 text-xs leading-5 tabular-nums text-slate-700">
                      {t('polls.card.result', { count: result.count, share })}
                    </span>
                    <span id={resultId} className="sr-only">{tp('polls.optionResult', result.count, { share })}</span>
                  </>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>
      {!revealed && <p className="mt-1.5 text-xs text-slate-600">{t('polls.card.hidden')}</p>}

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="text-xs text-slate-600">{tp('polls.answered', tally.answered, { total: polls.total })}</span>
        {mayControl && (
          <button
            type="button"
            className={POLL_CONTROL}
            disabled={!polls.isLive}
            onClick={() => polls.reveal(poll.id, !revealed)}
            aria-label={revealed ? t('polls.hideNamed', { question }) : t('polls.revealNamed', { question })}
          >
            <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">{revealed ? 'visibility_off' : 'visibility'}</span>
            {revealed ? t('polls.hide') : t('polls.reveal')}
          </button>
        )}
      </div>
    </div>
  );
};

const CardPolls: React.FC<Props> = ({ place, words, className = '' }) => {
  const tools = useContext(SessionToolsContext);
  const views = tools ? tools.cardPolls.of(place) : [];
  if (!tools || views.length === 0) return null;
  return (
    <div data-card-polls="" className={`space-y-2 ${className}`}>
      {views.map((view) => <CardPoll key={view.poll.id} view={view} words={words} polls={tools.cardPolls} />)}
    </div>
  );
};

export default CardPolls;
