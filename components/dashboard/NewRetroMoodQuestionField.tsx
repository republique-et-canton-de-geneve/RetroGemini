import React from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { MOOD_QUESTION_IDS, type MoodQuestionId } from '../../utils/moodQuestions.js';
import { MOOD_CATALOG } from '../session/mood/moodCatalog';
import { FIELD_BOX } from './dashboardLook';

/**
 * "Opening question" among the new retrospective's settings
 * (docs/agents/mood.md): the question its Welcome step asks, which the
 * facilitator can still change there until the results are revealed. One row
 * of the dialog's settings panel, drawn like the rows beside it.
 */

interface Props {
  id: string;
  value: MoodQuestionId;
  onChange: (question: MoodQuestionId) => void;
}

const NewRetroMoodQuestionField: React.FC<Props> = ({ id, value, onChange }) => {
  const { t } = useTranslation();
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-slate-900">{t('mood.picker.label')}</label>
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value as MoodQuestionId)}
          aria-describedby={`${id}-hint`}
          className={`${FIELD_BOX} text-sm max-sm:w-full`}
        >
          {MOOD_QUESTION_IDS.map((question) => (
            <option key={question} value={question}>{t(MOOD_CATALOG[question].name)}</option>
          ))}
        </select>
      </div>
      <p id={`${id}-hint`} className="text-xs text-slate-600 mt-1.5">{t('mood.picker.hint')}</p>
    </div>
  );
};

export default NewRetroMoodQuestionField;
