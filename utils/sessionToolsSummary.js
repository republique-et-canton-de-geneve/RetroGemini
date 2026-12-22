import { cleanKudosMessage, readKudos } from './kudos.js';
import { pollTally, readPolls } from './polls.js';

/**
 * Kudos and quick polls in a session summary (docs/agents/export-share.md,
 * docs/agents/session-tools.md): the data `sessionSummary.js` adds to both
 * session types, and the document blocks and CSV rows its renderers add for
 * them. Pure and plain JavaScript, as the rest of the summary, so the summary
 * e-mail says what the downloads say.
 *
 * ## The anonymity rule
 *
 * A kudos names its recipient, as every screen does. Its sender is named
 * outside an anonymous session and never in one, so `sender` is `null` there,
 * whatever the stored entry says. A poll gives how many participants answered
 * and, unless its author or the facilitator hid its results, each option's
 * count and share; never who answered what, in any session. Who left the
 * session counts neither as having answered nor in the results, as on the
 * Polls tab.
 */

/** @typedef {import('./sessionSummaryLabels.js').SummaryLabels} SummaryLabels */
/** @typedef {import('./sessionSummaryDocument.js').SummaryBlock} SummaryBlock */

/**
 * @typedef {Object} SummaryKudos
 * @property {string} kind  One of `KUDOS_KINDS` (utils/kudos.js).
 * @property {string} recipient  The recipient's name; empty when the id names nobody known.
 * @property {string | null} sender  The sender's name, empty when the id names nobody known; `null` in an anonymous session.
 * @property {string} message  One line, possibly empty.
 */

/**
 * @typedef {Object} SummaryPollResult
 * @property {string} label
 * @property {number} count
 * @property {number} share  From 0 to 1.
 */

/**
 * @typedef {Object} SummaryPoll
 * @property {string} question
 * @property {boolean} closed
 * @property {number} answered  How many of the participants still in the session answered.
 * @property {SummaryPollResult[] | null} results  Each option's count and share; `null` while they are hidden.
 */

/**
 * @typedef {Object} SessionToolsSummary
 * @property {SummaryKudos[]} kudos  In the order they were given.
 * @property {SummaryPoll[]} polls  In the order they were asked.
 */

const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const byCreation = (a, b) => a.createdAt - b.createdAt;

/**
 * The kudos and polls of a stored session, as summary data.
 *
 * @param {Record<string, any>} record  The stored session.
 * @param {Map<string, string>} names  Person id → name: the team's members, former members and the session's participants.
 * @param {boolean} anonymous
 * @param {Set<string>} left  Who the facilitator marked as having left.
 * @returns {SessionToolsSummary}
 */
export const summarizeSessionTools = (record, names, anonymous, left) => ({
  kudos: readKudos(record.kudos)
    .slice()
    .sort(byCreation)
    .map((entry) => ({
      kind: entry.kind,
      recipient: names.get(entry.toId) ?? '',
      sender: anonymous ? null : names.get(entry.fromId) ?? '',
      message: cleanKudosMessage(entry.message)
    })),
  polls: readPolls(record.polls)
    .slice()
    .sort(byCreation)
    .map((poll) => {
      const tally = pollTally(poll, (personId) => !left.has(personId));
      return {
        question: textOf(poll.question),
        closed: poll.closed === true,
        answered: tally.answered,
        results: poll.revealed === true
          ? tally.options.map((option) => ({ label: textOf(option.label), count: option.count, share: option.share }))
          : null
      };
    })
});

const percentFormats = new Map();

/**
 * A share as a whole percentage, the reader's way ("67%", « 67 % »), as the
 * Polls tab writes it (`formatPercent`, components/dashboard/insights/insightsFormat.ts).
 *
 * @param {number} share
 * @param {string} locale
 */
export const formatSummaryPercent = (share, locale) => {
  if (!percentFormats.has(locale)) {
    let format;
    try {
      format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
    } catch {
      // An unknown locale writes the English way.
      format = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 });
    }
    percentFormats.set(locale, format);
  }
  return percentFormats.get(locale).format(share);
};

/** @param {string} name @param {SummaryLabels} labels */
const personText = (name, labels) => name || labels.t('kudos.doc.someone');

/** @param {SummaryKudos} entry @param {SummaryLabels} labels */
const kudosKindText = (entry, labels) => labels.t(`kudos.kind.${entry.kind}`);

/**
 * The summary's Kudos and Polls sections, as document blocks; nothing for a
 * session that has neither.
 *
 * @param {SessionToolsSummary} summary
 * @param {SummaryLabels} labels
 * @returns {SummaryBlock[]}
 */
export const sessionToolBlocks = (summary, labels) => {
  const blocks = [];
  if (summary.kudos.length) {
    blocks.push({ type: 'heading', level: 2, text: labels.t('kudos.doc.title') });
    blocks.push({
      type: 'list',
      items: summary.kudos.map((entry) => {
        const details = [];
        if (entry.message) details.push(entry.message);
        if (entry.sender !== null) details.push(labels.t('kudos.doc.from', { name: personText(entry.sender, labels) }));
        return {
          text: labels.t('kudos.doc.entry', { kind: kudosKindText(entry, labels), recipient: personText(entry.recipient, labels) }),
          details
        };
      })
    });
  }
  if (summary.polls.length) {
    blocks.push({ type: 'heading', level: 2, text: labels.t('polls.doc.title') });
    for (const poll of summary.polls) {
      blocks.push({ type: 'heading', level: 3, text: poll.question });
      blocks.push({
        type: 'note',
        text: `${labels.tp('polls.doc.answered', poll.answered)} · ${labels.t(poll.closed ? 'polls.doc.closed' : 'polls.doc.open')}`
      });
      blocks.push(
        poll.results
          ? {
              type: 'list',
              items: poll.results.map((result) => ({
                text: result.label,
                details: [labels.tp('polls.doc.result', result.count, { share: formatSummaryPercent(result.share, labels.locale) })]
              }))
            }
          : { type: 'note', text: labels.t('polls.doc.notRevealed') }
      );
    }
  }
  return blocks;
};

/**
 * The summary's kudos and polls as CSV records, each section after an empty
 * record; nothing for a session that has neither. The Sent by column exists
 * only outside an anonymous session.
 *
 * @param {SessionToolsSummary & { anonymous: boolean }} summary
 * @param {SummaryLabels} labels
 * @returns {unknown[][]}
 */
export const sessionToolRows = (summary, labels) => {
  const rows = [];
  if (summary.kudos.length) {
    const named = !summary.anonymous;
    rows.push([]);
    rows.push([
      labels.t('kudos.doc.kindHeader'),
      labels.t('kudos.doc.recipient'),
      ...(named ? [labels.t('kudos.doc.sender')] : []),
      labels.t('kudos.doc.message')
    ]);
    for (const entry of summary.kudos) {
      rows.push([
        kudosKindText(entry, labels),
        personText(entry.recipient, labels),
        ...(named ? [personText(entry.sender ?? '', labels)] : []),
        entry.message
      ]);
    }
  }
  if (summary.polls.length) {
    rows.push([]);
    rows.push([
      labels.t('polls.doc.pollHeader'),
      labels.t('polls.doc.optionHeader'),
      labels.t('polls.doc.answersHeader'),
      labels.t('polls.doc.shareHeader')
    ]);
    for (const poll of summary.polls) {
      if (!poll.results) {
        rows.push([poll.question, labels.t('polls.doc.notRevealed'), poll.answered, '']);
        continue;
      }
      for (const result of poll.results) {
        rows.push([poll.question, result.label, result.count, formatSummaryPercent(result.share, labels.locale)]);
      }
    }
  }
  return rows;
};
