import { localizeDecimal } from '../../../i18n/formatNumber';

/**
 * How the Insights tab writes its numbers and dates: in the reader's locale
 * (`useTranslation().locale`, which keeps the browser's regional variant), as
 * every other screen does (docs/agents/i18n.md). Averages keep one decimal and
 * go through `localizeDecimal`, the helper of every score on screen, so a
 * French reader sees « 3,5 » here as on the Retros tab.
 */

const numberFormats = new Map<string, Intl.NumberFormat>();
const percentFormats = new Map<string, Intl.NumberFormat>();

const cached = (cache: Map<string, Intl.NumberFormat>, locale: string, options: Intl.NumberFormatOptions) => {
  let format = cache.get(locale);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    cache.set(locale, format);
  }
  return format;
};

/** An average, to one decimal: "3.0", « 3,5 ». */
export const formatAverage = (value: number, locale: string): string => localizeDecimal(value.toFixed(1), locale);

/** A whole count, grouped the reader's way. */
export const formatCount = (value: number, locale: string): string =>
  cached(numberFormats, locale, { maximumFractionDigits: 0 }).format(value);

/** A number of days: whole, or a half for the median of an even count. */
export const formatDays = (value: number, locale: string): string =>
  Number.isInteger(value) ? formatCount(value, locale) : formatAverage(value, locale);

/** A share as a whole percentage: "67%", « 67 % ». */
export const formatPercent = (share: number, locale: string): string =>
  cached(percentFormats, locale, { style: 'percent', maximumFractionDigits: 0 }).format(share);

/** A day: "Sep 15, 2026", « 15 sept. 2026 ». */
export const formatDay = (timestamp: number, locale: string): string =>
  new Date(timestamp).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });

/** A month in full: "June 2026", « juin 2026 ». */
export const formatMonth = (timestamp: number, locale: string): string =>
  new Date(timestamp).toLocaleDateString(locale, { month: 'long', year: 'numeric' });

/** A month on an axis: "Jun", and "Jun 2026" where the year needs saying. */
export const formatMonthLabel = (timestamp: number, locale: string, withYear: boolean): string =>
  new Date(timestamp).toLocaleDateString(locale, withYear ? { month: 'short', year: 'numeric' } : { month: 'short' });
