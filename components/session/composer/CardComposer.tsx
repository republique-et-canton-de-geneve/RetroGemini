import React, { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { noticeText } from '../../../i18n/notice';
import type { KudosKind, PollPreset } from '../../../types';
import { motionAllowed } from '../../common/motion/effects';
import { usePopoverEscape } from '../../common/usePopoverEscape';
import { CHIP, ERROR_NOTICE } from '../../dashboard/dashboardLook';
import KudosBubble from '../kudos/KudosBubble';
import type { KudosPerson } from '../kudos/kudosRecipients';
import PollOptionFields from '../polls/PollOptionFields';
import type { CardExtra, Refusal } from '../tools/cardExtras';
import { SessionToolsContext } from '../tools/sessionToolsContext';
import KudosPicker from './KudosPicker';
import PollPicker from './PollPicker';

/**
 * The field a column's cards are written in (docs/agents/session-tools.md,
 * *Written with the card*), in Brainstorm and on the open board: an idea, and,
 * as TeamRetro does it, a poll or kudos chosen right there. "Poll" and "Kudos"
 * under the field each open a list in the column, under them, never over the
 * board; one press in it chooses, and the words typed in the same field are
 * then the poll's question or the kudos' message. ✓ or Enter adds the card and
 * what it carries, in one write; ✕ takes the poll or the kudos off and keeps
 * the words.
 *
 * What was chosen is this browser's until the card is added. The field is
 * filled by its typist, never by React, and stays the same element whatever is
 * chosen around it, so neither its words nor its focus are ever lost. A list
 * closes with its button, Escape, a choice or the card added, never by a press
 * elsewhere: closed under a press, it moved the board away from it.
 */

/** What became of a card handed to the board: not added, and why when there is something to say. */
export interface CardAdded {
  added: boolean;
  refusal?: Refusal;
}

interface Props {
  colId: string;
  /** Connected and admitted: nothing is written otherwise. */
  isLive: boolean;
  /** What the empty field says while an idea is written, or while the session is not live. */
  placeholder: string;
  /** A person's face, drawn beside their name in the list of people. */
  faceOf: (person: KudosPerson) => React.ReactNode;
  /** The field is typed in, or focused: the room is told who is writing. */
  onTyping: (field: HTMLTextAreaElement) => void;
  onLeave: () => void;
  onAdd: (words: string, extra: CardExtra | null) => CardAdded;
}

// The two tools: an icon and its word, 28px high as the button that adds.
const TOOL = 'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';
const TOOL_OPEN = 'bg-indigo-50';
const ROUND = 'w-7 h-7 shrink-0 rounded-full flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600';
const ADD_IDEA = 'bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-indigo-50 disabled:hover:text-indigo-700';
const ADD_EXTRA = 'bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-indigo-600';
const DISCARD = 'text-slate-600 hover:bg-slate-100 hover:text-slate-900';

const WORDS = {
  poll: { placeholder: 'polls.card.askPlaceholder', add: 'polls.card.add', discard: 'polls.card.discard' },
  kudos: { placeholder: 'kudos.card.messagePlaceholder', add: 'kudos.card.add', discard: 'kudos.card.discard' }
} as const;

const CardComposer: React.FC<Props> = ({ colId, isLive, placeholder, faceOf, onTyping, onLeave, onAdd }) => {
  const { t, language } = useTranslation();
  const tools = useContext(SessionToolsContext)?.cardComposer;
  const baseId = useId().replace(/:/g, '');
  const [panel, setPanel] = useState<CardExtra['kind'] | null>(null);
  const [extra, setExtra] = useState<CardExtra | null>(null);
  // Numbered, so the same reason given again is said again.
  const [refusal, setRefusal] = useState<{ notice: Refusal; id: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement | null>(null);
  const toolRefs = useRef<Partial<Record<CardExtra['kind'], HTMLButtonElement | null>>>({});
  // Where the keyboard goes once what was pressed is gone: moved in the
  // commit that takes it away, so it never falls to the page in between.
  const focusNextRef = useRef<(() => HTMLElement | null | undefined) | null>(null);
  useLayoutEffect(() => {
    const next = focusNextRef.current;
    focusNextRef.current = null;
    next?.()?.focus();
  }, [panel, extra]);

  // Opened low in the window, or on a phone, a list lay below the screen: it is
  // brought into view with the field it opened from (from its top, when the two
  // are taller than the board). After the list's own effect, whose focus moves
  // the board too.
  useEffect(() => {
    if (panel) rootRef.current?.scrollIntoView?.({ behavior: motionAllowed() ? 'smooth' : 'auto', block: 'nearest', inline: 'nearest' });
  }, [panel]);

  // Offline, or kudos turned off, an open list closes for good: drawn again
  // once the session is back, it took the focus from the field being typed in.
  // The keyboard that was in it goes to the field, never to the page.
  const recipients = tools?.recipients ?? null;
  const [closedAlone, setClosedAlone] = useState(0);
  if (panel && (!isLive || (panel === 'kudos' && !recipients))) {
    setPanel(null);
    setClosedAlone(closedAlone + 1);
  }
  useLayoutEffect(() => {
    if (closedAlone > 0 && document.activeElement === document.body) fieldRef.current?.focus();
  }, [closedAlone]);

  const closePanel = () => {
    const opener = panel;
    focusNextRef.current = () => (opener ? toolRefs.current[opener] : null);
    setPanel(null);
  };
  usePopoverEscape(panel ? closePanel : undefined, rootRef);

  const change = (next: CardExtra | null) => {
    setExtra(next);
    setRefusal(null);
  };
  const choose = (next: CardExtra, focus?: () => HTMLElement | null | undefined) => {
    focusNextRef.current = focus ?? (() => fieldRef.current);
    setPanel(null);
    change(next);
  };
  const choosePoll = (preset: PollPreset) => {
    const asked = !!fieldRef.current?.value.trim();
    // Options of one's own are typed next, once the question is.
    choose(
      { kind: 'poll', preset, options: preset === 'custom' ? ['', ''] : [] },
      preset === 'custom' && asked ? () => rootRef.current?.querySelector<HTMLInputElement>('input[type="text"]') : undefined
    );
  };
  const chooseKudos = (kudos: KudosKind, toId: string) => choose({ kind: 'kudos', kudos, toId });

  const add = () => {
    const field = fieldRef.current;
    if (!field) return;
    const words = field.value.trim();
    if (!words && !extra) return;
    const { added, refusal: notice } = onAdd(words, extra);
    if (added) {
      field.value = '';
      setPanel(null);
      change(null);
    } else if (notice) {
      setRefusal((previous) => ({ notice, id: (previous?.id ?? 0) + 1 }));
    }
    // Ready for the next card, or for the question that is missing.
    if (added || !words) field.focus();
  };

  const kind = extra?.kind;
  const hintId = `${baseId}-hint`;
  const panelId = `${baseId}-panel`;
  const toolButton = (tool: CardExtra['kind'], label: string, icon: string) => (
    <button
      ref={(element) => { toolRefs.current[tool] = element; }}
      type="button"
      disabled={!isLive}
      aria-expanded={panel === tool}
      aria-controls={panel === tool ? panelId : undefined}
      className={`${TOOL} ${panel === tool ? TOOL_OPEN : ''}`}
      onClick={() => setPanel(panel === tool ? null : tool)}
    >
      <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">{icon}</span>
      {label}
    </button>
  );

  return (
    // The field's outline is its only edge: slate-400 reaches 3:1 on white
    // (1.4.11). The focus is the brand's ring, whatever the column's hue.
    <div
      ref={rootRef}
      data-card-composer={colId}
      className="col-span-full bg-white px-3 pt-2.5 pb-2 rounded-xl border border-slate-400 focus-within:border-indigo-600 focus-within:ring-4 focus-within:ring-indigo-600/15 transition-[border-color,box-shadow]"
    >
      <KudosBubble kudos={extra?.kind === 'kudos' && tools ? { kind: extra.kudos, recipient: tools.nameOf(extra.toId) } : null}>
        <textarea
          ref={fieldRef}
          placeholder={kind && isLive ? t(WORDS[kind].placeholder) : placeholder}
          disabled={!isLive}
          aria-describedby={hintId}
          // In a kudos' bubble, no room of a line of text under it: the
          // recipient follows, as on the card.
          className={`${kind === 'kudos' ? 'block ' : ''}w-full text-sm resize-none outline-hidden bg-transparent text-slate-900 placeholder:text-slate-500 auto-textarea disabled:opacity-60 disabled:cursor-not-allowed`}
          data-brainstorm-input={colId}
          rows={1}
          onInput={(event) => {
            onTyping(event.currentTarget);
            if (refusal) setRefusal(null);
          }}
          onFocus={(event) => onTyping(event.currentTarget)}
          onBlur={onLeave}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            // Held down since it chose from a list, it adds nothing by itself.
            if (!event.repeat) add();
          }}
        />
      </KudosBubble>

      {extra?.kind === 'poll' && tools && (
        // Titled as the card will title it (CardPolls).
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
          <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-700">
            <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">how_to_vote</span>
            {t('polls.card.title')}
          </p>
          {extra.preset === 'custom' ? (
            <PollOptionFields values={extra.options} onChange={(options) => change({ ...extra, options })} disabled={!isLive} onEnter={add} />
          ) : (
            <ul aria-label={t('polls.answers')} className="flex flex-wrap gap-1">
              {tools.pollAnswers(extra.preset).map((answer) => (
                <li key={answer} lang={tools.contentLanguage === language ? undefined : tools.contentLanguage} className={`${CHIP} border border-slate-300 bg-white text-slate-700`}>
                  {answer}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {refusal && <p key={refusal.id} role="alert" className={`mt-2 ${ERROR_NOTICE}`}>{noticeText(refusal.notice, t)}</p>}

      <div className="mt-1 flex items-center gap-1">
        {tools && !extra && (
          // Their icons under the first letter typed.
          <div className="-ml-1.5 flex shrink-0 items-center gap-1">
            {toolButton('poll', t('polls.cardTab'), 'how_to_vote')}
            {recipients && toolButton('kudos', t('kudos.tab'), 'celebration')}
          </div>
        )}
        {/* Whole or not at all: in a narrow column the words go to a second
            line, which this box, one line high, does not show. They describe
            the field all the same. */}
        <span className="flex h-4 min-w-0 flex-1 flex-wrap content-start justify-end overflow-hidden text-xs leading-4 text-slate-500 select-none">
          <span className="h-4 w-0" aria-hidden="true" />
          <span id={hintId} className="whitespace-nowrap">{t('session.column.pressEnterToAdd')}</span>
        </span>
        {kind && (
          <button
            type="button"
            className={`${ROUND} ${DISCARD}`}
            aria-label={t(WORDS[kind].discard)}
            title={t(WORDS[kind].discard)}
            onClick={() => {
              focusNextRef.current = () => fieldRef.current;
              change(null);
            }}
          >
            <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">close</span>
          </button>
        )}
        <button
          type="button"
          aria-label={kind ? t(WORDS[kind].add) : t('session.column.addIdea')}
          title={kind ? t(WORDS[kind].add) : undefined}
          disabled={!isLive}
          className={`${ROUND} ${kind ? ADD_EXTRA : ADD_IDEA}`}
          onClick={add}
        >
          <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">{kind ? 'check' : 'add'}</span>
        </button>
      </div>

      {panel === 'poll' && <PollPicker id={panelId} onChoose={choosePoll} />}
      {panel === 'kudos' && tools && recipients && (
        <KudosPicker id={panelId} recipients={recipients} refusalOf={tools.kudosRefusal} faceOf={faceOf} onChoose={chooseKudos} />
      )}
    </div>
  );
};

export default CardComposer;
