import React, { useMemo, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MessageKey } from '../../../i18n/translate';
import type { Team } from '../../../types';
import { EMPTY_STATE, SECTION_LABEL, SEGMENT_OFF, SEGMENT_ON, SEGMENTED } from '../dashboardLook';
import InsightsFigures from './InsightsFigures';
import InsightsTrends from './InsightsTrends';
import InsightsWords from './InsightsWords';
import { computeInsights } from './insightsModel';
import { formatMonth } from './insightsFormat';
import { DEFAULT_INSIGHTS_PERIOD, INSIGHTS_PERIODS, type InsightsPeriod } from './insightsPeriod';

const PERIOD_LABELS: Record<InsightsPeriod, MessageKey> = {
  '3m': 'insights.period.3m',
  '6m': 'insights.period.6m',
  '12m': 'insights.period.12m',
  all: 'insights.period.all'
};

/**
 * The Insights tab of the team dashboard: the key figures, trends and words
 * of a period, read from the team record the dashboard already holds
 * (`computeInsights`), with no route and no stored field of its own. The
 * period chosen is kept while the tab stays open.
 */
const InsightsTab: React.FC<{ team: Team }> = ({ team }) => {
  const { t, locale } = useTranslation();
  const [period, setPeriod] = useState<InsightsPeriod>(DEFAULT_INSIGHTS_PERIOD);
  const insights = useMemo(() => computeInsights(team, period, new Date()), [team, period]);

  return (
    <section aria-labelledby="insights-title" className="space-y-6 text-slate-900" data-testid="insights-tab">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="insights-title" className="text-lg font-bold tracking-tight text-slate-900">
            {t('insights.title')}
          </h2>
          {insights.teamHasData && (
            <p className="mt-0.5 text-sm text-slate-600">
              {insights.since == null
                ? t('insights.range.all')
                : t('insights.range.since', { month: formatMonth(insights.since, locale) })}
            </p>
          )}
        </div>
        {insights.teamHasData && (
          <div className="flex flex-wrap items-center gap-3">
            <span id="insights-period-label" className={SECTION_LABEL}>
              {t('insights.period.label')}
            </span>
            <div role="group" aria-labelledby="insights-period-label" className={`${SEGMENTED} max-w-full flex-wrap`}>
              {INSIGHTS_PERIODS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={period === option}
                  onClick={() => setPeriod(option)}
                  className={period === option ? SEGMENT_ON : SEGMENT_OFF}
                >
                  {t(PERIOD_LABELS[option])}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {!insights.teamHasData ? (
        <div className={EMPTY_STATE}>{t('insights.empty.team')}</div>
      ) : !insights.periodHasData ? (
        <div className={EMPTY_STATE}>{t('insights.empty.period')}</div>
      ) : (
        <>
          <InsightsFigures insights={insights} />
          <InsightsTrends insights={insights} />
          <InsightsWords words={insights.words} />
        </>
      )}
    </section>
  );
};

export default InsightsTab;
