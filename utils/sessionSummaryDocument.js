/**
 * A session summary laid out as a document (docs/agents/export-share.md):
 * `summaryBlocks` turns the data of `sessionSummary.js` into headings,
 * fields, lists and paragraphs, in the reader's language, and the renderers
 * below write those blocks as Markdown and as plain text. The print view
 * (`components/sessionExport/PrintableSummary.tsx`) and the summary e-mail's
 * HTML (`server/services/sessionSummaryEmail.js`) render the same blocks, so
 * every form of a summary says the same thing in the same order.
 *
 * ## Nothing a participant typed becomes structure
 *
 * Card texts, group titles, column titles, names and the Review summary are
 * text, never Markdown: `markdownText` escapes what Markdown would read as
 * emphasis, code, a link, an image, HTML, a table cell or an entity, and what
 * would open a block at the start of a line (a heading, a quote, a list, a
 * thematic break). A one-line value has its line breaks turned into spaces,
 * so it can neither end its list item nor start another; the Review summary
 * keeps its lines, each escaped on its own.
 */

/** @typedef {import('./sessionSummary.js').SessionSummary} SessionSummary */
/** @typedef {import('./sessionSummary.js').SummaryAction} SummaryAction */
/** @typedef {import('./sessionSummary.js').SummaryScore} SummaryScore */
/** @typedef {import('./sessionSummaryLabels.js').SummaryLabels} SummaryLabels */

/**
 * @typedef {Object} SummaryListItem
 * @property {string} text
 * @property {boolean} [strong]  A group's title, set apart from its cards.
 * @property {string[]} [details]  Said after the text: votes, assignee, status…
 * @property {boolean} [checked]  An action: done or not, written as a task in Markdown.
 * @property {SummaryListItem[]} [children]
 */

/**
 * @typedef {{ type: 'title', text: string }
 *   | { type: 'heading', level: 2 | 3 | 4, text: string }
 *   | { type: 'fields', items: { label: string, value: string }[] }
 *   | { type: 'list', items: SummaryListItem[] }
 *   | { type: 'note', text: string }
 *   | { type: 'paragraphs', text: string }} SummaryBlock
 */

const decimalMarks = new Map();
const decimalMarkFor = (locale) => {
  if (!decimalMarks.has(locale)) {
    let mark = '.';
    try {
      mark = new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === 'decimal')?.value ?? '.';
    } catch {
      // An unknown locale writes the English mark.
    }
    decimalMarks.set(locale, mark);
  }
  return decimalMarks.get(locale);
};

/**
 * A score as the screens write it: one decimal, the reader's decimal mark
 * (`i18n/formatNumber.ts`, `localizeDecimal`).
 *
 * @param {number} value
 * @param {string} locale
 */
export const formatSummaryScore = (value, locale) => value.toFixed(1).replace('.', decimalMarkFor(locale));

/**
 * "3.8 / 5 (4 votes)": a score with how many gave it.
 *
 * @param {SummaryScore} score
 * @param {SummaryLabels} labels
 * @param {'votes' | 'ratings'} [unit]
 */
const scoreText = (score, labels, unit = 'votes') =>
  `${labels.t('sessionExport.doc.score', { score: formatSummaryScore(score.average, labels.locale) })} (${labels.tp(`sessionExport.doc.${unit}`, score.votes)})`;

const PRIORITY_KEYS = {
  high: 'sessionExport.doc.priorityHigh',
  medium: 'sessionExport.doc.priorityMedium',
  low: 'sessionExport.doc.priorityLow'
};

/**
 * An action's assignee as the document names it.
 *
 * @param {SummaryAction} action
 * @param {SummaryLabels} labels
 */
export const assigneeText = (action, labels) => {
  if (action.assignee) return action.assignee;
  return labels.t(action.assigneeMissing ? 'sessionExport.doc.formerMember' : 'sessionExport.doc.unassigned');
};

/** @param {SummaryAction} action @param {SummaryLabels} labels */
export const statusText = (action, labels) =>
  labels.t(action.done ? 'sessionExport.doc.statusDone' : 'sessionExport.doc.statusOpen');

/** @param {SummaryAction} action @param {SummaryLabels} labels */
export const priorityText = (action, labels) => (action.priority ? labels.t(PRIORITY_KEYS[action.priority]) : '');

/** @param {SummaryAction} action @param {SummaryLabels} labels */
export const topicText = (action, labels) =>
  action.rotiFollowUp ? labels.t('sessionExport.doc.rotiFollowUp') : action.topic ?? '';

const field = (labels, labelKey, value) => labels.t('sessionExport.doc.field', { label: labels.t(labelKey), value });

/**
 * One action as a list item: its text, then who, its status and, when it has
 * them, its priority, due date and topic.
 *
 * @param {SummaryAction} action
 * @param {SummaryLabels} labels
 * @param {{ withTopic?: boolean }} [options]
 * @returns {SummaryListItem}
 */
const actionItem = (action, labels, { withTopic = true } = {}) => {
  const details = [
    field(labels, 'sessionExport.doc.assignee', assigneeText(action, labels)),
    field(labels, 'sessionExport.doc.status', statusText(action, labels))
  ];
  if (action.priority) details.push(field(labels, 'sessionExport.doc.priority', priorityText(action, labels)));
  if (action.dueDate) details.push(field(labels, 'sessionExport.doc.dueDate', action.dueDate));
  const topic = topicText(action, labels);
  if (withTopic && topic) details.push(field(labels, 'sessionExport.doc.topic', topic));
  return { text: action.text, details, checked: action.done };
};

/**
 * @param {SummaryAction[]} actions
 * @param {SummaryLabels} labels
 * @param {{ withTopic?: boolean }} [options]
 * @returns {SummaryBlock}
 */
const actionsBlock = (actions, labels, options) =>
  actions.length
    ? { type: 'list', items: actions.map((action) => actionItem(action, labels, options)) }
    : { type: 'note', text: labels.t('sessionExport.doc.noActions') };

const kindLabel = (summary, labels) =>
  labels.t(summary.kind === 'retrospective' ? 'sessionExport.doc.kind.retrospective' : 'sessionExport.doc.kind.healthCheck');

/**
 * The fields every summary opens with: what it is, whose, when, who took part
 * and the scores the room revealed.
 *
 * @param {SessionSummary} summary
 * @param {SummaryLabels} labels
 * @returns {{ label: string, value: string }[]}
 */
export const summaryFields = (summary, labels) => {
  const items = [{ label: labels.t('sessionExport.doc.type'), value: kindLabel(summary, labels) }];
  if (summary.teamName) items.push({ label: labels.t('sessionExport.doc.team'), value: summary.teamName });
  if (summary.kind === 'healthCheck' && summary.templateName) {
    items.push({ label: labels.t('sessionExport.doc.template'), value: summary.templateName });
  }
  if (summary.date) items.push({ label: labels.t('sessionExport.doc.date'), value: summary.date });
  const who = summary.anonymous
    ? labels.t('sessionExport.doc.anonymous')
    : summary.participantNames.join(', ');
  items.push({
    label: labels.t('sessionExport.doc.participants'),
    value: who ? `${summary.participantCount} (${who})` : String(summary.participantCount)
  });
  if (summary.kind === 'retrospective' && summary.mood) {
    items.push({ label: labels.t('sessionExport.doc.mood'), value: scoreText(summary.mood, labels) });
  }
  if (summary.roti) items.push({ label: labels.t('sessionExport.doc.roti'), value: scoreText(summary.roti, labels) });
  return items;
};

const votesDetail = (labels, votes) => labels.tp('sessionExport.doc.votes', votes);

/**
 * @param {import('./sessionSummary.js').SummaryCard} card
 * @param {SummaryLabels} labels
 * @param {boolean} votesAlways
 * @returns {SummaryListItem}
 */
const cardItem = (card, labels, votesAlways) => {
  const details = [];
  if (votesAlways || card.votes > 0) details.push(votesDetail(labels, card.votes));
  if (card.fromColumn) details.push(labels.t('sessionExport.doc.fromColumn', { column: card.fromColumn }));
  return { text: card.text, details };
};

/**
 * @param {import('./sessionSummary.js').RetroSummary} summary
 * @param {SummaryLabels} labels
 * @returns {SummaryBlock[]}
 */
const retroBlocks = (summary, labels) => {
  const blocks = [];
  blocks.push({ type: 'heading', level: 2, text: labels.t('sessionExport.doc.board') });
  summary.columns.forEach((column, index) => {
    blocks.push({ type: 'heading', level: 3, text: column.title || `${labels.t('sessionExport.doc.column')} ${index + 1}` });
    if (column.entries.length === 0) {
      blocks.push({ type: 'note', text: labels.t('sessionExport.doc.noCards') });
      return;
    }
    blocks.push({
      type: 'list',
      items: column.entries.map((entry) =>
        entry.kind === 'group'
          ? {
              text: entry.group.title || labels.t('sessionExport.doc.group'),
              strong: true,
              details: [votesDetail(labels, entry.group.votes)],
              children: entry.group.cards.map((card) => cardItem(card, labels, false))
            }
          : cardItem(entry.card, labels, true)
      )
    });
  });

  blocks.push({ type: 'heading', level: 2, text: labels.t('sessionExport.doc.topics') });
  blocks.push(
    summary.topics.length
      ? {
          type: 'list',
          items: summary.topics.map((topic) => ({
            text: topic.text,
            details: [votesDetail(labels, topic.votes)],
            children: topic.actions.map((action) => ({
              text: action.text,
              details: [field(labels, 'sessionExport.doc.assignee', assigneeText(action, labels))]
            }))
          }))
        }
      : { type: 'note', text: labels.t('sessionExport.doc.noTopics') }
  );

  blocks.push({ type: 'heading', level: 2, text: labels.t('sessionExport.doc.actions') });
  blocks.push(actionsBlock(summary.actions, labels));

  if (summary.reviewSummary) {
    blocks.push({ type: 'heading', level: 2, text: labels.t('sessionExport.doc.reviewSummary') });
    blocks.push({ type: 'paragraphs', text: summary.reviewSummary });
  }
  return blocks;
};

/**
 * @param {import('./sessionSummary.js').HealthCheckSummary} summary
 * @param {SummaryLabels} labels
 * @returns {SummaryBlock[]}
 */
const healthCheckBlocks = (summary, labels) => {
  const blocks = [];
  blocks.push({ type: 'heading', level: 2, text: labels.t('sessionExport.doc.dimensions') });
  summary.dimensions.forEach((dimension, index) => {
    blocks.push({ type: 'heading', level: 3, text: dimension.name || `${labels.t('sessionExport.doc.dimension')} ${index + 1}` });
    blocks.push({
      type: 'fields',
      items: [
        {
          label: labels.t('sessionExport.doc.average'),
          value: dimension.score ? scoreText(dimension.score, labels, 'ratings') : labels.t('sessionExport.doc.noRatings')
        },
        {
          label: labels.t('sessionExport.doc.distribution'),
          value: dimension.counts
            .map((count, rating) => labels.t('sessionExport.doc.ratingCount', { rating: rating + 1, count }))
            .join(' · ')
        }
      ]
    });
    if (dimension.comments.length) {
      blocks.push({ type: 'heading', level: 4, text: labels.t('sessionExport.doc.comments') });
      blocks.push({ type: 'list', items: dimension.comments.map((comment) => ({ text: comment })) });
    }
    if (dimension.actions.length) {
      blocks.push({ type: 'heading', level: 4, text: labels.t('sessionExport.doc.actions') });
      blocks.push(actionsBlock(dimension.actions, labels, { withTopic: false }));
    }
  });

  blocks.push({ type: 'heading', level: 2, text: labels.t('sessionExport.doc.actions') });
  blocks.push(actionsBlock(summary.actions, labels));
  return blocks;
};

/**
 * The document of a summary, as blocks, in the language `labels` speaks.
 *
 * @param {SessionSummary} summary
 * @param {SummaryLabels} labels
 * @returns {SummaryBlock[]}
 */
export const summaryBlocks = (summary, labels) => [
  { type: 'title', text: summary.name || kindLabel(summary, labels) },
  { type: 'fields', items: summaryFields(summary, labels) },
  ...(summary.kind === 'retrospective' ? retroBlocks(summary, labels) : healthCheckBlocks(summary, labels))
];

// Control characters but the line breaks, which are handled on their own.
// eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const LINE_BREAK = /\r\n?|[\n\u0085\u2028\u2029]/g;
const SPACES = /[ \t]+/g;
// What Markdown reads as structure anywhere in a line: escape, code,
// emphasis, strikethrough, link and image brackets, HTML, table cells.
const INLINE = /[\\`*_~[\]<>|]/g;
const HEADING_INLINE = /[\\`*_~[\]<>|#]/g;
// An entity (`&amp;`, `&#38;`), which a renderer would decode.
const ENTITY = /&(?=#?[0-9A-Za-z]+;)/g;

/**
 * One line of text, safe to put in Markdown: no line break, no control
 * character, and nothing Markdown would read as structure.
 *
 * @param {unknown} value
 * @param {{ heading?: boolean, inline?: boolean }} [options]
 *   `heading`: `#` is escaped everywhere, as a trailing one would close the
 *   heading. `inline`: the text follows other text on its line (a field's
 *   value, an item's details), where no block can open.
 * @returns {string}
 */
export const markdownText = (value, { heading = false, inline = false } = {}) => {
  const line = String(value ?? '').replace(CONTROL, '').replace(LINE_BREAK, ' ').replace(SPACES, ' ').trim();
  return escapeLine(line, { heading, inline });
};

const escapeLine = (line, { heading = false, inline = false } = {}) => {
  const escaped = line.replace(heading ? HEADING_INLINE : INLINE, '\\$&').replace(ENTITY, '\\&');
  if (inline) return escaped;
  // A block opens only at the start of a line, and a list item's text is a
  // line of its own to Markdown: a heading, a quote, a list, a setext rule.
  return escaped.replace(/^[#>+\-=]/, '\\$&').replace(/^(\d+)([.)])/, '$1\\$2');
};

/**
 * A text of several lines (the Review summary): each line escaped on its own,
 * its leading spaces dropped (four of them would open a code block), blank
 * lines kept as paragraph breaks and the others as line breaks.
 *
 * @param {string} value
 */
const markdownParagraphs = (value) => {
  const paragraphs = [];
  let lines = [];
  for (const raw of String(value).replace(CONTROL, '').split(LINE_BREAK)) {
    const line = raw.replace(SPACES, ' ').trim();
    if (line) {
      lines.push(escapeLine(line));
    } else if (lines.length) {
      paragraphs.push(lines.join('  \n'));
      lines = [];
    }
  }
  if (lines.length) paragraphs.push(lines.join('  \n'));
  return paragraphs.join('\n\n');
};

/**
 * @param {SummaryListItem[]} items
 * @param {number} depth
 * @returns {string[]}
 */
const markdownList = (items, depth) =>
  items.flatMap((item) => {
    const text = markdownText(item.text);
    const box = item.checked === undefined ? '' : item.checked ? '[x] ' : '[ ] ';
    const details = (item.details ?? []).filter(Boolean).map((detail) => markdownText(detail, { inline: true }));
    const line = `${'  '.repeat(depth)}- ${box}${item.strong && text ? `**${text}**` : text}${details.length ? ` — ${details.join(' · ')}` : ''}`;
    return [line, ...markdownList(item.children ?? [], depth + 1)];
  });

/**
 * The summary as a Markdown document.
 *
 * @param {SessionSummary} summary
 * @param {SummaryLabels} labels
 * @returns {string}
 */
export const summaryToMarkdown = (summary, labels) => {
  const parts = summaryBlocks(summary, labels).map((block) => {
    switch (block.type) {
      case 'title':
        return `# ${markdownText(block.text, { heading: true })}`;
      case 'heading':
        return `${'#'.repeat(block.level)} ${markdownText(block.text, { heading: true })}`;
      case 'fields':
        return block.items
          .map((item) => `- ${labels.t('sessionExport.doc.field', { label: markdownText(item.label), value: markdownText(item.value, { inline: true }) })}`)
          .join('\n');
      case 'list':
        return markdownList(block.items, 0).join('\n');
      case 'note':
        return `_${markdownText(block.text)}_`;
      default:
        return markdownParagraphs(block.text);
    }
  });
  return `${parts.filter(Boolean).join('\n\n')}\n`;
};

const plainLine = (value) => String(value ?? '').replace(CONTROL, '').replace(LINE_BREAK, ' ').replace(SPACES, ' ').trim();

/**
 * @param {SummaryListItem[]} items
 * @param {number} depth
 * @returns {string[]}
 */
const plainList = (items, depth) =>
  items.flatMap((item) => {
    const details = (item.details ?? []).filter(Boolean).map(plainLine);
    const line = `${'  '.repeat(depth)}- ${plainLine(item.text)}${details.length ? ` — ${details.join(' · ')}` : ''}`;
    return [line, ...plainList(item.children ?? [], depth + 1)];
  });

const UNDERLINES = { title: '=', 2: '-' };

/**
 * The summary as plain text: the summary e-mail's text part.
 *
 * @param {SessionSummary} summary
 * @param {SummaryLabels} labels
 * @returns {string}
 */
export const summaryToPlainText = (summary, labels) => {
  const parts = summaryBlocks(summary, labels).map((block) => {
    switch (block.type) {
      case 'title':
      case 'heading': {
        const text = plainLine(block.text);
        const underline = UNDERLINES[block.type === 'title' ? 'title' : block.level];
        return underline ? `${text}\n${underline.repeat(Math.min(Math.max(text.length, 3), 72))}` : text;
      }
      case 'fields':
        return block.items
          .map((item) => labels.t('sessionExport.doc.field', { label: plainLine(item.label), value: plainLine(item.value) }))
          .join('\n');
      case 'list':
        return plainList(block.items, 0).join('\n');
      case 'note':
        return plainLine(block.text);
      default:
        return String(block.text)
          .replace(CONTROL, '')
          .split(LINE_BREAK)
          .map((line) => line.trimEnd())
          .join('\n')
          .trim();
    }
  });
  return `${parts.filter(Boolean).join('\n\n')}\n`;
};
