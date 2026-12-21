import { describe, expect, it } from 'vitest';
import { buildSessionSummaryEmail, summaryBlocksToHtml } from '../server/services/sessionSummaryEmail.js';
import { buildHealthCheckSummary, buildRetroSummary } from '../utils/sessionSummary.js';
import { summaryBlocks } from '../utils/sessionSummaryDocument.js';
import { summaryTranslator } from '../utils/sessionSummaryLabels.js';

/**
 * The summary e-mail's words and HTML (docs/agents/email.md,
 * docs/agents/export-share.md): the sender's language, French typography,
 * and every value from the session escaped.
 */

const hostile = {
  name: 'Sprint <script>alert(1)</script>\r\nBcc: victim@evil.example',
  date: '20/12/2026',
  status: 'CLOSED',
  phase: 'CLOSE',
  participants: [{ id: 'ada', name: 'Ada <b>' }],
  columns: [{ id: 'c1', title: 'Went "well"' }],
  settings: { isAnonymous: false },
  tickets: [{ id: 't1', colId: 'c1', text: '<img src=x onerror=alert(1)>', groupId: null, votes: [] }],
  groups: [],
  actions: [],
  reviewSummary: 'First <i>line</i>\nSecond line\n\n\nThird & last'
};
const team = { name: 'R&D', members: [] };

describe('the summary e-mail', () => {
  it('has a one-line subject, whatever the session name holds', () => {
    const mail = buildSessionSummaryEmail({ summary: buildRetroSummary(hostile, team), language: 'en', senderName: 'Ada' });
    expect(mail.subject).toBe('Summary of the retrospective "Sprint <script>alert(1)</script> Bcc: victim@evil.example" (R&D)');
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it('escapes every session value in the HTML part', () => {
    const { html } = buildSessionSummaryEmail({ summary: buildRetroSummary(hostile, team), language: 'en', senderName: 'Eve <script>' });
    expect(html).not.toMatch(/<script|<img|<b>|<i>/i);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Eve &lt;script&gt; shares the summary');
    expect(html).toContain('<h3>Went &quot;well&quot;</h3>');
    expect(html).toContain('<p>First &lt;i&gt;line&lt;/i&gt;<br>Second line</p>\n<p>Third &amp; last</p>');
  });

  it('writes the plain text part with the summary under the greeting', () => {
    const { text } = buildSessionSummaryEmail({ summary: buildRetroSummary({ ...hostile, name: 'Sprint 42' }, team), language: 'en', senderName: 'Ada' });
    expect(text.startsWith('Hello,\n\nAda shares the summary of the retrospective "Sprint 42" of the team R&D.\n\nSprint 42\n=========\n')).toBe(true);
    expect(text).toContain('- <img src=x onerror=alert(1)> — 0 votes');
    expect(text.endsWith('-- \nSent from RetroGemini.\n')).toBe(true);
  });

  it('is written in French with its typography, and in English for anything else', () => {
    const summary = buildHealthCheckSummary({ name: 'Bilan T4', templateName: 'Santé', dimensions: [], settings: {}, participants: [] }, { name: 'Équipe A' });
    const fr = buildSessionSummaryEmail({ summary, language: 'fr', senderName: '' });
    expect(fr.subject).toBe('Synthèse du bilan de santé «\u00a0Bilan T4\u00a0» (Équipe A)');
    expect(fr.text).toContain("Votre facilitateur vous transmet la synthèse du bilan de santé «\u00a0Bilan T4\u00a0» de l'équipe Équipe A.");
    expect(fr.text).toContain('Modèle\u00a0: Santé');
    expect(fr.text).not.toMatch(/ [?!:;»]|« /);
    expect(fr.html).toContain('<p>Bonjour,</p>');

    const other = buildSessionSummaryEmail({ summary, language: 'de' });
    expect(other.subject).toBe('Summary of the health check "Bilan T4" (Équipe A)');
    expect(other.text).toContain('Your facilitator shares the summary of the health check');
  });

  it('names an untitled session by its kind, and leaves out a team it does not know', () => {
    const retro = buildSessionSummaryEmail({ summary: buildRetroSummary({ name: ' ' }), language: 'fr' });
    expect(retro.subject).toBe('Synthèse de la rétrospective «\u00a0Rétrospective\u00a0»');
    expect(retro.text).toContain('Votre facilitateur vous transmet la synthèse de la rétrospective «\u00a0Rétrospective\u00a0».');
    const healthCheck = buildSessionSummaryEmail({ summary: buildHealthCheckSummary({}), language: 'en' });
    expect(healthCheck.subject).toBe('Summary of the health check "Health check"');
  });
});

describe('the summary blocks as HTML', () => {
  it('renders groups, details, notes and nested lists', () => {
    const labels = summaryTranslator('en');
    const summary = buildRetroSummary({
      name: 'S',
      columns: [{ id: 'c1', title: 'A' }, { id: 'c2', title: 'B' }],
      tickets: [{ id: 't1', colId: 'c1', text: 'card', groupId: 'g1', votes: ['x'] }],
      groups: [{ id: 'g1', title: 'Group & co', colId: 'c1', votes: ['x', 'y'] }],
      actions: [],
      settings: {}
    }, team);
    const html = summaryBlocksToHtml(summaryBlocks(summary, labels), labels);
    expect(html).toContain('<ul><li><strong>Group &amp; co</strong> — 2 votes<ul><li>card — 1 vote</li></ul></li></ul>');
    expect(html).toContain('<h3>B</h3>\n<p><em>No cards.</em></p>');
    expect(html).toContain('<li>Type: Retrospective</li>');
  });

  it('writes a list item with no detail as its text alone', () => {
    const labels = summaryTranslator('en');
    expect(summaryBlocksToHtml([{ type: 'list', items: [{ text: '', strong: true }, { text: 'plain' }] }], labels)).toBe('<ul><li></li><li>plain</li></ul>');
  });
});
