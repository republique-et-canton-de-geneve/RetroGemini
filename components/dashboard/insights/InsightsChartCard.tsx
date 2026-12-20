import React, { useId, useState } from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import { GHOST_BUTTON } from '../dashboardLook';
import InsightsTable, { type InsightsTableRow } from './InsightsTable';
import { CHART_CARD } from './insightsLook';

interface Props {
  title: string;
  /** What the axis measures, under the title. */
  scale: string;
  /** The chart's summary in words, or null when it has nothing to draw. */
  summary: string | null;
  /** Said in place of the chart when it has nothing to draw. */
  empty: string;
  notes?: (string | null | false)[];
  legend?: React.ReactNode;
  columns: string[];
  rows: InsightsTableRow[];
  /** Draws the chart, named by `label` and described by the summary. */
  children: (chart: { label: string; describedBy: string }) => React.ReactNode;
}

/**
 * The frame of every Insights chart, a group named by the chart's title. The
 * drawing is never the only carrier of its numbers: it is named and described
 * in words, and "Show as a table" opens the same numbers as a table, which the
 * keyboard reaches and a screen reader reads. The button is named by its
 * words and described by the chart's title, so five of them on one page are
 * told apart.
 */
const InsightsChartCard: React.FC<Props> = ({ title, scale, summary, empty, notes = [], legend, columns, rows, children }) => {
  const { t } = useTranslation();
  const [tableShown, setTableShown] = useState(false);
  const titleId = useId();
  const summaryId = useId();
  const tableId = useId();
  const hasData = rows.length > 0;

  return (
    <div role="group" aria-labelledby={titleId} className={CHART_CARD}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 id={titleId} className="font-semibold text-slate-900">
            {title}
          </h4>
          <p className="mt-0.5 text-xs text-slate-600">{scale}</p>
        </div>
        {hasData && (
          <button
            type="button"
            aria-expanded={tableShown}
            aria-controls={tableId}
            aria-describedby={titleId}
            onClick={() => setTableShown((shown) => !shown)}
            className={`${GHOST_BUTTON} px-2 py-1 text-xs`}
          >
            <span className="material-symbols-outlined text-base! leading-none" aria-hidden="true">
              table_view
            </span>
            {tableShown ? t('insights.chart.hideTable') : t('insights.chart.showTable')}
          </button>
        )}
      </div>
      {hasData ? (
        <>
          {legend}
          {children({ label: t('insights.chart.aria', { title }), describedBy: summaryId })}
          <p id={summaryId} className="mt-2 text-sm text-slate-700">
            {summary}
          </p>
        </>
      ) : (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-6 text-center text-sm text-slate-600">{empty}</p>
      )}
      {notes.filter(Boolean).map((note) => (
        <p key={note as string} className="mt-1 text-xs text-slate-600">
          {note}
        </p>
      ))}
      {hasData && (
        <div id={tableId} hidden={!tableShown}>
          <InsightsTable caption={title} columns={columns} rows={rows} />
        </div>
      )}
    </div>
  );
};

export default InsightsChartCard;
