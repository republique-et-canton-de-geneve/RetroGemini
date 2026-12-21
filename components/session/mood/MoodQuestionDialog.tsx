import React, { useId, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import ModalDialog from '../../common/ModalDialog';
import { DIALOG_OVERLAY, DIALOG_PANEL, DIALOG_TITLE, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../../dashboard/dashboardLook';
import { MOOD_QUESTION_IDS, type MoodQuestionId } from '../../../utils/moodQuestions.js';
import { MOOD_CATALOG } from './moodCatalog';

/**
 * The facilitator's choice of the opening question (docs/agents/mood.md):
 * the six questions, each with its wording, the one asked now chosen. When
 * people have already answered, it says so before anything changes: their
 * answers stay with the question they answered, and come back if the
 * facilitator returns to it, but nobody counts them for the new one.
 *
 * Native radios, so the arrows move through the list as everywhere else; each
 * is named by the question's name and described by its wording.
 */

interface Props {
  current: MoodQuestionId;
  /** How many people still in the session answered the question asked now. */
  answeredCount: number;
  onCancel: () => void;
  onChoose: (question: MoodQuestionId) => void;
}

const MoodQuestionDialog: React.FC<Props> = ({ current, answeredCount, onCancel, onChoose }) => {
  const { t, tp } = useTranslation();
  const [chosen, setChosen] = useState<MoodQuestionId>(current);
  const base = useId().replace(/:/g, '');
  const titleId = `${base}-title`;

  return (
    <ModalDialog
      labelledBy={titleId}
      onClose={onCancel}
      overlayClassName={DIALOG_OVERLAY}
      panelClassName={`${DIALOG_PANEL} p-6 sm:p-8 max-w-lg max-h-[90vh] overflow-y-auto`}
    >
      <h2 id={titleId} className={`${DIALOG_TITLE} mb-2`}>{t('mood.change.title')}</h2>
      {answeredCount > 0 && <p className="text-sm text-slate-700 mb-2">{tp('mood.change.answered', answeredCount)}</p>}
      <div role="radiogroup" aria-labelledby={titleId} className="mt-4 space-y-2">
        {MOOD_QUESTION_IDS.map((id) => {
          const copy = MOOD_CATALOG[id];
          const on = chosen === id;
          return (
            <label
              key={id}
              className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition ${
                on ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200 bg-white hover:border-slate-400'
              }`}
            >
              <input
                type="radio"
                name={`${base}-question`}
                value={id}
                checked={on}
                onChange={() => setChosen(id)}
                aria-labelledby={`${base}-${id}-name`}
                aria-describedby={`${base}-${id}-text`}
                className="mt-1 accent-indigo-600"
              />
              <span className="min-w-0">
                <span id={`${base}-${id}-name`} className="block font-semibold text-slate-900">{t(copy.name)}</span>
                <span id={`${base}-${id}-text`} className="block text-sm text-slate-600">{t(copy.text)}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="mt-6 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        <button type="button" className={`${SECONDARY_BUTTON} px-4 py-2`} onClick={onCancel}>
          {t('mood.change.cancel')}
        </button>
        <button type="button" className={`${PRIMARY_BUTTON} px-4 py-2`} onClick={() => onChoose(chosen)}>
          {t('mood.change.confirm')}
        </button>
      </div>
    </ModalDialog>
  );
};

export default MoodQuestionDialog;
