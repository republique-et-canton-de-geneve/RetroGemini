import { describe, expect, it } from 'vitest';
import { buildHealthCheckSummary, buildRetroSummary } from '../utils/sessionSummary.js';
import {
  formatSummaryScore,
  markdownText,
  summaryBlocks,
  summaryToMarkdown,
  summaryToPlainText
} from '../utils/sessionSummaryDocument.js';
import { summaryTranslator } from '../utils/sessionSummaryLabels.js';
import { createPluralTranslator, createTranslator } from '../i18n/translate';

/**
 * A summary laid out as a document, and written as Markdown and plain text
 * (docs/agents/export-share.md). What a participant typed stays text: it never
 * becomes a heading, a link, an image, HTML or another list item.
 */

const en = summaryTranslator('en');
const fr = summaryTranslator('fr');

const team = {
  name: 'Platform',
  members: [{ id: 'ada', name: 'Ada', role: 'facilitator' }]
};

const session = {
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }],
  columns: [{ id: 'c1', title: 'Went well' }, { id: 'c2', title: '' }],
  settings: { isAnonymous: false, revealHappiness: true, revealRoti: true },
  tickets: [
    { id: 't1', colId: 'c1', text: 'Faster CI', groupId: 'g1', votes: ['ada'] },
    { id: 't2', colId: 'c1', text: 'Pairing', groupId: null, votes: [] }
  ],
  groups: [{ id: 'g1', title: 'Tooling', colId: 'c1', votes: ['ada', 'bob'] }],
  actions: [
    { id: 'a1', text: 'Upgrade the runners', assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 'g1', priority: 'high', dueDate: '2027-01-15' },
    { id: 'a2', text: 'Retro in the morning', assigneeId: null, done: true, type: 'new', linkedTicketId: '__roti_follow_up__' }
  ],
  happiness: { ada: 4, bob: 3 },
  roti: { ada: 5, bob: 4 },
  reviewSummary: 'First line\nSecond line\n\nNew paragraph'
};

describe('a summary as Markdown', () => {
  it('writes the whole retrospective, in the reader language', () => {
    expect(summaryToMarkdown(buildRetroSummary(session, team), en)).toBe(`# Sprint 42

- Type: Retrospective
- Team: Platform
- Date: 20/12/2026
- Participants: 2 (Ada, Bob)
- Happiness check: 3.5 / 5 (2 votes)
- ROTI (return on time invested): 4.5 / 5 (2 votes)

## Board

### Went well

- **Tooling** — 2 votes
  - Faster CI — 1 vote
- Pairing — 0 votes

### Column 2

_No cards._

## Topics by votes

- Tooling — 2 votes
  - Upgrade the runners — Assignee: Ada

## Actions

- [ ] Upgrade the runners — Assignee: Ada · Status: Open · Priority: High · Due date: 2027-01-15 · Topic: Tooling
- [x] Retro in the morning — Assignee: Unassigned · Status: Done · Topic: ROTI follow-up

## Summary

First line  
Second line

New paragraph
`);
  });

  it('writes French with its typography and decimal comma', () => {
    const markdown = summaryToMarkdown(buildRetroSummary(session, team), fr);
    expect(markdown).toContain('- Type\u00a0: Rétrospective');
    expect(markdown).toContain('- Équipe\u00a0: Platform');
    expect(markdown).toContain("- Météo de l'humeur\u00a0: 3,5 / 5 (2 votes)");
    expect(markdown).toContain('Responsable\u00a0: Ada · Statut\u00a0: Ouverte · Priorité\u00a0: Haute · Échéance\u00a0: 2027-01-15');
    expect(markdown).toContain('## Sujets par votes');
  });

  it('says an anonymous session is anonymous, and names nobody in it', () => {
    const markdown = summaryToMarkdown(buildRetroSummary({ ...session, settings: { ...session.settings, isAnonymous: true } }, team), en);
    expect(markdown).toContain('- Participants: 2 (anonymous session)');
    expect(markdown).not.toContain('Bob');
  });

  it('says when nothing was voted nor decided', () => {
    const markdown = summaryToMarkdown(buildRetroSummary({ ...session, actions: [], groups: [], tickets: [], reviewSummary: '' }, team), en);
    expect(markdown).toContain('_No topic received a vote._');
    expect(markdown).toContain('_No actions._');
    expect(markdown).not.toContain('## Summary');
  });

  it('keeps every card text as text, whatever Markdown it holds', () => {
    const hostile = [
      '# Not a heading',
      '> not a quote',
      '- not an item',
      '+ not an item',
      '1. not a list',
      '2) not a list',
      '=== not a rule',
      '**not bold** _nor this_ ~~nor this~~',
      '[a link](https://evil.example) ![an image](https://evil.example/x.png)',
      '<img src=x onerror=alert(1)> | cell |',
      '`code` and \\ and &amp; and &#38;',
      'line one\nline two\r\n- an item it would open'
    ];
    const summary = buildRetroSummary({
      ...session,
      tickets: hostile.map((text, index) => ({ id: `h${index}`, colId: 'c1', text, groupId: null, votes: [] })),
      groups: [],
      actions: []
    }, team);
    const lines = summaryToMarkdown(summary, en).split('\n');
    const cardLines = lines.filter((line) => line.endsWith('— 0 votes'));
    expect(cardLines).toEqual([
      '- \\# Not a heading — 0 votes',
      '- \\> not a quote — 0 votes',
      '- \\- not an item — 0 votes',
      '- \\+ not an item — 0 votes',
      '- 1\\. not a list — 0 votes',
      '- 2\\) not a list — 0 votes',
      '- \\=== not a rule — 0 votes',
      '- \\*\\*not bold\\*\\* \\_nor this\\_ \\~\\~nor this\\~\\~ — 0 votes',
      '- \\[a link\\](https://evil.example) !\\[an image\\](https://evil.example/x.png) — 0 votes',
      '- \\<img src=x onerror=alert(1)\\> \\| cell \\| — 0 votes',
      '- \\`code\\` and \\\\ and \\&amp; and \\&#38; — 0 votes',
      '- line one line two - an item it would open — 0 votes'
    ]);
  });

  it('escapes every # of a heading, which a trailing one would close', () => {
    expect(markdownText('Retro #42 #', { heading: true })).toBe('Retro \\#42 \\#');
    expect(summaryToMarkdown(buildRetroSummary({ ...session, name: '## Sprint #42' }, team), en)).toMatch(/^# \\#\\# Sprint \\#42\n/);
  });

  it('keeps the lines of the Review summary, each escaped on its own, without indentation', () => {
    const markdown = summaryToMarkdown(buildRetroSummary({ ...session, reviewSummary: '    indented code?\n# heading?\n\n\n- item?' }, team), en);
    expect(markdown).toContain('## Summary\n\nindented code?  \n\\# heading?\n\n\\- item?\n');
  });

  it('drops control characters and names an untitled session by its kind', () => {
    expect(markdownText('a\u0000b\u0007c\u2028d')).toBe('abc d');
    expect(summaryToMarkdown(buildRetroSummary({ ...session, name: '' }, team), en)).toMatch(/^# Retrospective\n/);
  });
});

describe('a health check as a document', () => {
  const healthCheck = {
    name: 'Q4 health',
    date: '01/12/2026',
    status: 'CLOSED',
    phase: 'CLOSE',
    templateName: 'Team health',
    participants: [{ id: 'ada', name: 'Ada' }],
    settings: { isAnonymous: true, revealRoti: false },
    dimensions: [
      { id: 'd1', name: 'Ownership' },
      { id: 'd2', name: '' }
    ],
    ratings: { ada: { d1: { rating: 4, comment: 'Good' } } },
    actions: [{ id: 'a1', text: 'Own it', assigneeId: 'ada', done: false, type: 'new', linkedTicketId: 'd1' }]
  };

  it('gives each dimension its average, its scores and comments, and its actions', () => {
    expect(summaryToMarkdown(buildHealthCheckSummary(healthCheck, team), en)).toBe(`# Q4 health

- Type: Health check
- Team: Platform
- Template: Team health
- Date: 01/12/2026
- Participants: 1 (anonymous session)

## Dimensions

### Ownership

- Average: 4.0 / 5 (1 rating)
- Ratings by score: 1: 0 · 2: 0 · 3: 0 · 4: 1 · 5: 0

#### Comments

- Good

#### Actions

- [ ] Own it — Assignee: Ada · Status: Open

### Dimension 2

- Average: No ratings.
- Ratings by score: 1: 0 · 2: 0 · 3: 0 · 4: 0 · 5: 0

## Actions

- [ ] Own it — Assignee: Ada · Status: Open · Topic: Ownership
`);
  });

  it('writes it as plain text for an e-mail', () => {
    const text = summaryToPlainText(buildHealthCheckSummary(healthCheck, team), fr);
    expect(text).toContain('Q4 health\n=========');
    expect(text).toContain('Dimensions\n----------');
    expect(text).toContain('Moyenne\u00a0: 4,0 / 5 (1 note)');
    expect(text).toContain('- Own it — Responsable\u00a0: Ada · Statut\u00a0: Ouverte');
    expect(text).not.toContain('[ ]');
    expect(text).not.toContain('\\');
  });
});

describe('a retrospective as plain text', () => {
  it('keeps the texts as they were typed, on one line each, and the summary lines', () => {
    const text = summaryToPlainText(buildRetroSummary({ ...session, tickets: [{ id: 't', colId: 'c1', text: '**bold**\nnext', groupId: null, votes: [] }], groups: [], reviewSummary: 'One  \nTwo' }, team), en);
    expect(text).toContain('- **bold** next — 0 votes');
    expect(text).toContain('Summary\n-------\n\nOne\nTwo\n');
  });
});

describe('the document blocks and the app translator', () => {
  it('reads the same with the app dictionaries as with the server labels', () => {
    const app = { t: createTranslator('fr'), tp: createPluralTranslator('fr'), locale: 'fr' };
    const summary = buildRetroSummary(session, team);
    expect(summaryBlocks(summary, app as never)).toEqual(summaryBlocks(summary, fr));
  });

  it('writes a score with one decimal and the locale decimal mark', () => {
    expect(formatSummaryScore(3.456, 'en')).toBe('3.5');
    expect(formatSummaryScore(3.456, 'fr-CH')).toMatch(/^3[.,]5$/);
    expect(formatSummaryScore(4, 'de-DE')).toBe('4,0');
    expect(formatSummaryScore(4, 'not a locale!')).toBe('4.0');
  });
});
