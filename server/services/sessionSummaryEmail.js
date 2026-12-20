import { escapeHtml } from './security.js';
import { resolveEmailLanguage } from './emailTemplates.js';
import { summaryBlocks, summaryToPlainText } from '../../utils/sessionSummaryDocument.js';
import { summaryTranslator } from '../../utils/sessionSummaryLabels.js';

/**
 * The summary e-mail of a session (docs/agents/export-share.md, docs/agents/email.md):
 * a short greeting, who shares what, then the summary itself — as plain text
 * and as simple HTML, both rendered from the same document blocks the
 * downloads and the print view use (`utils/sessionSummaryDocument.js`).
 *
 * The server writes all of it from the stored session and the team record:
 * nothing of it comes from the request but the language, which selects one of
 * the two supported sets of words and nothing else. Every value from the
 * session is escaped for the HTML part; the subject carries no line break.
 *
 * French follows the dictionaries' typography: U+00A0 before ":" and inside
 * « ».
 */

const WORDS = {
  en: {
    hello: 'Hello,',
    of: { retrospective: 'the retrospective', healthCheck: 'the health check' },
    subject: (of, name, team) => `Summary of ${of} "${name}"${team ? ` (${team})` : ''}`,
    shares: (sender, of, name, team) =>
      `${sender || 'Your facilitator'} shares the summary of ${of} "${name}"${team ? ` of the team ${team}` : ''}.`,
    footer: 'Sent from RetroGemini.'
  },
  fr: {
    hello: 'Bonjour,',
    of: { retrospective: 'de la rétrospective', healthCheck: 'du bilan de santé' },
    subject: (of, name, team) => `Synthèse ${of} «\u00a0${name}\u00a0»${team ? ` (${team})` : ''}`,
    shares: (sender, of, name, team) =>
      `${sender || 'Votre facilitateur'} vous transmet la synthèse ${of} «\u00a0${name}\u00a0»${team ? ` de l'équipe ${team}` : ''}.`,
    footer: 'Envoyé depuis RetroGemini.'
  }
};

// Line breaks and other control characters: a subject is one header line.
// eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
const NOT_ONE_LINE = /[\u0000-\u001F\u007F\u0085\u2028\u2029]+/g;
const oneLine = (value) => String(value ?? '').replace(NOT_ONE_LINE, ' ').replace(/ {2,}/g, ' ').trim();
const LINE_BREAK = /\r\n?|[\n\u0085\u2028\u2029]/g;

/**
 * @param {import('../../utils/sessionSummaryDocument.js').SummaryListItem[]} items
 * @returns {string}
 */
const htmlList = (items) =>
  `<ul>${items
    .map((item) => {
      const text = escapeHtml(oneLine(item.text));
      const details = (item.details ?? []).filter(Boolean).map((detail) => escapeHtml(oneLine(detail)));
      const children = item.children?.length ? htmlList(item.children) : '';
      return `<li>${item.strong && text ? `<strong>${text}</strong>` : text}${details.length ? ` — ${details.join(' · ')}` : ''}${children}</li>`;
    })
    .join('')}</ul>`;

/** @param {string} text */
const htmlParagraphs = (text) =>
  String(text)
    .split(/(?:\r\n?|\n)\s*(?:\r\n?|\n)/)
    .map((paragraph) => paragraph.split(LINE_BREAK).map((line) => escapeHtml(oneLine(line))).filter(Boolean))
    .filter((lines) => lines.length)
    .map((lines) => `<p>${lines.join('<br>')}</p>`)
    .join('\n');

/**
 * The blocks of a summary as HTML: headings, lists and paragraphs, nothing
 * else — no style, no image, no link.
 *
 * @param {import('../../utils/sessionSummaryDocument.js').SummaryBlock[]} blocks
 * @param {import('../../utils/sessionSummaryLabels.js').SummaryLabels} labels
 * @returns {string}
 */
export const summaryBlocksToHtml = (blocks, labels) =>
  blocks
    .map((block) => {
      switch (block.type) {
        case 'title':
          return `<h1>${escapeHtml(oneLine(block.text))}</h1>`;
        case 'heading':
          return `<h${block.level}>${escapeHtml(oneLine(block.text))}</h${block.level}>`;
        case 'fields':
          return `<ul>${block.items
            .map((item) => `<li>${escapeHtml(labels.t('sessionExport.doc.field', { label: oneLine(item.label), value: oneLine(item.value) }))}</li>`)
            .join('')}</ul>`;
        case 'list':
          return htmlList(block.items);
        case 'note':
          return `<p><em>${escapeHtml(oneLine(block.text))}</em></p>`;
        default:
          return htmlParagraphs(block.text);
      }
    })
    .join('\n');

/**
 * The summary e-mail: `{ subject, text, html }`.
 *
 * @param {{
 *   summary: import('../../utils/sessionSummary.js').SessionSummary,
 *   language?: unknown,
 *   senderName?: string
 * }} input  `senderName`: the facilitator who sends it, from the team roster.
 */
export const buildSessionSummaryEmail = ({ summary, language, senderName = '' }) => {
  const resolved = resolveEmailLanguage(language);
  const words = WORDS[resolved];
  const labels = summaryTranslator(resolved);
  const of = words.of[summary.kind === 'retrospective' ? 'retrospective' : 'healthCheck'];
  const name = oneLine(summary.name) || labels.t(summary.kind === 'retrospective' ? 'sessionExport.doc.kind.retrospective' : 'sessionExport.doc.kind.healthCheck');
  const team = oneLine(summary.teamName);
  const sender = oneLine(senderName);
  const shares = words.shares(sender, of, name, team);

  return {
    subject: oneLine(words.subject(of, name, team)),
    text: `${words.hello}

${shares}

${summaryToPlainText(summary, labels)}
-- 
${words.footer}
`,
    html: `<p>${words.hello}</p>
<p>${escapeHtml(shares)}</p>
<hr>
${summaryBlocksToHtml(summaryBlocks(summary, labels), labels)}
<hr>
<p>${words.footer}</p>`
  };
};
