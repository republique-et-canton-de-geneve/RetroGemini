import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { CARD } from '../dashboardLook';
import type { Insights } from './insightsModel';
import { INSIGHTS_SECTION_TITLE, WORD_BAR, WORD_TRACK } from './insightsLook';

/**
 * What the team writes about: the most frequent words of the period's cards
 * as a ranked list, each with the number of cards that hold it. The bar
 * beside a word is decoration; the count is written next to it.
 */
const InsightsWords: React.FC<{ words: Insights['words'] }> = ({ words }) => {
  const { t, tp } = useTranslation();
  const top = words.list[0]?.cards ?? 0;

  return (
    <section className={`${CARD} p-4 sm:p-5`}>
      <h3 id="insights-words-title" className={INSIGHTS_SECTION_TITLE}>
        {t('insights.words.title')}
      </h3>
      <p className="mt-1 max-w-3xl text-sm text-slate-600">{t('insights.words.intro')}</p>
      {words.cards === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-600">{t('insights.words.empty')}</p>
      ) : (
        <>
          <p className="mt-1 text-xs font-medium text-slate-600">{tp('insights.words.cardsRead', words.cards)}</p>
          {words.list.length === 0 ? (
            <p className="mt-4 rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-600">{t('insights.words.noWord')}</p>
          ) : (
            <ol aria-label={t('insights.words.listLabel')} className="mt-4 grid gap-x-8 gap-y-2 sm:grid-cols-2">
              {words.list.map((entry, index) => (
                <li key={entry.word} className="flex items-start gap-3">
                  <span className="w-5 shrink-0 pt-0.5 text-right text-xs tabular-nums text-slate-600" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words text-sm font-semibold text-slate-900">{entry.word}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-600">{tp('insights.words.count', entry.cards)}</span>
                    </span>
                    <span className={`mt-1 ${WORD_TRACK}`} aria-hidden="true">
                      <span className={WORD_BAR} style={{ width: `${top > 0 ? (entry.cards / top) * 100 : 0}%` }} />
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
};

export default InsightsWords;
