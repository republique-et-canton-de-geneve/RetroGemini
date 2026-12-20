import { isJiraIssueKey } from './jira.js';
import { actionDueDate, actionPriority } from './sessionSummary.js';
import {
  assigneeText,
  formatSummaryScore,
  priorityText,
  statusText,
  summaryFields,
  topicText
} from './sessionSummaryDocument.js';

/**
 * A session summary and a team's actions as CSV files
 * (docs/agents/export-share.md), for a spreadsheet.
 *
 * ## The file
 *
 * RFC 4180: fields separated by commas, records by CR LF, a field quoted when
 * it holds a quote, a comma, a line break, a semicolon or a tab, its quotes
 * doubled (RFC 4180 lets any field be quoted; the last two are where other
 * readers cut). Every record has as many fields as the widest one, so a
 * summary's sections (its fields, the board, the topics, the actions) sit one
 * under the other, separated by an empty record. The file opens with a UTF-8
 * byte order mark, without which a spreadsheet reads "Équipe" as "Ã‰quipe".
 *
 * ## No formula from a participant
 *
 * A spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` as a formula,
 * so a card reading `=HYPERLINK(...)` would act in the reader's spreadsheet.
 * A cell does not start only where a field does: Excel set to a `;` list
 * separator (French and Swiss settings) cuts a record at every `;`, its text
 * import cuts at tabs, and neither reads a quote that does not open the
 * record, so a line break inside a field ends the record for them. So a
 * formula character at the start of the field, or after a `;`, a tab or a
 * line break inside it, with nothing but spaces or quotes in between (which a
 * reader may trim, or read as an empty quoted value), gets an apostrophe right
 * before it, which spreadsheets read as "text". A comma is no such place:
 * a field that holds one is quoted, and every reader that cuts at commas
 * reads a quote that opens a field. Control characters other than the line
 * breaks and the tab are dropped first, so none can hide a formula behind it.
 */

/** @typedef {import('./sessionSummary.js').SessionSummary} SessionSummary */
/** @typedef {import('./sessionSummary.js').SummaryAction} SummaryAction */
/** @typedef {import('./sessionSummaryLabels.js').SummaryLabels} SummaryLabels */

export const CSV_BOM = '\uFEFF';

// eslint-disable-next-line no-control-regex -- control characters are exactly what is being removed
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
// Where a cell may start (the field's start, or a `;`, a tab or a line break),
// then spaces (white space but those breaks, so a run of breaks is read in
// linear time) or quotes, then a formula character, which is not consumed.
const FORMULA_AT_CELL_START = /(^|[;\t\r\n])((?:[^\S\t\r\n]|")*)(?=[=+\-@])/g;
const NEEDS_QUOTES = /[",;\t\r\n]/;

/**
 * One field, safe for a spreadsheet whatever it cuts at, and quoted as
 * RFC 4180 asks.
 *
 * @param {unknown} value
 * @returns {string}
 */
export const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value).replace(CONTROL, '');
  const defused = text.replace(FORMULA_AT_CELL_START, (_match, start, between) => `${start}${between}'`);
  return NEEDS_QUOTES.test(defused) ? `"${defused.replace(/"/g, '""')}"` : defused;
};

/**
 * Records as a CSV file: each padded to the widest, CR LF after each, the
 * byte order mark first.
 *
 * @param {unknown[][]} rows
 * @returns {string}
 */
export const csvDocument = (rows) => {
  const width = Math.max(1, ...rows.map((row) => row.length));
  const lines = rows.map((row) => {
    const cells = [...row];
    while (cells.length < width) cells.push('');
    return cells.map(csvCell).join(',');
  });
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
};

/**
 * @param {SummaryLabels} labels
 * @param {string} topicKey
 */
const actionHeader = (labels, topicKey) => [
  labels.t('sessionExport.doc.action'),
  labels.t('sessionExport.doc.assignee'),
  labels.t('sessionExport.doc.status'),
  labels.t('sessionExport.doc.priority'),
  labels.t('sessionExport.doc.dueDate'),
  labels.t(topicKey)
];

/**
 * @param {SummaryAction} action
 * @param {SummaryLabels} labels
 */
const actionRow = (action, labels) => [
  action.text,
  assigneeText(action, labels),
  statusText(action, labels),
  priorityText(action, labels),
  action.dueDate ?? '',
  topicText(action, labels)
];

/**
 * @param {import('./sessionSummary.js').RetroSummary} summary
 * @param {SummaryLabels} labels
 * @returns {unknown[][]}
 */
const retroRows = (summary, labels) => {
  const rows = [[]];
  rows.push([
    labels.t('sessionExport.doc.column'),
    labels.t('sessionExport.doc.group'),
    labels.t('sessionExport.doc.card'),
    labels.t('sessionExport.doc.votesHeader'),
    labels.t('sessionExport.doc.originColumn')
  ]);
  for (const column of summary.columns) {
    for (const entry of column.entries) {
      if (entry.kind === 'group') {
        rows.push([column.title, entry.group.title, '', entry.group.votes, '']);
        for (const card of entry.group.cards) {
          rows.push([column.title, entry.group.title, card.text, card.votes, card.fromColumn ?? '']);
        }
      } else {
        rows.push([column.title, '', entry.card.text, entry.card.votes, entry.card.fromColumn ?? '']);
      }
    }
  }
  rows.push([]);
  rows.push([labels.t('sessionExport.doc.topic'), labels.t('sessionExport.doc.votesHeader')]);
  for (const topic of summary.topics) rows.push([topic.text, topic.votes]);
  rows.push([]);
  rows.push(actionHeader(labels, 'sessionExport.doc.topic'));
  for (const action of summary.actions) rows.push(actionRow(action, labels));
  if (summary.reviewSummary) {
    rows.push([]);
    rows.push([labels.t('sessionExport.doc.reviewSummary')]);
    rows.push([summary.reviewSummary]);
  }
  return rows;
};

/**
 * @param {import('./sessionSummary.js').HealthCheckSummary} summary
 * @param {SummaryLabels} labels
 * @returns {unknown[][]}
 */
const healthCheckRows = (summary, labels) => {
  const rows = [[]];
  rows.push([
    labels.t('sessionExport.doc.dimension'),
    labels.t('sessionExport.doc.average'),
    labels.t('sessionExport.doc.ratingsHeader'),
    '1',
    '2',
    '3',
    '4',
    '5'
  ]);
  for (const dimension of summary.dimensions) {
    rows.push([
      dimension.name,
      dimension.score ? formatSummaryScore(dimension.score.average, labels.locale) : '',
      dimension.score ? dimension.score.votes : 0,
      ...dimension.counts
    ]);
  }
  const comments = summary.dimensions.flatMap((dimension) => dimension.comments.map((comment) => [dimension.name, comment]));
  if (comments.length) {
    rows.push([]);
    rows.push([labels.t('sessionExport.doc.dimension'), labels.t('sessionExport.doc.comment')]);
    rows.push(...comments);
  }
  rows.push([]);
  rows.push(actionHeader(labels, 'sessionExport.doc.dimension'));
  for (const action of summary.actions) rows.push(actionRow(action, labels));
  return rows;
};

/**
 * The summary as a CSV file, in the language `labels` speaks.
 *
 * @param {SessionSummary} summary
 * @param {SummaryLabels} labels
 * @returns {string}
 */
export const summaryToCsv = (summary, labels) => {
  const fields = summaryFields(summary, labels).map((item) => [item.label, item.value]);
  const name = [labels.t(summary.kind === 'retrospective' ? 'sessionExport.doc.kind.retrospective' : 'sessionExport.doc.kind.healthCheck'), summary.name];
  const body = summary.kind === 'retrospective' ? retroRows(summary, labels) : healthCheckRows(summary, labels);
  return csvDocument([name, ...fields.slice(1), ...body]);
};

const isObject = (value) => !!value && typeof value === 'object';
const arrayOf = (value) => (Array.isArray(value) ? value : []);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * A stored ISO timestamp as the reader's calendar day, `YYYY-MM-DD`, which
 * every spreadsheet sorts; nothing when it is not a date.
 *
 * @param {unknown} value
 */
const calendarDay = (value) => {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/**
 * The team's actions as a CSV file: every action the dashboard's Actions tab
 * lists, open and closed — the global backlog, then each retrospective's and
 * each health check's, proposals left out, as the tab gathers them — with
 * its status, assignee, creation and closing days, origin, priority, due date
 * and Jira issue.
 *
 * @param {unknown} team
 * @param {SummaryLabels} labels
 * @returns {string}
 */
export const teamActionsCsv = (team, labels) => {
  const record = isObject(team) ? /** @type {Record<string, any>} */ (team) : {};
  const names = new Map();
  for (const person of [...arrayOf(record.members), ...arrayOf(record.archivedMembers)]) {
    if (isObject(person) && typeof person.id === 'string' && typeof person.name === 'string' && !names.has(person.id)) {
      names.set(person.id, person.name.trim());
    }
  }
  const backlog = labels.t('sessionExport.doc.backlog');
  const sources = [
    ...arrayOf(record.globalActions).map((action) => ({ action, origin: backlog, participants: [] })),
    ...[...arrayOf(record.retrospectives), ...arrayOf(record.healthChecks)].flatMap((session) =>
      isObject(session)
        ? arrayOf(session.actions)
            .filter((action) => isObject(action) && action.type !== 'proposal')
            .map((action) => ({ action, origin: textOf(session.name), participants: arrayOf(session.participants) }))
        : []
    )
  ];

  const rows = [[
    labels.t('sessionExport.doc.action'),
    labels.t('sessionExport.doc.status'),
    labels.t('sessionExport.doc.assignee'),
    labels.t('sessionExport.doc.created'),
    labels.t('sessionExport.doc.closed'),
    labels.t('sessionExport.doc.origin'),
    labels.t('sessionExport.doc.priority'),
    labels.t('sessionExport.doc.dueDate'),
    labels.t('sessionExport.doc.jira')
  ]];
  for (const { action, origin, participants } of sources) {
    if (!isObject(action) || !textOf(action.text)) continue;
    const assigneeId = typeof action.assigneeId === 'string' && action.assigneeId ? action.assigneeId : null;
    let assignee = assigneeId ? names.get(assigneeId) ?? null : null;
    if (assigneeId && !assignee) {
      const guest = participants.find((person) => isObject(person) && person.id === assigneeId && typeof person.name === 'string');
      assignee = guest ? guest.name.trim() : null;
    }
    const summaryLike = {
      assignee,
      assigneeMissing: assigneeId !== null && assignee === null,
      done: action.done === true,
      priority: actionPriority(action)
    };
    const jiraKey = isObject(action.jira) && isJiraIssueKey(action.jira.key) ? action.jira.key : '';
    rows.push([
      textOf(action.text),
      statusText(/** @type {SummaryAction} */ (summaryLike), labels),
      assigneeText(/** @type {SummaryAction} */ (summaryLike), labels),
      calendarDay(action.createdAt),
      summaryLike.done ? calendarDay(action.closedAt) : '',
      origin,
      priorityText(/** @type {SummaryAction} */ (summaryLike), labels),
      actionDueDate(action) ?? '',
      jiraKey
    ]);
  }
  return csvDocument(rows);
};
