import { CARD } from '../dashboardLook';
import type { SessionKind } from './insightsSessions';

/**
 * The look of the Insights tab, on the dashboard's recipes (dashboardLook.ts).
 *
 * The two series of a session chart are told apart by more than colour: a
 * retrospective is a circle on a solid line, a health check a square on a
 * dashed one. The two series of the actions chart likewise: "created" is a
 * solid bar, "closed" an outlined one, always to its right. Every mark clears
 * 3:1 on the white card and every text 4.5:1 (`__tests__/insightsLook.test.ts`
 * measures them); the palette pairs were checked for colour-vision
 * deficiencies with the dataviz validator (docs/agents/insights.md).
 */

export const SERIES_LOOK: Record<SessionKind, { line: string; mark: string; dash?: string }> = {
  retro: { line: 'stroke-indigo-600', mark: 'fill-indigo-600 stroke-white' },
  healthCheck: { line: 'stroke-cyan-600', mark: 'fill-cyan-600 stroke-white', dash: '6 4' }
};

export const BAR_LOOK = {
  created: 'fill-violet-700',
  closed: 'fill-emerald-50 stroke-emerald-700',
  /** A closed bar too thin to show an outline is drawn solid; its place, right of the created one, still says which it is. */
  closedThin: 'fill-emerald-700'
} as const;

export const GRID_LINE = 'stroke-slate-200';
export const AXIS_LINE = 'stroke-slate-400';
export const AXIS_TEXT = 'fill-slate-600 text-xs';

/**
 * The key figures: a grid with no row gap, whose tiles keep their distance
 * with a bottom margin (`FIGURE_TILE`). A row gap would also open between the
 * four rows inside each tile, and leave the empty ones as blank space.
 */
export const FIGURE_LIST = 'grid grid-cols-1 gap-x-3 -mb-3 sm:grid-cols-2';

/**
 * A key figure's tile. It spans four rows of its list's grid (the label, the
 * value and up to two details) and lays its parts on them
 * (`grid-rows-subgrid`), so the values of a row of tiles line up even where
 * one label wraps to a second line. Without subgrid, the parts stack as in
 * any tile.
 */
export const FIGURE_TILE = `${CARD} row-span-4 mb-3 grid grid-rows-subgrid px-4 py-3`;

/** A chart's card. */
export const CHART_CARD = `${CARD} min-w-0 p-4 sm:p-5`;

/** A section title inside the tab (the tab's own title is an h2, like the Settings tab's). */
export const INSIGHTS_SECTION_TITLE = 'text-base font-semibold text-slate-900';

/** The bar beside a word of the ranked list: decoration, the count is written beside it. */
export const WORD_TRACK = 'block h-1.5 rounded-full bg-slate-100';
export const WORD_BAR = 'block h-full rounded-full bg-indigo-600';
