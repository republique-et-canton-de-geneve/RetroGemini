import React, { useEffect, useRef } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { PollPreset } from '../../../types';
import { POLL_CHOICES, pollChoiceLabel } from '../polls/pollChoices';
import { moveInList } from './listKeys';

/**
 * The answers a new card's poll can offer (CardComposer), as TeamRetro lists
 * them: options of one's own first, then the ready-made scales, each a row
 * that one press chooses.
 */

const ROW = 'block w-full rounded-lg px-2 py-1.5 text-left text-sm font-medium text-slate-900 wrap-break-word hover:bg-indigo-50 hover:text-indigo-800 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600';

interface Props {
  id: string;
  onChoose: (preset: PollPreset) => void;
}

const PollPicker: React.FC<Props> = ({ id, onChoose }) => {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement | null>(null);

  // Opened, the list takes the keyboard: it is what the press asked for.
  useEffect(() => {
    listRef.current?.querySelector('button')?.focus();
  }, []);

  return (
    <div ref={listRef} id={id} role="group" aria-label={t('polls.answers')} className="mt-2 border-t border-slate-200 pt-2">
      {POLL_CHOICES.map((preset) => (
        <React.Fragment key={preset}>
          <button type="button" className={ROW} onClick={() => onChoose(preset)} onKeyDown={(event) => moveInList(event, listRef.current)}>
            {t(pollChoiceLabel(preset))}
          </button>
          {preset === 'custom' && <div className="my-1 border-t border-slate-200" aria-hidden="true" />}
        </React.Fragment>
      ))}
    </div>
  );
};

export default PollPicker;
