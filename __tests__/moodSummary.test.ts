import { describe, expect, it } from 'vitest';
import { buildRetroSummary } from '../utils/sessionSummary.js';
import { summaryToMarkdown } from '../utils/sessionSummaryDocument.js';
import { summaryTranslator } from '../utils/sessionSummaryLabels.js';
import { summaryToCsv } from '../utils/sessionSummaryCsv.js';

/**
 * The opening question in the meeting export (docs/agents/mood.md,
 * docs/agents/export-share.md): the summary names the question the
 * retrospective asked and averages the answers given to it, read through the
 * helper the Insights tab reads them with. The download, the print view and
 * the e-mail the server sends all render it.
 */

const team = { name: 'Platform', members: [{ id: 'ada', name: 'Ada', role: 'facilitator' }] };

const session = (fields: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) => ({
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }, { id: 'cy', name: 'Cy' }],
  leftUsers: ['cy'],
  columns: [],
  settings: { isAnonymous: false, revealHappiness: true, revealRoti: false, ...settings },
  tickets: [],
  groups: [],
  actions: [],
  happiness: { ada: 5, bob: 5 },
  roti: {},
  ...fields
});

const energy = () =>
  session({ moodAnswers: { ada: { energy: 4 }, bob: { energy: 2, safety: 1 }, cy: { energy: 1 } } }, { moodQuestion: 'energy' });

describe('the opening check in a summary', () => {
  it('names the sprint question when the retrospective asked it, with the happiness average', () => {
    const summary = buildRetroSummary(session(), team);
    expect(summary.moodQuestion).toBe('sprint');
    expect(summary.mood).toEqual({ average: 5, votes: 2 });
  });

  it('averages the answers to the question asked, without those who left, and never another question’s', () => {
    const summary = buildRetroSummary(energy(), team);
    expect(summary.moodQuestion).toBe('energy');
    expect(summary.mood).toEqual({ average: 3, votes: 2 });
  });

  it('gives no average the room has not revealed', () => {
    const hidden = energy();
    hidden.settings = { ...hidden.settings, revealHappiness: false };
    expect(buildRetroSummary(hidden, team).mood).toBeNull();
  });

  it('is labelled with the question’s name in the document, in the reader’s language', () => {
    expect(summaryToMarkdown(buildRetroSummary(energy(), team), summaryTranslator('en'))).toContain('- Energy level: 3.0 / 5 (2 votes)');
    expect(summaryToMarkdown(buildRetroSummary(energy(), team), summaryTranslator('fr'))).toContain("- Niveau d'énergie\u00a0: 3,0 / 5 (2 votes)");
    // The sprint question keeps the words the export always used.
    expect(summaryToMarkdown(buildRetroSummary(session(), team), summaryTranslator('en'))).toContain('- Happiness check: 5.0 / 5 (2 votes)');
  });

  it('is named in the spreadsheet too', () => {
    expect(summaryToCsv(buildRetroSummary(energy(), team), summaryTranslator('en'))).toContain('Energy level');
  });
});
