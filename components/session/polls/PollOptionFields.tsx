import React, { useId, useRef } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { POLL_OPTIONS_MAX, POLL_OPTIONS_MIN, POLL_OPTION_MAX_LENGTH } from '../../../utils/polls.js';
import { DANGER_ICON_BUTTON, FIELD, FIELD_LABEL, LINK_BUTTON } from '../../dashboard/dashboardLook';

/**
 * The options of a poll of one's own, typed one field each: two to ten. The
 * new poll's form (PollForm) and a new card's poll (CardComposer) hold them;
 * usePollsTool checks them.
 */

interface Props {
  values: string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
  /** Enter in a field, where no form around them takes it. */
  onEnter?: () => void;
}

const PollOptionFields: React.FC<Props> = ({ values, onChange, disabled, onEnter }) => {
  const { t } = useTranslation();
  const baseId = useId().replace(/:/g, '');
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);

  const addOption = () => {
    onChange([...values, '']);
    // The new field takes the focus once drawn.
    requestAnimationFrame(() => optionRefs.current[values.length]?.focus());
  };

  const removeOption = (index: number) => {
    onChange(values.filter((_, at) => at !== index));
    requestAnimationFrame(() => optionRefs.current[Math.max(0, index - 1)]?.focus());
  };

  return (
    <div className="space-y-2" data-testid="poll-custom-options">
      {values.map((value, index) => {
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
                onChange={(event) => onChange(values.map((entry, at) => (at === index ? event.target.value : entry)))}
                onKeyDown={onEnter && ((event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  if (!event.repeat) onEnter();
                })}
                className={FIELD}
                disabled={disabled}
              />
            </div>
            {values.length > POLL_OPTIONS_MIN && (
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
      {values.length < POLL_OPTIONS_MAX && (
        <button type="button" className={LINK_BUTTON} onClick={addOption}>
          <span className="material-symbols-outlined text-lg! leading-none" aria-hidden="true">add</span>
          {t('polls.addOption')}
        </button>
      )}
    </div>
  );
};

export default PollOptionFields;
