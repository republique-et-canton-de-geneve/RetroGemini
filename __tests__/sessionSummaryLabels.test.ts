import { describe, expect, it } from 'vitest';
import enExport from '../i18n/locales/en/sessionExport';
import frExport from '../i18n/locales/fr/sessionExport';
import { SUMMARY_LABELS, summaryLanguage, summaryTranslator } from '../utils/sessionSummaryLabels.js';
import { SESSION_TOOLS_SUMMARY_LABELS } from '../utils/sessionToolsSummaryLabels.js';

/**
 * The summary document's words are the `sessionExport.doc.*` entries of the
 * TypeScript dictionaries, re-declared in plain JavaScript for the server
 * (utils/sessionSummaryLabels.js). This is what keeps the two from drifting,
 * so the summary e-mail reads exactly like the download. The kudos and polls
 * sections' words join them from utils/sessionToolsSummaryLabels.js, whose
 * drift test is __tests__/sessionToolsSummary.test.ts.
 */

const documentEntries = (dictionary: Record<string, string>) =>
  Object.fromEntries(Object.entries(dictionary).filter(([key]) => key.startsWith('sessionExport.doc.')));

describe('the summary document words', () => {
  it('are the dictionaries own, in both languages', () => {
    expect(SUMMARY_LABELS.en).toEqual({ ...documentEntries(enExport), ...SESSION_TOOLS_SUMMARY_LABELS.en });
    expect(SUMMARY_LABELS.fr).toEqual({ ...documentEntries(frExport), ...SESSION_TOOLS_SUMMARY_LABELS.fr });
  });

  it('read a language the server does not know as English', () => {
    expect(summaryLanguage('fr')).toBe('fr');
    expect(summaryLanguage('de')).toBe('en');
    expect(summaryLanguage(undefined)).toBe('en');
    expect(summaryTranslator('xx').t('sessionExport.doc.team')).toBe('Team');
  });

  it('translate, pluralise and interpolate as the app does', () => {
    const fr = summaryTranslator('fr');
    expect(fr.t('sessionExport.doc.field', { label: 'Équipe', value: 'Platform' })).toBe('Équipe\u00a0: Platform');
    expect(fr.tp('sessionExport.doc.votes', 0)).toBe('0 vote');
    expect(fr.tp('sessionExport.doc.votes', 2)).toBe('2 votes');
    const en = summaryTranslator('en');
    expect(en.tp('sessionExport.doc.votes', 0)).toBe('0 votes');
    expect(en.tp('sessionExport.doc.votes', 1)).toBe('1 vote');
    expect(en.t('sessionExport.doc.field', { label: 'Team' })).toBe('Team: {value}');
    expect(en.t('sessionExport.doc.team', undefined)).toBe('Team');
    expect(en.t('sessionExport.doc.noSuchKey')).toBe('sessionExport.doc.noSuchKey');
    expect(en.locale).toBe('en');
    expect(summaryTranslator('fr', 'fr-CH').locale).toBe('fr-CH');
  });
});
