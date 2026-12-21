import React, { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MessageKey } from '../../../i18n/translate';
import type { PollPreset } from '../../../types';
import {
  POLL_OPTIONS_MAX,
  POLL_OPTIONS_MIN,
  POLL_OPTION_MAX_LENGTH,
  POLL_PRESET_IDS,
  POLL_QUESTION_MAX_LENGTH
} from '../../../utils/polls.js';
import { DANGER_ICON_BUTTON, ERROR_NOTICE, FIELD, FIELD_LABEL, GHOST_BUTTON, LINK_BUTTON, PRIMARY_BUTTON } from '../../dashboard/dashboardLook';

/**
 * The form that asks a new poll (docs/agents/session-tools.md): a question,
 * then a preset scale or options of one's own. Presentational: usePollsTool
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

const PollForm: React.FC<Props> = ({ disabled, initialQuestion = '', onCreate, onCancel }) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const [question, setQuestion] = useState(initialQuestion);
  const [preset, setPreset] = useState<PollPreset>('yesNo');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [error, setError] = useState<MessageKey | null>(null);
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);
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

  const addOption = () => {
    setOptions((current) => [...current, '']);
    // The new field takes the focus once drawn.
    requestAnimationFrame(() => optionRefs.current[options.length]?.focus());
  };

  const removeOption = (index: number) => {
    setOptions((current) => current.filter((_, at) => at !== index));
    requestAnimationFrame(() => optionRefs.current[Math.max(0, index - 1)]?.focus());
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
      <div className="space-y-1.5">
        <label htmlFor={`${baseId}-preset`} className={FIELD_LABEL}>{t('polls.answers')}</label>
        <select
          id={`${baseId}-preset`}
          value={preset}
          onChange={(event) => setPreset(event.target.value as PollPreset)}
          className={FIELD}
          disabled={disabled}
        >
          {(POLL_PRESET_IDS as PollPreset[]).map((id) => (
            <option key={id} value={id}>{t(`polls.preset.${id}` as MessageKey)}</option>
          ))}
        </select>
      </div>
      {preset === 'custom' && (
        <div className="space-y-2" data-testid="poll-custom-options">
          {options.map((value, index) => {
            const number = index + 1;
            return (
              <div key={index} className="flex items-end gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <label htmlFor={`${baseId}-option-${index}`} className={FIELD_LABEL}>{t('polls.customOption', { number })}</label>
                  <input
                    id={`${baseId}-option-${index}`}
                    ref={(node) => { optionRefs.current[index] = node; }}
                    type="text"
                    value={value}
                    maxLength={POLL_OPTION_MAX_LENGTH}
                    onChange={(event) => setOptions((current) => current.map((entry, at) => (at === index ? event.target.value : entry)))}
                    className={FIELD}
                    disabled={disabled}
                  />
                </div>
                {options.length > POLL_OPTIONS_MIN && (
                  <button
                    type="button"
                    className={DANGER_ICON_BUTTON}
                    onClick={() => removeOption(index)}
                    aria-label={t('polls.removeOption', { number })}
                    title={t('polls.removeOption', { number })}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">close</span>
                  </button>
                )}
              </div>
            );
          })}
          {options.length < POLL_OPTIONS_MAX && (
            <button type="button" className={LINK_BUTTON} onClick={addOption}>
              <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">add</span>
              {t('polls.addOption')}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className={ERROR_NOTICE}>{t(error)}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${GHOST_BUTTON} px-3 py-2`} onClick={onCancel}>{t('polls.cancel')}</button>
        <button type="submit" className={`${PRIMARY_BUTTON} px-4 py-2`} disabled={disabled}>{t('polls.create')}</button>
      </div>
    </form>
  );
};

export default PollForm;
