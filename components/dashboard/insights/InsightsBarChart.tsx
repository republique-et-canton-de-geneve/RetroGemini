import React from 'react';
import type { MonthCount } from './insightsActions';
import { barWidth, countScale, labelStride, topRoundedBar } from './insightsScale';
import { AXIS_LINE, AXIS_TEXT, BAR_LOOK, GRID_LINE } from './insightsLook';
import { useElementWidth } from './useElementWidth';

interface Props {
  months: MonthCount[];
  label: string;
  describedBy: string;
  formatTick: (value: number) => string;
  formatMonthLabel: (start: number, withYear: boolean) => string;
  /** A month's tooltip: its name and both counts. */
  describeMonth: (month: MonthCount) => string;
}

const HEIGHT = 184;
const MARGIN = { top: 12, right: 12, bottom: 28, left: 32 };
const FALLBACK_WIDTH = 480;
/** A closed bar narrower than this is drawn solid: its 2px outline would fill it. */
const OUTLINE_MIN_WIDTH = 6;
const MIN_BAR_HEIGHT = 3;

/**
 * Two bars a month: the actions created (solid, left) and closed (outlined,
 * right), 2px apart, their tops rounded and their feet on the baseline. A
 * month with neither shows no bar; the table says zero.
 */
const InsightsBarChart: React.FC<Props> = ({ months, label, describedBy, formatTick, formatMonthLabel, describeMonth }) => {
  const [ref, width] = useElementWidth<HTMLDivElement>(FALLBACK_WIDTH);
  const plotWidth = Math.max(1, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const baseline = MARGIN.top + plotHeight;
  const scale = countScale(Math.max(0, ...months.map((month) => Math.max(month.created, month.closed))));
  const y = (value: number) => baseline - (value / scale.max) * plotHeight;
  /** The top of a bar: a count of one stays visible on a tall axis. */
  const barTop = (value: number) => Math.min(y(value), baseline - MIN_BAR_HEIGHT);
  const slotWidth = plotWidth / Math.max(1, months.length);
  const bar = barWidth(slotWidth);
  const stride = labelStride(months.length, plotWidth);

  return (
    <div ref={ref} className="mt-3 min-w-0">
      <svg
        role="img"
        aria-label={label}
        aria-describedby={describedBy}
        width="100%"
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="block overflow-visible"
      >
        {scale.ticks.map((tick) => (
          <g key={tick}>
            {tick > 0 && (
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className={GRID_LINE} strokeWidth={1} />
            )}
            <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className={AXIS_TEXT}>
              {formatTick(tick)}
            </text>
          </g>
        ))}
        {months.map((month, index) => {
          const center = MARGIN.left + (index + 0.5) * slotWidth;
          const createdTop = barTop(month.created);
          const closedTop = barTop(month.closed);
          const outlined = bar >= OUTLINE_MIN_WIDTH;
          const startsYear = index === 0 || new Date(month.start).getMonth() === 0;
          return (
            <g key={month.start}>
              <title>{describeMonth(month)}</title>
              <rect x={center - slotWidth / 2} y={MARGIN.top} width={slotWidth} height={plotHeight} className="fill-transparent" />
              {month.created > 0 && (
                <path d={topRoundedBar(center - 1 - bar, createdTop, bar, baseline - createdTop)} className={BAR_LOOK.created} />
              )}
              {month.closed > 0 &&
                (outlined ? (
                  <path
                    d={topRoundedBar(center + 2, closedTop + 1, bar - 2, baseline - closedTop - 1)}
                    className={BAR_LOOK.closed}
                    strokeWidth={2}
                  />
                ) : (
                  <path d={topRoundedBar(center + 1, closedTop, bar, baseline - closedTop)} className={BAR_LOOK.closedThin} />
                ))}
              {index % stride === 0 && (
                <text x={center} y={baseline + 20} textAnchor="middle" className={AXIS_TEXT}>
                  {formatMonthLabel(month.start, startsYear)}
                </text>
              )}
            </g>
          );
        })}
        <line x1={MARGIN.left} x2={width - MARGIN.right} y1={baseline} y2={baseline} className={AXIS_LINE} strokeWidth={1} />
      </svg>
    </div>
  );
};

export default InsightsBarChart;
