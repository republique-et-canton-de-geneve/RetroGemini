import { parseDate } from '../actionSorting';

/**
 * A date as the team record stores it, read the way it was written.
 *
 * A session's `date` is `new Date().toLocaleDateString()` in its creator's
 * browser: the form is the browser's own locale. V8's `Date.parse`, which
 * `parseDate` tries first, reads the Swiss "10.01.2026" (10 January) as
 * 1 October, so each form is read here by the convention of the locales that
 * write it:
 *
 * - year first ("2026/1/10", "2026. 1. 10.", "2026-01-10"): year, month, day;
 *   a date-only ISO string is that calendar day here, not midnight in
 *   Greenwich, which is the day before west of it;
 * - year last with dots or dashes ("10.01.2026", "10-1-2026"): day first, as
 *   every locale writing them does (fr-CH, de-CH, nl…);
 * - year last with slashes: month first ("1/10/2026", en-US), unless the
 *   first number cannot be a month ("20/12/2026", fr-FR, en-GB). An ambiguous
 *   day-first one ("10/01/2026") reads month first, as `parseDate` reads it
 *   (docs/agents/insights.md → Residuals);
 * - anything else, an ISO instant first among them: `parseDate`.
 *
 * A day that does not exist (31.02.2026) is no date.
 */

const THREE_NUMBERS = /^\D*(\d{1,4})\D+(\d{1,2})\D+(\d{1,4})\D*$/u;

const dayOf = (year: number, month: number, date: number): number | null => {
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const day = new Date(year, month - 1, date);
  // A day past the month's end rolls into the next month: that is no date.
  return day.getMonth() === month - 1 && day.getDate() === date ? day.getTime() : null;
};

export const readStoredDate = (value: string): number | null => {
  const parts = THREE_NUMBERS.exec(value.trim());
  if (parts) {
    const [first, second, third] = parts.slice(1).map(Number);
    const [firstText, , thirdText] = parts.slice(1);
    if (firstText.length === 4) return dayOf(first, second, third);
    if (thirdText.length === 4) {
      const monthFirst = value.includes('/') && first <= 12;
      return monthFirst ? dayOf(third, first, second) : dayOf(third, second, first);
    }
  }
  return parseDate(value);
};
