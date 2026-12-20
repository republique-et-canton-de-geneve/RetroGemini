import React from 'react';
import type { TrendPoint } from './insightsModel';
import type { ChartScale } from './insightsScale';
import type { SessionKind } from './insightsSessions';
import { AXIS_TEXT, GRID_LINE, SERIES_LOOK } from './insightsLook';
import { useElementWidth } from './useElementWidth';

interface Props {
  points: TrendPoint[];
  scale: ChartScale;
  /** The chart's accessible name, and the id of the words that describe it. */
  label: string;
  describedBy: string;
  formatTick: (value: number) => string;
  /** A point's tooltip: its session, day and value. */
  describePoint: (point: TrendPoint) => string;
  formatDate: (at: number) => string;
}

const HEIGHT = 184;
const MARGIN = { top: 12, right: 12, bottom: 28, left: 32 };
const FALLBACK_WIDTH = 480;
const MARKER = 5;
const HIT_RADIUS = 12;
const SERIES_ORDER: readonly SessionKind[] = ['retro', 'healthCheck'];

/**
 * One point per session, in date order, evenly spaced: the chart says how a
 * session compares with the ones before it, not how far apart they were (the
 * table gives each date). Retrospectives and health checks are two series,
 * each joined by its own line.
 *
 * The drawing is an image to assistive technology (`role="img"`, named and
 * described in words by its card); the hover titles are for a pointer only,
 * the table carries the same numbers for everyone.
 */
const InsightsLineChart: React.FC<Props> = ({ points, scale, label, describedBy, formatTick, describePoint, formatDate }) => {
  const [ref, width] = useElementWidth<HTMLDivElement>(FALLBACK_WIDTH);
  const plotWidth = Math.max(1, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const baseline = MARGIN.top + plotHeight;
  const x = (slot: number) => MARGIN.left + ((slot + 0.5) * plotWidth) / points.length;
  const y = (value: number) => {
    const bounded = Math.min(scale.max, Math.max(scale.min, value));
    return MARGIN.top + (1 - (bounded - scale.min) / (scale.max - scale.min)) * plotHeight;
  };
  const marks = points.map((point, slot) => ({ point, cx: x(slot), cy: y(point.value) }));
  const first = points[0];
  const last = points[points.length - 1];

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
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className={GRID_LINE} strokeWidth={1} />
            <text x={MARGIN.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className={AXIS_TEXT}>
              {formatTick(tick)}
            </text>
          </g>
        ))}
        {SERIES_ORDER.map((kind) => {
          const series = marks.filter((mark) => mark.point.kind === kind);
          if (series.length < 2) return null;
          return (
            <polyline
              key={kind}
              points={series.map((mark) => `${mark.cx},${mark.cy}`).join(' ')}
              fill="none"
              className={SERIES_LOOK[kind].line}
              strokeWidth={2}
              strokeDasharray={SERIES_LOOK[kind].dash}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          );
        })}
        {marks.map(({ point, cx, cy }, slot) => (
          <g key={`${point.kind}-${point.sessionId}-${slot}`}>
            <title>{describePoint(point)}</title>
            <circle cx={cx} cy={cy} r={HIT_RADIUS} className="fill-transparent" />
            {point.kind === 'retro' ? (
              <circle cx={cx} cy={cy} r={MARKER} className={SERIES_LOOK.retro.mark} strokeWidth={2} />
            ) : (
              <rect
                x={cx - MARKER}
                y={cy - MARKER}
                width={MARKER * 2}
                height={MARKER * 2}
                rx={1}
                className={SERIES_LOOK.healthCheck.mark}
                strokeWidth={2}
              />
            )}
          </g>
        ))}
        {first && last && points.length > 1 ? (
          <>
            <text x={MARGIN.left} y={baseline + 20} textAnchor="start" className={AXIS_TEXT}>
              {formatDate(first.at)}
            </text>
            <text x={width - MARGIN.right} y={baseline + 20} textAnchor="end" className={AXIS_TEXT}>
              {formatDate(last.at)}
            </text>
          </>
        ) : (
          first && (
            <text x={x(0)} y={baseline + 20} textAnchor="middle" className={AXIS_TEXT}>
              {formatDate(first.at)}
            </text>
          )
        )}
      </svg>
    </div>
  );
};

export default InsightsLineChart;
