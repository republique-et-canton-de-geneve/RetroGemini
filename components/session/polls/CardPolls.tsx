import React, { useContext, useId } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { PollPlace } from '../../../types';
import { CHIP } from '../../dashboard/dashboardLook';
import { formatPercent } from '../../dashboard/insights/insightsFormat';
import { cardDraftTexts } from '../tools/cardTools';
import { SessionToolsContext, type CardPollsController } from '../tools/sessionToolsContext';
import type { PollView } from './PollsPanel';
import { COUNT_ROOM, POLL_CONTROL, POLL_CONTROL_LOCKED } from './pollLook';

/**
 * The polls asked from one card, or one Discuss topic's group, drawn and
 * answered on it (docs/agents/session-tools.md, *Tools from a card*), as
 * TeamRetro draws them: each a white inset under the card's words, titled
 * "Poll", its question written only when it says something else than the
 * card, its options as the full-width rows of one radio group. Once the
 * results are shown each row writes its count and share, a bar behind it;
 * while they are hidden, one line says so. Its foot counts the participants
 * still in the session who answered. Closing and deleting stay in the side
 * panel; who asked it and who answered what are never written here.
 *
 * Its header holds its title, "Closed" when it is, and, for the poll's author
 * and the facilitator, the one control a card has: show or hide the results.
 * There nothing above it changes when it is pressed, and its two words share
 * one cell, so it keeps its place and its size whichever it says. In the foot,
 * under the line that goes once the results are shown, it jumped up by that
 * line when pressed, and a second press at the same place missed it.
 *
 * A poll that takes no answer (closed, or the session not live) keeps its
 * radios, and offline its button, in the tab order, `aria-disabled`, and a
 * press there changes nothing; a closed poll's results still show and hide
 * while the session is live. Disabled, the control holding the keyboard
 * dropped it to the page (docs/agents/accessibility.md, "A button that waits
 * says why, and keeps its place"). The lock is said in words ("Closed" here,
 * the session's banner offline) and shown by the cursor.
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

// An option: a native radio at its start, its words, and its count once
// shown. The tick of the viewer's answer has a corner of its own, kept on
// every row (`pr-7`), as the kudos tiles keep theirs: drawn beside the chosen
// answer only, it took 24px from its words, and choosing a long answer
// rewrapped it and moved the rows below. The row shows the keyboard's focus,
// as a choice card does (dashboardLook.ts, CHOICE_CARD).
const ROW = 'relative flex flex-wrap items-start gap-x-2 gap-y-0.5 overflow-hidden rounded-md border bg-white py-1.5 pl-2 pr-7 text-sm leading-5 text-slate-900 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo-600';
// The words keep 5rem beside the count, or the count goes under them, at
// the row's end: in a group's small card on a 320px phone, 53px were left
// beside "1 · 100%", and "Strongly disagree" broke inside both its words.
const ANSWER_WORDS = 'relative min-w-0 grow basis-20 wrap-break-word';
const ANSWER_COUNT = `relative ml-auto shrink-0 text-xs leading-5 tabular-nums text-slate-700 ${COUNT_ROOM}`;
const ROW_ON = 'border-indigo-600 ring-1 ring-indigo-600';
const ROW_OFF = 'border-slate-200';
const ROW_OPEN = 'cursor-pointer hover:border-slate-400';
const ROW_LOCKED = 'cursor-not-allowed';
// In that corner, level with the first line of the answer's words.
const TICK = 'material-symbols-outlined pointer-events-none absolute right-2 top-1.5 text-base! leading-5 text-indigo-700';
// Both words in one grid cell: the cell is as wide as the wider.
const CONTROL_WORD = 'col-start-1 row-start-1';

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
  const widestCount = t('polls.card.result', { count: polls.total, share: formatPercent(1, locale) });

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2 text-slate-900" data-poll-id={poll.id}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-slate-700">
          <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">how_to_vote</span>
          <span>{t('polls.card.title')}</span>
        </span>
        {closed && <span className={`${CHIP} border border-slate-300 bg-slate-100 text-slate-700`}>{t('polls.status.closed')}</span>}
        {mayControl && (
          <button
            type="button"
            className={`ml-auto ${polls.isLive ? POLL_CONTROL : POLL_CONTROL_LOCKED}`}
            aria-disabled={polls.isLive ? undefined : true}
            onClick={() => {
              if (polls.isLive) polls.reveal(poll.id, !revealed);
            }}
            aria-label={revealed ? t('polls.hideNamed', { question }) : t('polls.revealNamed', { question })}
          >
            <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">{revealed ? 'visibility_off' : 'visibility'}</span>
            <span className="grid">
              <span className={`${CONTROL_WORD} ${revealed ? 'invisible' : ''}`} aria-hidden={revealed ? true : undefined}>{t('polls.reveal')}</span>
              <span className={`${CONTROL_WORD} ${revealed ? '' : 'invisible'}`} aria-hidden={revealed ? undefined : true}>{t('polls.hide')}</span>
            </span>
          </button>
        )}
      </div>
      {asksOther && <p className="mt-1 text-sm font-semibold text-slate-900 wrap-break-word">{question}</p>}

      <fieldset className="mt-1.5 min-w-0">
        <legend className="sr-only">{t('polls.yourAnswer', { question })}</legend>
        <div className="space-y-1">
          {poll.options.map((option, index) => {
            const chosen = option.id === myAnswer;
            const result = results.get(option.id);
            const share = result ? formatPercent(result.share, locale) : '';
            const labelId = `${baseId}-option-${index}`;
            const resultId = `${baseId}-result-${index}`;
            return (
              <label key={option.id} className={`${ROW} ${chosen ? ROW_ON : ROW_OFF} ${locked ? ROW_LOCKED : ROW_OPEN}`}>
                {revealed && result && (
                  // Decoration: the share is written at the end of the row.
                  <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-indigo-200" style={{ width: `${Math.round(result.share * 100)}%` }} />
                )}
                <input
                  type="radio"
                  name={`${baseId}-answer`}
                  value={option.id}
                  checked={chosen}
                  aria-disabled={locked ? true : undefined}
                  // Locked, a press is cancelled, so the radio is never
                  // checked; a change that comes all the same (an arrow key)
                  // is not written, and the radio checked stays the answer.
                  onClick={locked ? (event) => event.preventDefault() : undefined}
                  onChange={() => {
                    if (!locked) polls.answer(poll.id, option.id);
                  }}
                  aria-labelledby={labelId}
                  aria-describedby={revealed && result ? resultId : undefined}
                  className="relative mt-0.5 size-4 shrink-0 accent-indigo-600 aria-disabled:cursor-not-allowed"
                />
                <span id={labelId} className={ANSWER_WORDS}>{option.label}</span>
                {revealed && result && (
                  <>
                    <span aria-hidden="true" className={ANSWER_COUNT} data-widest={widestCount}>
                      {t('polls.card.result', { count: result.count, share })}
                    </span>
                    <span id={resultId} className="sr-only">{tp('polls.optionResult', result.count, { share })}</span>
                  </>
                )}
                {chosen && <span className={TICK} aria-hidden="true">check</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
      {!revealed && <p className="mt-1.5 text-xs text-slate-600">{t('polls.card.hidden')}</p>}
      <p className="mt-1.5 text-xs text-slate-600">{tp('polls.answered', tally.answered, { total: polls.total })}</p>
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
