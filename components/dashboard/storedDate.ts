/**
 * A date as the team record stores it, read the way it was written: the one
 * reader of every screen that orders, groups or charts a stored date (the
 * Actions tab's sort, the Retros tab's impact line, the Insights tab, the
 * ratings round's order of closed actions).
 *
 * A session's `date` is `new Date().toLocaleDateString()` in its creator's
 * browser: the form is the browser's own locale. V8's `Date.parse` reads the
 * Swiss "10.01.2026" (10 January) as 1 October, so each form is read here by
 * the convention of the locales that write it:
 *
 * - year first ("2026/1/10", "2026. 1. 10.", "2026-01-10"): year, month, day;
 *   a date-only ISO string is that calendar day here, not midnight in
 *   Greenwich, which is the day before west of it;
 * - year last with dots or dashes ("10.01.2026", "10-1-2026"): day first, as
 *   every locale writing them does (fr-CH, de-CH, nl…);
 * - year last with slashes: month first ("1/10/2026", en-US), unless the
 *   first number cannot be a month ("20/12/2026", fr-FR, en-GB). An ambiguous
 *   day-first one ("10/01/2026") reads month first (docs/agents/insights.md →
 *   Residuals);
 * - three numbers without a four-digit year ("1.2.3"): no date. No browser
 *   writes a day without its year, and `Date.parse` read that one as
 *   2 January 2003;
 * - anything else that holds a four-digit year and another number, an ISO
 *   instant ("2026-01-10T23:30:00.000Z") or "Jan 10, 2026": the native
 *   parser. Text without them ("Sprint 3", which `Date.parse` read as
 *   1 March 2001) is no date.
 *
 * A day that does not exist (31.02.2026) is no date. Total: a value that is
 * not text (a number, an object, `null`) is no date either, and nothing here
 * throws, because the Dashboard reads the record as the server answered it on
 * every render.
 */

const THREE_NUMBERS = /^\D*(\d{1,4})\D+(\d{1,2})\D+(\d{1,4})\D*$/u;
const NUMBERS = /\d+/gu;

const dayOf = (year: number, month: number, date: number): number | null => {
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const day = new Date(year, month - 1, date);
  // A day past the month's end rolls into the next month: that is no date.
  return day.getMonth() === month - 1 && day.getDate() === date ? day.getTime() : null;
};

/** What the native parser makes of text holding a four-digit year and another number, else null. */
const nativeDate = (text: string): number | null => {
  const numbers: string[] = text.match(NUMBERS) ?? [];
  if (numbers.length < 2 || !numbers.some((number) => number.length === 4)) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
};

export const readStoredDate = (value: unknown): number | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  const parts = THREE_NUMBERS.exec(text);
  if (parts) {
    const [first, second, third] = parts.slice(1).map(Number);
    const [firstText, , thirdText] = parts.slice(1);
    if (firstText.length === 4) return dayOf(first, second, third);
    if (thirdText.length === 4) {
      const monthFirst = text.includes('/') && first <= 12;
      return monthFirst ? dayOf(third, first, second) : dayOf(third, second, first);
    }
    return null;
  }
  return nativeDate(text);
};
