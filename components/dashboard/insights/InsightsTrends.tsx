import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { MessageKey, PluralKey } from '../../../i18n/translate';
import InsightsBarChart from './InsightsBarChart';
import InsightsChartCard from './InsightsChartCard';
import InsightsLineChart from './InsightsLineChart';
import type { InsightsTableRow } from './InsightsTable';
import type { Insights, Trend, TrendPoint } from './insightsModel';
import { formatAverage, formatCount, formatDay, formatMonth, formatMonthLabel } from './insightsFormat';
import { BAR_LOOK, INSIGHTS_SECTION_TITLE, SERIES_LOOK } from './insightsLook';
import { countScale, IMPACT_SCALE, ROTI_SCALE, type ChartScale } from './insightsScale';
import { MOOD_CATALOG } from '../../session/mood/moodCatalog';

interface TrendSpec {
  id: string;
  trend: Trend;
  scale: ChartScale;
  title: MessageKey;
  titleParams?: Record<string, string>;
  scaleText: MessageKey;
  summary: PluralKey;
  empty: MessageKey;
  /** A count (participants) is written whole, a score with one decimal. */
  whole?: boolean;
  /** Whether the series mixes retrospectives and health checks. */
  bothKinds?: boolean;
  /** The table's value column, and its count column when the point carries a count. */
  valueColumn: MessageKey;
  countColumn?: MessageKey;
}

/** The legend of a chart with two series: each swatch draws its series' shape, not only its colour. */
const SessionLegend: React.FC = () => {
  const { t } = useTranslation();
  return (
    <ul aria-label={t('insights.chart.legend')} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
      <li className="flex items-center gap-1.5">
        <svg width="24" height="12" aria-hidden="true" className="shrink-0">
          <line x1="0" y1="6" x2="24" y2="6" className={SERIES_LOOK.retro.line} strokeWidth={2} />
          <circle cx="12" cy="6" r="4" className={SERIES_LOOK.retro.mark} strokeWidth={1.5} />
        </svg>
        {t('insights.series.retro')}
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="24" height="12" aria-hidden="true" className="shrink-0">
          <line x1="0" y1="6" x2="24" y2="6" className={SERIES_LOOK.healthCheck.line} strokeWidth={2} strokeDasharray="4 3" />
          <rect x="8" y="2" width="8" height="8" rx="1" className={SERIES_LOOK.healthCheck.mark} strokeWidth={1.5} />
        </svg>
        {t('insights.series.healthCheck')}
      </li>
    </ul>
  );
};

const ActionsLegend: React.FC = () => {
  const { t } = useTranslation();
  return (
    <ul aria-label={t('insights.chart.legend')} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
      <li className="flex items-center gap-1.5">
        <svg width="12" height="12" aria-hidden="true" className="shrink-0">
          <rect x="1" y="1" width="10" height="10" rx="2" className={BAR_LOOK.created} />
        </svg>
        {t('insights.series.created')}
      </li>
      <li className="flex items-center gap-1.5">
        <svg width="12" height="12" aria-hidden="true" className="shrink-0">
          <rect x="1" y="1" width="10" height="10" rx="2" className={BAR_LOOK.closed} strokeWidth={2} />
        </svg>
        {t('insights.series.closed')}
      </li>
    </ul>
  );
};

/** The trends of the period: one chart per measure, each with its table. */
const InsightsTrends: React.FC<{ insights: Insights }> = ({ insights }) => {
  const { t, tp, locale } = useTranslation();
  const { trends, months, closedWithoutDate, impactEnabled } = insights;

  const sessionName = (point: TrendPoint) => point.name.trim() || t('insights.table.untitled');
  const kindName = (point: TrendPoint) => (point.kind === 'retro' ? t('insights.table.retro') : t('insights.table.healthCheck'));

  const rotiSpec: TrendSpec = {
    id: 'roti',
    trend: trends.roti,
    scale: ROTI_SCALE,
    title: 'insights.chart.roti.title',
    scaleText: 'insights.chart.roti.scale',
    summary: 'insights.chart.roti.summary',
    empty: 'insights.chart.roti.empty',
    bothKinds: true,
    valueColumn: 'insights.table.roti',
    countColumn: 'insights.table.answers'
  };
  const moodSpec: TrendSpec = {
    id: 'mood',
    trend: trends.mood,
    scale: ROTI_SCALE,
    title: 'insights.chart.mood.title',
    scaleText: 'insights.chart.mood.scale',
    summary: 'insights.chart.mood.summary',
    empty: 'insights.chart.mood.empty',
    valueColumn: 'insights.table.mood',
    countColumn: 'insights.table.answers'
  };
  // Each other opening question a retrospective of the period asked (docs/agents/mood.md).
  const otherMoodSpecs: TrendSpec[] = trends.otherMoods.map(({ question, trend }) => ({
    id: `mood-${question}`,
    trend,
    scale: ROTI_SCALE,
    title: 'mood.insights.title',
    titleParams: { name: t(MOOD_CATALOG[question].name) },
    scaleText: 'mood.insights.scale',
    summary: 'insights.chart.mood.summary',
    empty: 'mood.insights.empty',
    valueColumn: 'mood.insights.value',
    countColumn: 'insights.table.answers'
  }));
  const participantsSpec: TrendSpec = {
    id: 'participants',
    trend: trends.participants,
    scale: countScale(Math.max(0, ...trends.participants.points.map((point) => point.value))),
    title: 'insights.chart.participants.title',
    scaleText: 'insights.chart.participants.scale',
    summary: 'insights.chart.participants.summary',
    empty: 'insights.chart.participants.empty',
    whole: true,
    bothKinds: true,
    valueColumn: 'insights.table.participants'
  };
  const impactSpec: TrendSpec = {
    id: 'impact',
    trend: trends.impact,
    scale: IMPACT_SCALE,
    title: 'insights.chart.impact.title',
    scaleText: 'insights.chart.impact.scale',
    summary: 'insights.chart.impact.summary',
    empty: 'insights.chart.impact.empty',
    valueColumn: 'insights.table.impact',
    countColumn: 'insights.table.ratedActions'
  };

  const renderTrend = ({ id, trend, scale, title, titleParams, scaleText, summary, empty, whole, bothKinds, valueColumn, countColumn }: TrendSpec) => {
    const format = (value: number) => (whole ? formatCount(value, locale) : formatAverage(value, locale));
    const columns = [
      t('insights.table.session'),
      t('insights.table.date'),
      ...(bothKinds ? [t('insights.table.type')] : []),
      t(valueColumn),
      ...(countColumn ? [t(countColumn)] : [])
    ];
    const rows: InsightsTableRow[] = trend.points.map((point, index) => ({
      key: `${point.kind}-${point.sessionId}-${index}`,
      cells: [
        sessionName(point),
        formatDay(point.at, locale),
        ...(bothKinds ? [kindName(point)] : []),
        format(point.value),
        ...(countColumn ? [formatCount(point.count ?? 0, locale)] : [])
      ]
    }));
    const shownKinds = new Set(trend.points.map((point) => point.kind));
    const summaryText =
      trend.average == null ? null : tp(summary, trend.points.length, { average: formatAverage(trend.average, locale) });
    return (
      <InsightsChartCard
        key={id}
        title={t(title, titleParams)}
        scale={t(scaleText)}
        summary={summaryText}
        empty={t(empty)}
        notes={[trend.points.length === 1 && t('insights.chart.single')]}
        legend={shownKinds.size > 1 ? <SessionLegend /> : undefined}
        columns={columns}
        rows={rows}
      >
        {({ label, describedBy }) => (
          <InsightsLineChart
            points={trend.points}
            scale={scale}
            label={label}
            describedBy={describedBy}
            formatTick={(value) => formatCount(value, locale)}
            describePoint={(point) =>
              t('insights.chart.point', { name: sessionName(point), date: formatDay(point.at, locale), value: format(point.value) })
            }
            formatDate={(at) => formatDay(at, locale)}
          />
        )}
      </InsightsChartCard>
    );
  };

  const createdTotal = months.reduce((sum, month) => sum + month.created, 0);
  const closedTotal = months.reduce((sum, month) => sum + month.closed, 0);
  const monthRows: InsightsTableRow[] =
    createdTotal + closedTotal === 0
      ? []
      : months.map((month) => ({
          key: String(month.start),
          cells: [formatMonth(month.start, locale), formatCount(month.created, locale), formatCount(month.closed, locale)]
        }));

  return (
    <section>
      <h3 id="insights-trends-title" className={`${INSIGHTS_SECTION_TITLE} mb-3`}>
        {t('insights.trends.title')}
      </h3>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[rotiSpec, moodSpec, ...otherMoodSpecs, participantsSpec].map(renderTrend)}
        <InsightsChartCard
          title={t('insights.chart.actions.title')}
          scale={t('insights.chart.actions.scale')}
          summary={t('insights.chart.actions.summary', { created: formatCount(createdTotal, locale), closed: formatCount(closedTotal, locale) })}
          empty={t('insights.chart.actions.empty')}
          notes={[closedWithoutDate > 0 && tp('insights.chart.actions.withoutDate', closedWithoutDate)]}
          legend={<ActionsLegend />}
          columns={[t('insights.table.month'), t('insights.table.created'), t('insights.table.closed')]}
          rows={monthRows}
        >
          {({ label, describedBy }) => (
            <InsightsBarChart
              months={months}
              label={label}
              describedBy={describedBy}
              formatTick={(value) => formatCount(value, locale)}
              formatMonthLabel={(start, withYear) => formatMonthLabel(start, locale, withYear)}
              describeMonth={(month) =>
                t('insights.chart.month', {
                  month: formatMonth(month.start, locale),
                  created: formatCount(month.created, locale),
                  closed: formatCount(month.closed, locale)
                })
              }
            />
          )}
        </InsightsChartCard>
        {impactEnabled && renderTrend(impactSpec)}
      </div>
    </section>
  );
};

export default InsightsTrends;
