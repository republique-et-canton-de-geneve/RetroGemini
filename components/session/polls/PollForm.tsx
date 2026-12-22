import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MessageKey } from '../../../i18n/translate';
import type { PollPreset } from '../../../types';
import { POLL_QUESTION_MAX_LENGTH } from '../../../utils/polls.js';
import { ERROR_NOTICE, FIELD, FIELD_LABEL, GHOST_BUTTON, PRIMARY_BUTTON } from '../../dashboard/dashboardLook';
import PollOptionFields from './PollOptionFields';
import { POLL_CHOICES, pollChoiceLabel } from './pollChoices';

/**
 * The form that asks a new poll (docs/agents/session-tools.md): a question,
 * then what it offers, every set of answers in view as a radio of its own,
 * options of one's own typed under theirs. Presentational: usePollsTool
 * checks and writes; `onCreate` answers with the message of what is wrong,
 * or null once the poll is written.
 */

interface Props {
  disabled: boolean;
  /** The question it opens with: a card's words, in card mode. */
  initialQuestion?: string;
  onCreate: (question: string, preset: PollPreset, options: string[]) => MessageKey | null;
  onCancel: () => void;
}

// A row of the list; two to a line once the form has the room for the
// longest (the dialog on a computer), its own row for one's own options.
const CHOICES = 'grid grid-cols-1 gap-x-2 rounded-lg border border-slate-300 bg-white p-1 @xl:grid-cols-2';
const CHOICE = 'flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-slate-900 has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-indigo-600';
const CHOICE_LIVE = 'cursor-pointer hover:bg-indigo-50';

const PollForm: React.FC<Props> = ({ disabled, initialQuestion = '', onCreate, onCancel }) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [question, setQuestion] = useState(initialQuestion);
  const [preset, setPreset] = useState<PollPreset>('yesNo');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [error, setError] = useState<MessageKey | null>(null);
  const questionRef = useRef<HTMLInputElement | null>(null);

  // Opened by "New poll": the question is where the typing starts.
  useEffect(() => {
    questionRef.current?.focus();
  }, []);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled) return;
    setError(onCreate(question, preset, options));
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 @sm:p-4" aria-labelledby={`${baseId}-title`} data-testid="poll-form">
      <h3 id={`${baseId}-title`} className="text-sm font-semibold text-slate-900">{t('polls.formTitle')}</h3>
      <div className="space-y-1.5">
        <label htmlFor={`${baseId}-question`} className={FIELD_LABEL}>{t('polls.question')}</label>
        <input
          id={`${baseId}-question`}
          ref={questionRef}
          type="text"
          value={question}
          maxLength={POLL_QUESTION_MAX_LENGTH}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder={t('polls.questionPlaceholder')}
          className={FIELD}
          disabled={disabled}
        />
      </div>
      <fieldset className="min-w-0">
        <legend className={`${FIELD_LABEL} mb-1.5`}>{t('polls.answers')}</legend>
        <div className={CHOICES}>
          {POLL_CHOICES.map((choice) => (
            <React.Fragment key={choice}>
              <label className={`${CHOICE} ${disabled ? '' : CHOICE_LIVE} ${choice === 'custom' ? 'col-span-full' : ''}`}>
                <input
                  type="radio"
                  name={`${baseId}-answers`}
                  value={choice}
                  checked={preset === choice}
                  onChange={() => setPreset(choice)}
                  className="shrink-0 accent-indigo-600"
                  disabled={disabled}
                />
                <span className="min-w-0 wrap-break-word">{t(pollChoiceLabel(choice))}</span>
              </label>
              {choice === 'custom' && (
                <div className="col-span-full">
                  {preset === 'custom' && (
                    <div className="px-2 pb-2">
                      <PollOptionFields values={options} onChange={setOptions} disabled={disabled} />
                    </div>
                  )}
                  <div className="my-1 border-t border-slate-200" aria-hidden="true" />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className={ERROR_NOTICE}>{t(error)}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${GHOST_BUTTON} px-3 py-2`} onClick={onCancel}>{t('polls.cancel')}</button>
        <button type="submit" className={`${PRIMARY_BUTTON} px-4 py-2`} disabled={disabled}>{t('polls.create')}</button>
      </div>
    </form>
  );
};

export default PollForm;
