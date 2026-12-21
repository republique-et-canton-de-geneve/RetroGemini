import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';

/**
 * "Must cast all votes" (utils/voteOptions.ts): the facilitator's box in the
 * guided Vote bar's settings, and the words that say why "I'm Finished" waits
 * while it is on. The words are visible, beside the button, and the button
 * names them as its description (`aria-describedby`): a button that only
 * looked off would say nothing to a keyboard or a screen reader.
 */

export const MUST_CAST_ALL_HINT_ID = 'must-cast-all-votes-hint';

interface ToggleProps {
  checked: boolean;
  /** Reconnecting: the change would be dropped. */
  disabled: boolean;
  onChange: (checked: boolean) => void;
}

export const MustCastAllVotesToggle: React.FC<ToggleProps> = ({ checked, disabled, onChange }) => {
  const { t } = useTranslation();
  return (
    <label className="flex items-center gap-1.5 cursor-pointer">
      <input
        type="checkbox"
        className="w-4 h-4 accent-indigo-600"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="whitespace-nowrap">{t('boardOptions.mustCastAll.label')}</span>
    </label>
  );
};

/** Why "I'm Finished" waits: the votes still to place, in words. */
export const MustCastAllVotesHint: React.FC<{ count: number }> = ({ count }) => {
  const { tp } = useTranslation();
  return (
    <span id={MUST_CAST_ALL_HINT_ID} className="text-sm font-medium text-slate-700">
      {tp('boardOptions.mustCastAll.hint', count)}
    </span>
  );
};
