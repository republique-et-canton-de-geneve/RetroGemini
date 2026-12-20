import { describe, expect, it } from 'vitest';
import { readStoredDate } from '../components/dashboard/storedDate';
import { readTimestamp } from '../components/dashboard/insights/insightsPeriod';

/**
 * A session's `date` is `new Date().toLocaleDateString()` in the creator's
 * browser, so its form is the browser's own locale. V8's `Date.parse` reads
 * the Swiss "10.01.2026" (10 January) as 1 October: in Geneva, where most
 * browsers write dots, a session of the 1st to the 12th of a month would land
 * on the wrong month. `readStoredDate` reads each form the way its locales
 * write it, for every screen that orders, groups or charts a stored date: the
 * Actions tab's sort, the Retros tab's impact line and the Insights tab.
 */

const day = (year: number, month: number, date: number) => new Date(year, month - 1, date).getTime();

describe('a day as a browser wrote it', () => {
  it('reads dots and dashes day first, as every locale that writes them does', () => {
    expect(readStoredDate('10.01.2026'), 'fr-CH').toBe(day(2026, 1, 10));
    expect(readStoredDate('10.1.2026'), 'de-CH').toBe(day(2026, 1, 10));
    expect(readStoredDate('20.12.2026')).toBe(day(2026, 12, 20));
    expect(readStoredDate('10-1-2026'), 'nl-NL').toBe(day(2026, 1, 10));
  });

  it('reads slashes month first, unless the first number cannot be a month', () => {
    expect(readStoredDate('1/10/2026'), 'en-US').toBe(day(2026, 1, 10));
    expect(readStoredDate('20/12/2026'), 'fr-FR').toBe(day(2026, 12, 20));
    expect(readStoredDate('12/20/2026'), 'en-US').toBe(day(2026, 12, 20));
  });

  it('reads a year written first as year, month, day', () => {
    expect(readStoredDate('2026/1/10'), 'ja-JP').toBe(day(2026, 1, 10));
    expect(readStoredDate('2026. 1. 10.'), 'ko-KR').toBe(day(2026, 1, 10));
    // A date-only ISO string is that calendar day here, not midnight in Greenwich.
    expect(readStoredDate('2026-01-10'), 'sv-SE').toBe(day(2026, 1, 10));
  });

  it('reads an instant as that instant', () => {
    expect(readStoredDate('2026-01-10T23:30:00.000Z')).toBe(Date.UTC(2026, 0, 10, 23, 30));
    expect(readStoredDate('Jan 10, 2026')).toBe(day(2026, 1, 10));
  });

  it('reads a day that does not exist, or no date at all, as nothing', () => {
    expect(readStoredDate('31.02.2026')).toBeNull();
    expect(readStoredDate('10.13.2026')).toBeNull();
    expect(readStoredDate('')).toBeNull();
    expect(readStoredDate('soon')).toBeNull();
  });

  it('reads text that only looks like a date as nothing, not as a day of 2001', () => {
    // `Date.parse` reads "Sprint 3" as 1 March 2001 and "1.2.3" as 2 January
    // 2003. No browser writes a day without its four-digit year.
    expect(readStoredDate('Sprint 3')).toBeNull();
    expect(readStoredDate('1.2.3')).toBeNull();
    expect(readStoredDate('Sprint 2026')).toBeNull();
    expect(readStoredDate('10.01.26')).toBeNull();
  });

  it('reads anything that is not text as nothing, and never throws', () => {
    for (const value of [undefined, null, 0, 1767999600000, NaN, true, {}, [], ['10.01.2026'], { toString: () => '1/1/2026' }]) {
      expect(() => readStoredDate(value), String(value)).not.toThrow();
      expect(readStoredDate(value), String(value)).toBeNull();
    }
  });
});

describe('a stored date the tab keeps', () => {
  const now = new Date(2026, 11, 20, 12);

  it('keeps a Swiss day of the first twelve in its own month', () => {
    expect(readTimestamp('05.11.2026', now)).toBe(day(2026, 11, 5));
  });

  it('drops a date before the product or after tomorrow, and anything but text', () => {
    expect(readTimestamp('Sprint 3', now)).toBeNull();
    expect(readTimestamp('1/1/2019', now)).toBeNull();
    expect(readTimestamp('22.12.2026', now)).toBeNull();
    expect(readTimestamp('21.12.2026', now)).toBe(day(2026, 12, 21));
    expect(readTimestamp({ toString: () => '1/1/2026' }, now)).toBeNull();
  });
});
