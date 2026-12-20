import { ROTI_FOLLOW_UP_LINK_ID } from './jiraIssueContent.js';

/**
 * The summary of a retrospective or a health check, as data
 * (docs/agents/export-share.md): what the Markdown and CSV downloads, the
 * print view and the summary e-mail are all rendered from
 * (`sessionSummaryDocument.js`, `sessionSummaryCsv.js`,
 * `server/services/sessionSummaryEmail.js`). Pure and plain JavaScript, so
 * the server builds the e-mail from the stored session with the very code the
 * screens download with.
 *
 * ## Anonymity is a promise
 *
 * A summary never says who wrote, voted or rated what, whoever asks for it and
 * whatever the session's settings: no card author, no voter, no rater, no
 * comment author, no action author, no proposal vote. An anonymous session
 * also gives no participant names, only their number. A health check gives
 * its ratings as counts per score, never one person's. What a summary names
 * is an action's assignee, which the room decided in the open and every
 * screen shows, anonymous sessions included.
 *
 * ## What it reads
 *
 * Every client writes the session, so nothing here trusts its shape: a list
 * that is not a list holds nothing, an entry that is not what it should be is
 * skipped. `priority` and `dueDate` are read from the action object when they
 * are there (another release adds them) and ignored when they are anything
 * but `'high' | 'medium' | 'low'` and a real `YYYY-MM-DD` date.
 */

/** @typedef {'retrospective' | 'healthCheck'} SummaryKind */

/**
 * @typedef {Object} SummaryScore
 * @property {number} average  The mean of the scores, 1 to 5.
 * @property {number} votes    How many scores it is the mean of.
 */

/**
 * @typedef {Object} SummaryAction
 * @property {string} text
 * @property {string | null} assignee  The assignee's name; `null` when nobody is assigned or the id names nobody known.
 * @property {boolean} assigneeMissing  An assignee id that names nobody the team or the session knows.
 * @property {boolean} done
 * @property {'high' | 'medium' | 'low' | null} priority
 * @property {string | null} dueDate  `YYYY-MM-DD`.
 * @property {string | null} topic  The topic (retrospective) or dimension (health check) it was decided on.
 * @property {boolean} rotiFollowUp  Decided on the ROTI rather than on a topic.
 */

/**
 * @typedef {Object} SummaryCard
 * @property {string} text
 * @property {number} votes
 * @property {string | null} fromColumn  The column a grouped card was written in, when it is another one.
 */

/**
 * @typedef {Object} SummaryGroup
 * @property {string} title
 * @property {number} votes
 * @property {SummaryCard[]} cards
 */

/**
 * @typedef {Object} SummaryColumnEntry
 * @property {'card' | 'group'} kind
 * @property {SummaryCard} [card]
 * @property {SummaryGroup} [group]
 */

/**
 * @typedef {Object} SummaryColumn
 * @property {string} title
 * @property {SummaryColumnEntry[]} entries  Groups and loose cards, in the board's order.
 */

/**
 * @typedef {Object} SummaryTopic
 * @property {string} text
 * @property {number} votes
 * @property {SummaryAction[]} actions
 */

/**
 * @typedef {Object} RetroSummary
 * @property {'retrospective'} kind
 * @property {string} name
 * @property {string} date  As the session stores it, written when it was created.
 * @property {string} teamName
 * @property {boolean} anonymous
 * @property {number} participantCount
 * @property {string[]} participantNames  Empty for an anonymous session.
 * @property {SummaryScore | null} mood  The happiness check, once revealed.
 * @property {SummaryScore | null} roti  Once revealed.
 * @property {SummaryColumn[]} columns
 * @property {SummaryTopic[]} topics  The topics with a vote or an action, most voted first.
 * @property {SummaryAction[]} actions
 * @property {string} reviewSummary
 */

/**
 * @typedef {Object} SummaryDimension
 * @property {string} name
 * @property {SummaryScore | null} score  `null` before anyone rated it.
 * @property {number[]} counts  How many rated it 1, 2, 3, 4 and 5.
 * @property {string[]} comments
 * @property {SummaryAction[]} actions
 */

/**
 * @typedef {Object} HealthCheckSummary
 * @property {'healthCheck'} kind
 * @property {string} name
 * @property {string} date
 * @property {string} teamName
 * @property {string} templateName
 * @property {boolean} anonymous
 * @property {number} participantCount
 * @property {string[]} participantNames
 * @property {SummaryScore | null} roti
 * @property {SummaryDimension[]} dimensions
 * @property {SummaryAction[]} actions
 */

/** @typedef {RetroSummary | HealthCheckSummary} SessionSummary */

const isObject = (value) => !!value && typeof value === 'object';
const arrayOf = (value) => (Array.isArray(value) ? value : []);
const textOf = (value) => (typeof value === 'string' ? value.trim() : '');
const isId = (value) => typeof value === 'string' && value.length > 0;
const hasId = (value) => isObject(value) && isId(value.id);
const isPerson = (value) => hasId(value) && typeof value.name === 'string';
const votesOf = (entry) => arrayOf(entry.votes).length;

const SUMMARY_PHASES = new Set(['REVIEW', 'CLOSE']);
const OPEN_BOARD_PHASE = 'OPEN_BOARD';

/**
 * Whether a session has a summary to give: from its Review step on, or once
 * it is closed. Before that, cards may still be hidden from the room
 * (`revealBrainstorm`) and the summary would say what the screens do not. An
 * open board (`OPEN_BOARD`) is not a meeting with a result, and has none.
 *
 * @param {SummaryKind} kind
 * @param {unknown} session
 * @returns {boolean}
 */
export const isSummaryReady = (kind, session) => {
  if (!isObject(session)) return false;
  const { phase, status } = /** @type {{ phase?: unknown, status?: unknown }} */ (session);
  if (kind === 'retrospective' && phase === OPEN_BOARD_PHASE) return false;
  return status === 'CLOSED' || SUMMARY_PHASES.has(/** @type {string} */ (phase));
};

/**
 * The names of the people a stored participant list holds, each person once:
 * an entry that is not a person is skipped, and a repeated id or name (trimmed,
 * case-insensitive, the screens' rule) counts once.
 *
 * @param {unknown} participants
 * @returns {string[]}
 */
export const summaryParticipants = (participants) => {
  const names = [];
  const ids = new Set();
  const keys = new Set();
  for (const person of arrayOf(participants)) {
    if (!isPerson(person)) continue;
    const name = person.name.trim();
    const key = name.toLowerCase();
    if (ids.has(person.id) || keys.has(key)) continue;
    ids.add(person.id);
    keys.add(key);
    names.push(name);
  }
  return names;
};

const isScore = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 5;

/**
 * The mean of the scores of `votes` (voter id → 1 to 5), leaving out the
 * voters the facilitator marked as having left, as the Close screens do.
 *
 * @param {unknown} votes
 * @param {Set<string>} left
 * @returns {SummaryScore | null}
 */
const scoreOf = (votes, left) => {
  if (!isObject(votes)) return null;
  const scores = Object.entries(votes)
    .filter(([voterId, score]) => !left.has(voterId) && isScore(score))
    .map(([, score]) => /** @type {number} */ (score));
  if (scores.length === 0) return null;
  return { average: scores.reduce((sum, score) => sum + score, 0) / scores.length, votes: scores.length };
};

const PRIORITIES = new Set(['high', 'medium', 'low']);
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * An action's priority, when it carries one of the three.
 *
 * @param {unknown} action
 * @returns {'high' | 'medium' | 'low' | null}
 */
export const actionPriority = (action) => {
  const value = isObject(action) ? /** @type {{ priority?: unknown }} */ (action).priority : undefined;
  return PRIORITIES.has(/** @type {string} */ (value)) ? /** @type {'high' | 'medium' | 'low'} */ (value) : null;
};

/**
 * An action's due date, when it carries a real calendar date as `YYYY-MM-DD`.
 *
 * @param {unknown} action
 * @returns {string | null}
 */
export const actionDueDate = (action) => {
  const value = isObject(action) ? /** @type {{ dueDate?: unknown }} */ (action).dueDate : undefined;
  if (typeof value !== 'string') return null;
  const match = ISO_DATE.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? value : null;
};

/**
 * Who an assignee id names: the team's members, its former members, then the
 * session's own participants (a guest the roster never held).
 *
 * @param {unknown} team
 * @param {unknown} session
 * @returns {Map<string, string>}
 */
const knownNames = (team, session) => {
  const names = new Map();
  const people = [
    ...arrayOf(isObject(team) ? /** @type {{ members?: unknown }} */ (team).members : null),
    ...arrayOf(isObject(team) ? /** @type {{ archivedMembers?: unknown }} */ (team).archivedMembers : null),
    ...arrayOf(isObject(session) ? /** @type {{ participants?: unknown }} */ (session).participants : null)
  ];
  for (const person of people) {
    if (isPerson(person) && !names.has(person.id)) names.set(person.id, person.name.trim());
  }
  return names;
};

/**
 * @param {Record<string, unknown>} action
 * @param {Map<string, string>} names
 * @param {{ topic?: string | null, rotiFollowUp?: boolean }} [about]
 * @returns {SummaryAction}
 */
const summaryAction = (action, names, { topic = null, rotiFollowUp = false } = {}) => {
  const assigneeId = isId(action.assigneeId) ? /** @type {string} */ (action.assigneeId) : null;
  const assignee = assigneeId ? names.get(assigneeId) ?? null : null;
  return {
    text: textOf(action.text),
    assignee,
    assigneeMissing: assigneeId !== null && assignee === null,
    done: action.done === true,
    priority: actionPriority(action),
    dueDate: actionDueDate(action),
    topic,
    rotiFollowUp
  };
};

/**
 * The actions a session decided: the accepted ones with a text. A proposal,
 * accepted or rejected later, is not one yet; a previous action a retrospective
 * reviewed belongs to the session that decided it.
 *
 * @param {unknown} session
 * @returns {Record<string, unknown>[]}
 */
const decidedActions = (session) =>
  arrayOf(isObject(session) ? /** @type {{ actions?: unknown }} */ (session).actions : null).filter(
    (action) => hasId(action) && action.type === 'new' && textOf(action.text) !== ''
  );

const meta = (session, team) => {
  const settings = isObject(session.settings) ? session.settings : {};
  const anonymous = settings.isAnonymous === true;
  const names = summaryParticipants(session.participants);
  return {
    name: textOf(session.name),
    date: textOf(session.date),
    teamName: isObject(team) ? textOf(/** @type {{ name?: unknown }} */ (team).name) : '',
    anonymous,
    participantCount: names.length,
    participantNames: anonymous ? [] : names,
    settings,
    left: new Set(arrayOf(session.leftUsers).filter(isId))
  };
};

/**
 * The entries of one column in the board's order (`utils/retroColumnOrder.ts`,
 * which this re-states for the server; `__tests__/sessionSummary.test.ts`
 * fails if the two drift): the loose cards by when they were written, each
 * group where its anchor card was, or its earliest card.
 *
 * @param {Record<string, unknown>[]} tickets
 * @param {Record<string, unknown>[]} groups
 * @param {string} columnId
 * @returns {({ kind: 'card', ticket: Record<string, unknown> } | { kind: 'group', group: Record<string, unknown> })[]}
 */
export const columnEntryOrder = (tickets, groups, columnId) => {
  const indexById = new Map(tickets.map((ticket, index) => [ticket.id, index]));
  const orderOf = (id) => (indexById.has(id) ? indexById.get(id) : Number.MAX_SAFE_INTEGER);
  const cards = tickets
    .filter((ticket) => ticket.colId === columnId && !ticket.groupId)
    .map((ticket) => ({ kind: /** @type {'card'} */ ('card'), order: orderOf(ticket.id), ticket }));
  const columnGroups = groups
    .filter((group) => group.colId === columnId)
    .map((group) => {
      let order = Number.MAX_SAFE_INTEGER;
      if (isId(group.anchorTicketId) && indexById.has(group.anchorTicketId)) {
        order = orderOf(group.anchorTicketId);
      } else {
        const members = tickets.filter((ticket) => ticket.groupId === group.id).map((ticket) => orderOf(ticket.id));
        if (members.length) order = Math.min(...members);
      }
      return { kind: /** @type {'group'} */ ('group'), order, group };
    });
  return [...cards, ...columnGroups]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...entry }) => entry);
};

/**
 * The Discuss phase's topics in its order (`components/session/discussTopics.ts`,
 * re-stated for the server; the test fails if the two drift): the loose cards,
 * then the groups, most voted first, ties in that order.
 *
 * @param {Record<string, unknown>[]} tickets
 * @param {Record<string, unknown>[]} groups
 * @returns {{ id: string, text: string, votes: number }[]}
 */
export const discussTopicOrder = (tickets, groups) => {
  const topics = [];
  for (const ticket of tickets) {
    if (ticket.groupId) continue;
    topics.push({ id: /** @type {string} */ (ticket.id), text: textOf(ticket.text), votes: votesOf(ticket) });
  }
  for (const group of groups) {
    topics.push({ id: /** @type {string} */ (group.id), text: textOf(group.title), votes: votesOf(group) });
  }
  return topics.sort((a, b) => b.votes - a.votes);
};

/**
 * The summary of a retrospective. `team` gives the team's name and the names
 * of the assignees; either may be missing.
 *
 * @param {unknown} session
 * @param {unknown} [team]
 * @returns {RetroSummary}
 */
export const buildRetroSummary = (session, team) => {
  const record = isObject(session) ? /** @type {Record<string, any>} */ (session) : {};
  const { settings, left, ...shared } = meta(record, team);
  const names = knownNames(team, record);
  const tickets = arrayOf(record.tickets).filter(hasId);
  const groups = arrayOf(record.groups).filter(hasId);
  const columns = arrayOf(record.columns).filter(hasId);
  const columnTitles = new Map(columns.map((column) => [column.id, textOf(column.title)]));

  const card = (ticket, shownIn) => {
    const origin = isId(ticket.originColId) && ticket.originColId !== shownIn ? columnTitles.get(ticket.originColId) : undefined;
    return { text: textOf(ticket.text), votes: votesOf(ticket), fromColumn: origin || null };
  };

  const boardColumns = columns.map((column) => ({
    title: textOf(column.title),
    entries: columnEntryOrder(tickets, groups, column.id).map((entry) =>
      entry.kind === 'card'
        ? { kind: /** @type {'card'} */ ('card'), card: card(entry.ticket, column.id) }
        : {
            kind: /** @type {'group'} */ ('group'),
            group: {
              title: textOf(entry.group.title),
              votes: votesOf(entry.group),
              cards: tickets.filter((ticket) => ticket.groupId === entry.group.id).map((ticket) => card(ticket, column.id))
            }
          }
    )
  }));

  // An action is decided on a topic by its id; one linked to a card a group
  // took in since belongs to the group's topic.
  const topicOf = new Map();
  const ordered = discussTopicOrder(tickets, groups);
  for (const topic of ordered) topicOf.set(topic.id, topic);
  for (const ticket of tickets) {
    if (ticket.groupId && topicOf.has(ticket.groupId)) topicOf.set(ticket.id, topicOf.get(ticket.groupId));
  }

  const actionsByTopic = new Map();
  const actions = decidedActions(record).map((action) => {
    const rotiFollowUp = action.linkedTicketId === ROTI_FOLLOW_UP_LINK_ID;
    const topic = rotiFollowUp ? undefined : topicOf.get(action.linkedTicketId);
    const item = summaryAction(action, names, { topic: topic ? topic.text : null, rotiFollowUp });
    if (topic) actionsByTopic.set(topic.id, [...(actionsByTopic.get(topic.id) ?? []), item]);
    return item;
  });

  return {
    kind: 'retrospective',
    ...shared,
    mood: settings.revealHappiness === true ? scoreOf(record.happiness, left) : null,
    roti: settings.revealRoti === true ? scoreOf(record.roti, left) : null,
    columns: boardColumns,
    topics: ordered
      .filter((topic) => topic.votes > 0 || actionsByTopic.has(topic.id))
      .map((topic) => ({ text: topic.text, votes: topic.votes, actions: actionsByTopic.get(topic.id) ?? [] })),
    actions,
    reviewSummary: typeof record.reviewSummary === 'string' ? record.reviewSummary.trim() : ''
  };
};

/**
 * The summary of a health check: each dimension's average over every rating
 * it received, how many gave each score, and its comments, without their
 * authors.
 *
 * @param {unknown} session
 * @param {unknown} [team]
 * @returns {HealthCheckSummary}
 */
export const buildHealthCheckSummary = (session, team) => {
  const record = isObject(session) ? /** @type {Record<string, any>} */ (session) : {};
  const { settings, left, ...shared } = meta(record, team);
  const names = knownNames(team, record);
  const ratings = isObject(record.ratings) ? Object.values(record.ratings).filter(isObject) : [];
  const decided = decidedActions(record);

  const dimensions = arrayOf(record.dimensions)
    .filter(hasId)
    .map((dimension) => {
      const name = textOf(dimension.name);
      const scores = [];
      const comments = [];
      for (const byDimension of ratings) {
        const rating = byDimension[dimension.id];
        if (!isObject(rating)) continue;
        if (isScore(rating.rating) && Number.isInteger(rating.rating)) scores.push(rating.rating);
        const comment = textOf(rating.comment);
        if (comment) comments.push(comment);
      }
      // In alphabetical order, never the order the raters came in, which the
      // participant list could match to a name.
      comments.sort((a, b) => a.localeCompare(b));
      return {
        name,
        score: scores.length ? { average: scores.reduce((sum, score) => sum + score, 0) / scores.length, votes: scores.length } : null,
        counts: [1, 2, 3, 4, 5].map((value) => scores.filter((score) => score === value).length),
        comments,
        actions: decided
          .filter((action) => action.linkedTicketId === dimension.id)
          .map((action) => summaryAction(action, names, { topic: name }))
      };
    });

  const dimensionNames = new Map(
    arrayOf(record.dimensions).filter(hasId).map((dimension) => [dimension.id, textOf(dimension.name)])
  );

  return {
    kind: 'healthCheck',
    ...shared,
    templateName: textOf(record.templateName),
    roti: settings.revealRoti === true ? scoreOf(record.roti, left) : null,
    dimensions,
    // A ROTI follow-up carries the retrospective's link id
    // (HealthCheckSession's ROTI step) and is flagged as there.
    actions: decided.map((action) => {
      const rotiFollowUp = action.linkedTicketId === ROTI_FOLLOW_UP_LINK_ID;
      const topic = rotiFollowUp ? null : dimensionNames.get(action.linkedTicketId) ?? null;
      return summaryAction(action, names, { topic, rotiFollowUp });
    })
  };
};
