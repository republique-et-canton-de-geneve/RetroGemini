import type { ActionItem, HealthCheckSession, RetroSession } from '../../../types';
import { calendarDaysBetween, monthStarts, readTimestamp, startOfMonth } from './insightsPeriod';

/**
 * The action figures of the Insights tab.
 *
 * - The actions are the dashboard's: the team's own, and those of every
 *   retrospective and health check, proposals left out (a proposal is not an
 *   action until accepted). An action listed twice counts once.
 * - An action belongs to the period it was created in: its `createdAt`, or,
 *   for an action from before that field, the day of the session it comes
 *   from. An action with neither is counted for all time only, and the tab
 *   says how many it leaves out.
 * - "Closed" and "still open" are read among the actions created in the
 *   period, so the figures add up: created = closed + still open.
 * - "Open for more than 30 days" is the backlog as it stands today, whatever
 *   the period: every action open now whose creation is more than 30 days
 *   ago, out of every action open now. Read among the period's actions, it
 *   would leave out the oldest ones exactly, and disagree with the Actions
 *   tab's open list. An open action with no date counts as open, never as old.
 * - The days an action stays open run from its `createdAt` to its `closedAt`,
 *   in calendar days. An action missing either (closed before closing dates
 *   were recorded, created before creation dates were) is left out, and the
 *   tab says how many; so is an action closed before it was created.
 * - The monthly chart counts each action in the month it was created and in
 *   the month it was closed, if it carries that date.
 */

export interface ActionFigures {
  created: number;
  closed: number;
  /** closed / created, or null when nothing was created. */
  closedShare: number | null;
  stillOpen: number;
  /** Every action open now, whatever the period. */
  openNow: number;
  /** Among them, those created more than 30 days ago. */
  openOver30Days: number;
  medianDaysOpen: number | null;
  /** How many closed actions the median is taken over. */
  medianCount: number;
  /** How many closed actions it leaves out for want of a date. */
  medianLeftOut: number;
  /** Actions with no date at all, left out of a bounded period. */
  undated: number;
}

export interface MonthCount {
  /** Midnight of the month's first day. */
  start: number;
  created: number;
  closed: number;
}

export interface ActionReading {
  figures: ActionFigures;
  months: MonthCount[];
  /** Closed actions of the period that carry no closing date, so no month of the chart. */
  closedWithoutDate: number;
  /** Actions the team holds at all, proposals left out. */
  total: number;
}

interface DatedAction {
  done: boolean;
  /** When it was created: its own stamp, or its session's day. */
  created: number | null;
  /** Its own creation stamp only, which the days open are counted from. */
  createdAt: number | null;
  closedAt: number | null;
}

const STALE_AFTER_DAYS = 30;

interface ActionSources {
  globalActions: ActionItem[];
  retrospectives: RetroSession[];
  healthChecks: HealthCheckSession[];
}

const datedActions = ({ globalActions, retrospectives, healthChecks }: ActionSources, now: Date): DatedAction[] => {
  const seen = new Set<string>();
  const dated: DatedAction[] = [];
  const add = (action: ActionItem, originDate: string | undefined) => {
    if (action.type === 'proposal' || seen.has(action.id)) return;
    seen.add(action.id);
    const createdAt = readTimestamp(action.createdAt, now);
    dated.push({
      done: action.done,
      created: createdAt ?? readTimestamp(originDate, now),
      createdAt,
      closedAt: action.done ? readTimestamp(action.closedAt, now) : null
    });
  };
  for (const action of globalActions) add(action, undefined);
  for (const retro of retrospectives) for (const action of retro.actions) add(action, retro.date);
  for (const healthCheck of healthChecks) for (const action of healthCheck.actions) add(action, healthCheck.date);
  return dated;
};

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const countByMonth = (timestamps: (number | null)[]): Map<number, number> => {
  const counts = new Map<number, number>();
  for (const timestamp of timestamps) {
    if (timestamp == null) continue;
    const month = startOfMonth(timestamp);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return counts;
};

const chartMonths = (actions: DatedAction[], since: number | null, now: Date): MonthCount[] => {
  let first = since;
  if (first == null) {
    for (const action of actions) {
      for (const stamp of [action.created, action.closedAt]) if (stamp != null && (first == null || stamp < first)) first = stamp;
    }
    if (first == null) return [];
  }
  const created = countByMonth(actions.map((action) => action.created));
  const closed = countByMonth(actions.map((action) => action.closedAt));
  return monthStarts(first, now).map((start) => ({ start, created: created.get(start) ?? 0, closed: closed.get(start) ?? 0 }));
};

export const readActionFigures = (sources: ActionSources, since: number | null, now: Date): ActionReading => {
  const actions = datedActions(sources, now);
  const inPeriod = actions.filter((action) => since == null || (action.created != null && action.created >= since));
  const closed = inPeriod.filter((action) => action.done);
  const open = inPeriod.filter((action) => !action.done);
  const openNow = actions.filter((action) => !action.done);

  const daysOpen: number[] = [];
  for (const action of closed) {
    if (action.createdAt == null || action.closedAt == null) continue;
    const days = calendarDaysBetween(action.createdAt, action.closedAt);
    if (days >= 0) daysOpen.push(days);
  }

  return {
    figures: {
      created: inPeriod.length,
      closed: closed.length,
      closedShare: inPeriod.length === 0 ? null : closed.length / inPeriod.length,
      stillOpen: open.length,
      openNow: openNow.length,
      openOver30Days: openNow.filter(
        (action) => action.created != null && calendarDaysBetween(action.created, now.getTime()) > STALE_AFTER_DAYS
      ).length,
      medianDaysOpen: median(daysOpen),
      medianCount: daysOpen.length,
      medianLeftOut: closed.length - daysOpen.length,
      undated: since == null ? 0 : actions.filter((action) => action.created == null).length
    },
    months: chartMonths(actions, since, now),
    closedWithoutDate: closed.filter((action) => action.closedAt == null).length,
    total: actions.length
  };
};
