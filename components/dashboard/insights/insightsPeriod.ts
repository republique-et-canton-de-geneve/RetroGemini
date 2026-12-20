import { readStoredDate } from './insightsDates';

/**
 * The periods the Insights tab reads, and how it reads the dates a team
 * record holds.
 *
 * A period starts on the first day of the month that many months before the
 * current one and runs to today: on 20 December, "3 months" reads from
 * 1 September. It never covers less than the months it names, and each month
 * of the actions chart is a whole month except the current one. The tab says
 * the first day it reads, so nobody has to guess.
 */

export type InsightsPeriod = '3m' | '6m' | '12m' | 'all';

export const INSIGHTS_PERIODS: readonly InsightsPeriod[] = ['3m', '6m', '12m', 'all'];

export const DEFAULT_INSIGHTS_PERIOD: InsightsPeriod = '6m';

const PERIOD_MONTHS: Record<Exclude<InsightsPeriod, 'all'>, number> = { '3m': 3, '6m': 6, '12m': 12 };

export const DAY_MS = 86_400_000;

/** The first day of the period, or null for all time. */
export const periodStart = (period: InsightsPeriod, now: Date): Date | null =>
  period === 'all' ? null : new Date(now.getFullYear(), now.getMonth() - PERIOD_MONTHS[period], 1);

/** Midnight of the day a timestamp falls on, in the reader's time zone. */
export const startOfDay = (timestamp: number): number => {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

/** Midnight of the first day of the month a timestamp falls in. */
export const startOfMonth = (timestamp: number): number => {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
};

/** Whole calendar days from one timestamp's day to another's; a change of clock time counts no day. */
export const calendarDaysBetween = (from: number, to: number): number =>
  Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);

/**
 * Nothing the product stored is older than this: its first release is
 * January 2026. The native parser reads text that is no date at all as a day
 * of the early 2000s ("Sprint 3" is 1 March 2001), so an older result is
 * garbage, not history.
 */
const EARLIEST_DATE = new Date(2020, 0, 1).getTime();

/**
 * The timestamp a stored date stands for, or null when there is none to read:
 * not text, unreadable, older than the product, or later than tomorrow (a
 * creator's clock a few hours ahead is tolerated, a date years ahead is not).
 * Session dates are days formatted in the creator's locale ("9/15/2026",
 * "10.01.2026") and actions carry ISO instants: `readStoredDate` reads both.
 */
export const readTimestamp = (value: unknown, now: Date): number | null => {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = readStoredDate(value);
  if (parsed == null || !Number.isFinite(parsed)) return null;
  const latest = startOfDay(now.getTime()) + 2 * DAY_MS;
  return parsed >= EARLIEST_DATE && parsed < latest ? parsed : null;
};

/** The first day of every month from the one `from` falls in to the current one. */
export const monthStarts = (from: number, now: Date): number[] => {
  const months: number[] = [];
  const last = startOfMonth(now.getTime());
  const cursor = new Date(startOfMonth(from));
  while (cursor.getTime() <= last) {
    months.push(cursor.getTime());
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
};
