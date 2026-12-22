// @vitest-environment node
import { describe, expect, it } from 'vitest';
import enKudos from '../i18n/locales/en/kudos';
import frKudos from '../i18n/locales/fr/kudos';
import enPolls from '../i18n/locales/en/polls';
import frPolls from '../i18n/locales/fr/polls';
import { KUDOS_KINDS } from '../utils/kudos.js';
import { buildHealthCheckSummary, buildRetroSummary } from '../utils/sessionSummary.js';
import { summaryToMarkdown, summaryToPlainText } from '../utils/sessionSummaryDocument.js';
import { summaryToCsv } from '../utils/sessionSummaryCsv.js';
import { summaryTranslator } from '../utils/sessionSummaryLabels.js';
import { SESSION_TOOLS_SUMMARY_LABELS } from '../utils/sessionToolsSummaryLabels.js';

/**
 * Kudos and quick polls in the meeting export (docs/agents/export-share.md,
 * docs/agents/session-tools.md): the Markdown, plain text (the e-mail), print
 * view and CSV list the kudos under the session's anonymity rule — the sender
 * is named outside an anonymous session, never in one — and the polls with
 * how many answered, their results only once revealed, and never who
 * answered what.
 */

const en = summaryTranslator('en');
const fr = summaryTranslator('fr', 'fr-CH');

// A CSV's records with the padding every record gets to the widest one
// (`csvDocument`) taken off, one per line.
const records = (csv: string) =>
  csv.replace(/^\uFEFF/, '').split('\r\n').map((line) => line.replace(/,+$/, '')).join('\n');

const team = { name: 'Platform', members: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }] };

const tools = {
  kudos: [
    { id: 'k2', kind: 'impressive', fromId: 'bob', toId: 'ada', createdAt: 2 },
    { id: 'k1', kind: 'thanks', fromId: 'ada', toId: 'bob', message: 'For the *demo*', createdAt: 1 },
    { id: 'k3', kind: 'thanks', fromId: 'ada', toId: 'ada', createdAt: 3 }
  ],
  polls: [
    {
      id: 'p1', authorId: 'ada', question: 'Ship on Friday?', preset: 'yesNo', createdAt: 1, revealed: true, closed: true,
      options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }],
      answers: { ada: 'yes', bob: 'yes', cid: 'no', gone: 'no' }
    },
    {
      id: 'p2', authorId: 'bob', question: 'Pizza or sushi?', preset: 'custom', createdAt: 2,
      options: [{ id: 'o1', label: 'Pizza' }, { id: 'o2', label: 'Sushi' }],
      answers: { ada: 'o2' }
    }
  ]
};

const retro = (extra: Record<string, unknown> = {}) => ({
  name: 'Sprint 42',
  date: '20/12/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }, { id: 'cid', name: 'Cid' }, { id: 'gone', name: 'Gus' }],
  leftUsers: ['gone'],
  columns: [{ id: 'c1', title: 'Went well' }],
  settings: { isAnonymous: false },
  tickets: [],
  groups: [],
  actions: [],
  ...tools,
  ...extra
});

const healthCheck = (extra: Record<string, unknown> = {}) => ({
  name: 'Q4 health',
  date: '20/12/2026',
  templateName: 'Team health',
  participants: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }],
  leftUsers: ['gone'],
  settings: { isAnonymous: false },
  dimensions: [],
  ratings: {},
  actions: [],
  ...tools,
  ...extra
});

describe('kudos and polls in a session summary', () => {
  it('lists the kudos in the order they were given, with their sender, and the polls with their revealed results', () => {
    const summary = buildRetroSummary(retro(), team);
    expect(summary.kudos).toEqual([
      { kind: 'thanks', recipient: 'Bob', sender: 'Ada', message: 'For the *demo*' },
      { kind: 'impressive', recipient: 'Ada', sender: 'Bob', message: '' }
    ]);
    expect(summary.polls).toEqual([
      // Gus left the session: his answer does not count.
      { question: 'Ship on Friday?', closed: true, answered: 3, results: [{ label: 'Yes', count: 2, share: 2 / 3 }, { label: 'No', count: 1, share: 1 / 3 }] },
      { question: 'Pizza or sushi?', closed: false, answered: 1, results: null }
    ]);
  });

  it('never names a kudos’ sender in an anonymous session, in a retrospective or a health check', () => {
    for (const summary of [
      buildRetroSummary(retro({ settings: { isAnonymous: true } }), team),
      buildHealthCheckSummary(healthCheck({ settings: { isAnonymous: true } }), team)
    ]) {
      expect(summary.kudos.map((entry: { sender: string | null }) => entry.sender)).toEqual([null, null]);
      const markdown = summaryToMarkdown(summary, en);
      expect(markdown).toContain('- Thank you for Bob — For the \\*demo\\*\n');
      expect(markdown).not.toContain('from Ada');
      const csv = records(summaryToCsv(summary, en));
      expect(csv).toContain('\nKudos,Recipient,Message\nThank you,Bob,For the *demo*\nImpressive,Ada\n');
      expect(csv).not.toContain('Sent by');
    }
  });

  it('writes the sections as Markdown, and as the e-mail’s plain text', () => {
    const markdown = summaryToMarkdown(buildRetroSummary(retro(), team), en);
    expect(markdown).toContain(`## Kudos

- Thank you for Bob — For the \\*demo\\* · from Ada
- Impressive for Ada — from Bob

## Polls

### Ship on Friday?

_Answered by 3 participants · Closed_

- Yes — 2 answers · 67%
- No — 1 answer · 33%

### Pizza or sushi?

_Answered by 1 participant · Open_

_Results not revealed._
`);
    const text = summaryToPlainText(buildHealthCheckSummary(healthCheck(), team), fr);
    // A card addressed to someone ("Merci pour Bob" said thanks for Bob), and
    // no "de" to elide before a name that starts with a vowel ("de Ada").
    expect(text).toContain('Kudos\n-----\n\n- Pour Bob\u00a0: Merci — For the *demo* · envoyé par Ada\n- Pour Ada\u00a0: Impressionnant — envoyé par Bob\n');
    // An option is content, written in the session's language; the counts are the reader's.
    expect(text).toContain('- Yes — 2 réponses · 67%');
  });

  // "Quelle fierté" and "Quel bonheur" read as translated from the English.
  it('writes the French words a team writes on a kudos card', () => {
    expect(KUDOS_KINDS.map((kind: string) => fr.t(`kudos.kind.${kind}`))).toEqual([
      'Merci', 'Bravo', 'Chapeau', 'Félicitations', 'Impressionnant', 'Un vrai plaisir'
    ]);
    const kinds = { kudos: [{ id: 'k1', kind: 'proud', fromId: 'ada', toId: 'bob', createdAt: 1 }, { id: 'k2', kind: 'happy', fromId: 'bob', toId: 'ada', createdAt: 2 }] };
    const summary = buildRetroSummary(retro(kinds), team);
    expect(summaryToMarkdown(summary, fr)).toContain('- Pour Bob\u00a0: Chapeau — envoyé par Ada\n- Pour Ada\u00a0: Un vrai plaisir — envoyé par Bob\n');
    expect(records(summaryToCsv(summary, fr))).toContain('\n\nKudos,Destinataire,Envoyé par,Message\nChapeau,Bob,Ada\nUn vrai plaisir,Ada,Bob\n');
  });

  // Kudos go to any member of the team, in the session or not: the export
  // names them from the team's members, as the session's screens do.
  it('names a member who received a kudos without being in the session', () => {
    const withDora = { ...team, members: [...team.members, { id: 'dora', name: 'Dora' }] };
    const absent = { kudos: [{ id: 'k1', kind: 'thanks', fromId: 'ada', toId: 'dora', createdAt: 1 }] };
    for (const summary of [buildRetroSummary(retro(absent), withDora), buildHealthCheckSummary(healthCheck(absent), withDora)]) {
      expect(summary.kudos).toEqual([{ kind: 'thanks', recipient: 'Dora', sender: 'Ada', message: '' }]);
      expect(summaryToMarkdown(summary, en)).toContain('- Thank you for Dora — from Ada\n');
      expect(records(summaryToCsv(summary, en))).toContain('\nThank you,Dora,Ada\n');
    }
  });

  it('adds no section to a session without kudos or polls', () => {
    const markdown = summaryToMarkdown(buildRetroSummary(retro({ kudos: undefined, polls: 'broken' }), team), en);
    expect(markdown).not.toContain('## Kudos');
    expect(markdown).not.toContain('## Polls');
  });

  it('writes the kudos and the polls into the CSV, a poll’s results only once revealed', () => {
    const csv = records(summaryToCsv(buildRetroSummary(retro(), team), en));
    expect(csv).toContain('\n\nKudos,Recipient,Sent by,Message\nThank you,Bob,Ada,For the *demo*\nImpressive,Ada,Bob\n');
    expect(csv).toContain('\n\nPoll,Option,Answers,Share\nShip on Friday?,Yes,2,67%\nShip on Friday?,No,1,33%\nPizza or sushi?,Results not revealed.,1\n');
  });

  it('re-declares the dictionaries’ own export words, in both languages', () => {
    const exportEntries = (dictionary: Record<string, string>) =>
      Object.fromEntries(Object.entries(dictionary).filter(([key]) => key.startsWith('kudos.doc.') || key.startsWith('kudos.kind.') || key.startsWith('polls.doc.')));
    expect(SESSION_TOOLS_SUMMARY_LABELS.en).toEqual({ ...exportEntries(enKudos), ...exportEntries(enPolls) });
    expect(SESSION_TOOLS_SUMMARY_LABELS.fr).toEqual({ ...exportEntries(frKudos), ...exportEntries(frPolls) });
  });
});
