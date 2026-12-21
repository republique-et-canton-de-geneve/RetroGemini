import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MoodQuestionCopy } from './moodCatalog';

/**
 * The opening question's results once the facilitator reveals them
 * (docs/agents/mood.md): how many gave each answer, worst to best, one row
 * per answer. A screen reader hears each row as one sentence ("Exhausted:
 * 2 answers"); the eye reads the emoji, the words and the count on one line
 * and a bar under them. Each bar is its answer's share of the answers given,
 * on a track as wide as the card, so the bars compare and a single answer is
 * not drawn as a whole one. Rows rather than columns: under five columns the
 * words had a fifth of a phone (e2e/mood.spec.ts measures them at 320px).
 * `bar-anim` is the bars' motion-gated growth (index.css).
 */

interface Props {
  copy: MoodQuestionCopy;
  /** The answers of the people still in the session. */
  scores: number[];
  participantsCount: number;
}

const MoodResults: React.FC<Props> = ({ copy, scores, participantsCount }) => {
  const { t, tp } = useTranslation();
  const histogram = [1, 2, 3, 4, 5].map((score) => scores.filter((answer) => answer === score).length);
  const answered = Math.max(scores.length, 1);

  return (
    <div className="w-full max-w-lg bg-white p-6 rounded-2xl shadow-xs border border-slate-200">
      <ul aria-label={t('mood.results.label')} className="space-y-3">
        {histogram.map((count, index) => {
          const choice = copy.choices[index];
          const label = t(choice.label);
          return (
            <li key={choice.label}>
              <span className="sr-only">{tp('mood.results.column', count, { label })}</span>
              <div className="flex items-center gap-2" aria-hidden="true">
                <span className="text-xl leading-none">{choice.emoji}</span>
                <span className="flex-1 min-w-0 text-sm font-medium leading-tight text-slate-700 wrap-break-word hyphens-auto">
                  {label}
                </span>
                <span className="font-mono font-semibold tabular-nums text-indigo-700">{count}</span>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
                {count > 0 && (
                  <div className="h-full rounded-full bg-indigo-600 bar-anim" style={{ width: `${(count / answered) * 100}%` }} />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="text-center mt-4 text-slate-600 font-semibold tabular-nums">
        {t('phases.welcome.participantsVoted', { voted: scores.length, total: participantsCount })}
      </div>
    </div>
  );
};

export default MoodResults;
