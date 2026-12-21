import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MoodQuestionCopy } from './moodCatalog';

/**
 * The five answers of the opening question (docs/agents/mood.md), worst to
 * best: an emoji and the words that name it. A screen reader hears the words
 * first, then the place on the scale ("Stormy, 1 of 5"), so what is read
 * starts with what is seen (WCAG 2.5.3); the emoji is decoration. The answer
 * given is a pressed button, in the brand's tint with a brand edge: never a
 * faded emoji, which no contrast can be measured on.
 *
 * A row of five tiles from `sm`; below it a list, one answer per line, whose
 * words never squeeze into a fifth of a phone (e2e/no-stray-scrollbars.spec.ts
 * measures that nothing goes past the screen's edge). `text-6xl` stays on each
 * button: the e2e flow finds the five answers by it.
 */

interface Props {
  copy: MoodQuestionCopy;
  /** The viewer's answer to this question, if any. */
  selected: number | undefined;
  /** The id of the question's text, which names the group. */
  labelledBy: string;
  onChoose: (score: number) => void;
}

const CHOSEN = 'bg-indigo-100 border-indigo-600 ring-4 ring-indigo-600/15';
const NOT_CHOSEN = 'bg-white border-slate-200 hover:border-slate-400 hover:shadow-md';

const MoodChoices: React.FC<Props> = ({ copy, selected, labelledBy, onChoose }) => {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className="flex max-sm:flex-col max-sm:w-full max-sm:max-w-xs sm:flex-wrap sm:justify-center gap-2 sm:gap-4 mb-12"
    >
      {copy.choices.map((choice, index) => {
        const score = index + 1;
        const label = t(choice.label);
        const chosen = selected === score;
        return (
          <button
            key={score}
            type="button"
            aria-pressed={chosen}
            aria-label={t('mood.choice.name', { label, position: score })}
            onClick={() => onChoose(score)}
            className={`text-6xl max-sm:text-3xl leading-none flex items-center sm:flex-col max-sm:gap-3 sm:gap-2 max-sm:w-full max-sm:px-3 max-sm:py-2 sm:w-24 sm:px-2 sm:py-3 rounded-2xl border transition ${
              chosen ? CHOSEN : NOT_CHOSEN
            }`}
          >
            <span aria-hidden="true">{choice.emoji}</span>
            <span className="text-sm font-semibold leading-tight text-slate-800 max-sm:text-left sm:text-center wrap-break-word hyphens-auto min-w-0">
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
};

export default MoodChoices;
