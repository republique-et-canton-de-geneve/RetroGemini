/**
 * What a Jira key, a Jira address and a Jira target are, written once for the
 * server and the screens.
 *
 * ## Why this module exists
 *
 * The Jira integration is checked on both sides of the wire: the routes refuse
 * what they must not store or call, and the screens refuse it before a request
 * is sent, so a form never accepts a value the route then answers 400 to. The
 * two sides have different toolchains — the Express routes (ESM JavaScript) and
 * the React screens (TypeScript, bundled by Vite) — so the rules live here, in
 * `utils/` like `passwordPolicy.js` and `emailAddress.js`. `vitest.config.ts`
 * measures `utils/**` on both extensions, so this file sits inside the coverage
 * gate.
 *
 * ## A link is a key, never a URL
 *
 * An action created in Jira carries `jira: { key, createdAt }`, and every
 * screen builds the href itself, from the address the super admin configured
 * and that key (`jiraBrowseUrl`). The URL is never stored. `actions` is not a
 * protected session field (`server/services/sessionGuard.js`): any
 * participant's socket write can put anything on an action, so a stored URL
 * would be a link anyone could plant on the facilitator's screen. A value that
 * matches `JIRA_ISSUE_KEY_PATTERN` cannot point anywhere but the configured
 * Jira — it has no scheme, no host, no slash and no dot.
 *
 * ## One spelling per address
 *
 * `parseJiraBaseUrl` reduces an address to one canonical spelling. That is not
 * cosmetic: the server binds each team's sealed Jira token to the base URL, so
 * `HTTPS://Jira.example.org/` and `https://jira.example.org` must compare equal
 * or a harmless re-save of the console form would make every team re-enter its
 * token. The rules it applies are the ones a token is safe to travel under:
 * https, or plain http on the loopback interface only (a Jira on the same
 * machine — the e2e mock, a developer's instance); no username or password in
 * the address, where a log line or a browser history would keep them; and no
 * query or fragment, because `jiraApiUrl` appends REST paths to the address and
 * a query would end up in the middle of every request.
 */

import { isValidRaterId } from './actionImpact.js';

/**
 * A Jira issue key: a project key, a hyphen, and an issue number that does not
 * start with zero. Jira itself never issues `AB-0` or `AB-01`, so a value
 * shaped like that was not written by Jira and is refused.
 */
export const JIRA_ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-[1-9][0-9]*$/;
export const JIRA_ISSUE_KEY_MAX_LENGTH = 64;

/** A Jira project key: what an issue key starts with. */
export const JIRA_PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]+$/;
export const JIRA_PROJECT_KEY_MAX_LENGTH = 32;

// Jira's ids — issue types, boards, sprints, statuses, transitions — are
// numeric strings (`"10001"`). A *name* ("Task", "In Progress") is refused:
// names are translated per Jira user and can be renamed, ids are not.
const JIRA_NUMERIC_ID_PATTERN = /^[0-9]{1,18}$/;

/**
 * A Jira label. Jira refuses a label with a space in it and caps one at 255
 * characters; `\S` also refuses a no-break space, which looks like a space and
 * would be refused just the same. The 255 is counted in UTF-16 code units, as
 * Jira's Java strings count it, which is why the pattern has no `u` flag: with
 * one, a label of 255 emoji (510 units) would pass here and fail in Jira.
 */
export const JIRA_LABEL_PATTERN = /^\S{1,255}$/;
export const JIRA_MAX_LABELS = 10;

/** How many actions one `/jira/issues` request may ask to create. */
export const JIRA_MAX_ACTIONS_PER_REQUEST = 10;

/**
 * How long a claim on an action (an issue being created for it) stays
 * authoritative. A younger claim answers "in progress"; an older one means the
 * request that made it died mid-creation, and the action is marked uncertain —
 * never created a second time on a guess.
 */
export const JIRA_CLAIM_TTL_MS = 60_000;

/** The wire codes a refused target is answered with. */
export const INVALID_JIRA_TARGET_ERROR = 'invalid_jira_target';
export const INVALID_JIRA_LABELS_ERROR = 'invalid_jira_labels';

// Longer than any real address by an order of magnitude; refused before the
// URL parser sees it, since the console form is the only legitimate source.
const JIRA_BASE_URL_MAX_LENGTH = 2048;

// Plain http is accepted on these hosts only, spelled as the URL parser
// serialises them (it lower-cases `LOCALHOST` and brackets an IPv6 address).
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * True when `value` is a Jira issue key (`AB-1`), at most 64 characters.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isJiraIssueKey = (value) =>
  typeof value === 'string'
  && value.length <= JIRA_ISSUE_KEY_MAX_LENGTH
  && JIRA_ISSUE_KEY_PATTERN.test(value);

/**
 * True when `value` is a Jira project key (`AB`), at most 32 characters.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isJiraProjectKey = (value) =>
  typeof value === 'string'
  && value.length <= JIRA_PROJECT_KEY_MAX_LENGTH
  && JIRA_PROJECT_KEY_PATTERN.test(value);

/**
 * True when `value` is a Jira issue-type id: a string of one to 18 digits. A
 * number is refused rather than coerced, because the id is sent back to Jira as
 * the string it received.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isJiraIssueTypeId = (value) =>
  typeof value === 'string' && JIRA_NUMERIC_ID_PATTERN.test(value);

/**
 * True when `value` is a Jira numeric id given as a string: a board, a sprint,
 * a status or a transition (`isJiraIssueTypeId` is the same rule for a type).
 * Such an id may become part of a REST path, so nothing else passes.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isJiraNumericId = (value) =>
  typeof value === 'string' && JIRA_NUMERIC_ID_PATTERN.test(value);

// What Jira names something with — a board, a column, a user's display name —
// kept to show it again: bounded as Jira bounds a name, never blank, and with
// no control character. React renders it as text; the bound only keeps a
// hostile value from growing the team record.
const JIRA_TEXT_MAX_LENGTH = 255;
const hasControlCharacter = (text) => {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
};
const isJiraText = (value) =>
  typeof value === 'string'
  && value.trim() !== ''
  && value.length <= JIRA_TEXT_MAX_LENGTH
  && !hasControlCharacter(value);

/**
 * The labels to send, or `null` when the list cannot be sent as given.
 *
 * Duplicates are removed (the first occurrence keeps its place) and the limit
 * is counted afterwards, so `['a', 'a']` is one label. Nothing is trimmed or
 * split: a label with a space is refused whole rather than silently turned into
 * something the facilitator did not type, and one bad entry refuses the list,
 * so a target is never stored with a label quietly missing.
 *
 * @param {unknown} value
 * @returns {string[] | null}
 */
export const normalizeJiraLabels = (value) => {
  if (!Array.isArray(value)) return null;
  const labels = [];
  const seen = new Set();
  for (const label of value) {
    if (typeof label !== 'string' || !JIRA_LABEL_PATTERN.test(label)) return null;
    if (seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
    if (labels.length > JIRA_MAX_LABELS) return null;
  }
  return labels;
};

/**
 * The canonical form of a Jira base URL, or `null` when it is not one.
 *
 * Accepted: `https:`, or `http:` on `localhost`, `127.0.0.1` or `[::1]`. Refused:
 * a username or password, a query or a fragment (even an empty `?` or `#`), any
 * other scheme. The scheme and host come back lower-cased, the default port is
 * dropped, and the path is kept as typed — a context path such as `/jira` is
 * case-sensitive on the server behind it — minus its trailing slashes. The
 * result never ends with a slash: `https://jira.example.org`,
 * `https://intranet.example.org/jira`.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export const parseJiraBaseUrl = (value) => {
  if (typeof value !== 'string' || value.length > JIRA_BASE_URL_MAX_LENGTH) return null;

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }

  const plainHttpAllowed = url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !plainHttpAllowed) return null;
  if (url.username !== '' || url.password !== '') return null;
  // `search` and `hash` read as '' for a bare `?` or `#`, which `href` keeps.
  // Neither character can appear in a parsed path or host, so finding one in
  // `href` means the address had a query or a fragment.
  if (url.href.includes('?') || url.href.includes('#')) return null;

  // A loop rather than `/\/+$/`: an end-anchored repeated class backtracks
  // quadratically on a long run of slashes.
  const path = url.pathname;
  let end = path.length;
  while (end > 0 && path[end - 1] === '/') end -= 1;

  // `host` carries the port only when it is not the scheme's default.
  return `${url.protocol}//${url.host}${path.slice(0, end)}`;
};

/**
 * A REST URL on the configured Jira: `path` appended to the base URL's path, so
 * a Jira served under a context path keeps it —
 * `jiraApiUrl('https://h/jira', '/rest/api/2/myself')` is
 * `https://h/jira/rest/api/2/myself`. Resolving `path` against the base with
 * `new URL(path, base)` would instead drop `/jira`.
 *
 * Throws a `TypeError` when `baseUrl` is not a Jira base URL or `path` does not
 * start with `/`: this builds the address a team's token is sent to, and a
 * caller bug must fail loudly rather than send it somewhere else.
 *
 * @param {unknown} baseUrl
 * @param {string} path
 * @returns {string}
 */
export const jiraApiUrl = (baseUrl, path) => {
  const base = parseJiraBaseUrl(baseUrl);
  if (!base) throw new TypeError('jiraApiUrl: the base is not a Jira base URL');
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new TypeError('jiraApiUrl: the path must start with "/"');
  }
  return `${base}${path}`;
};

/**
 * The link a screen shows for an issue, or `null` when either half is not
 * trustworthy: the base URL must parse and the key must be a key. A screen that
 * gets `null` shows the key as plain text instead of a link.
 *
 * @param {unknown} baseUrl
 * @param {unknown} key
 * @returns {string | null}
 */
export const jiraBrowseUrl = (baseUrl, key) => {
  const base = parseJiraBaseUrl(baseUrl);
  if (!base || !isJiraIssueKey(key)) return null;
  return `${base}/browse/${key}`;
};

// The `jira` field of an action, when it is an object at all.
const jiraLinkOf = (action) => {
  const jira = action && typeof action === 'object' ? action.jira : undefined;
  return jira && typeof jira === 'object' ? jira : null;
};

/**
 * True when the action carries a Jira issue key. Anything else stored in
 * `jira.key` — a URL, a lowercase key — is not a link, whoever wrote it.
 *
 * @param {unknown} action
 * @returns {boolean}
 */
export const isJiraLinked = (action) => {
  const jira = jiraLinkOf(action);
  return !!jira && isJiraIssueKey(jira.key);
};

/**
 * True when an issue may exist in Jira for this action without the key being
 * known: a creation was sent and its answer was lost (a timeout, a proxy error,
 * a pod killed mid-call). Such an action is never created again automatically;
 * the facilitator checks Jira and confirms. A valid key beside the marker wins,
 * and a marker beside a malformed key still counts — the safe way to be wrong
 * is to ask, not to create a duplicate.
 *
 * @param {unknown} action
 * @returns {boolean}
 */
export const isJiraUncertain = (action) => {
  const jira = jiraLinkOf(action);
  return !!jira && !isJiraIssueKey(jira.key) && typeof jira.uncertainSince === 'string';
};

/**
 * The project an issue key was issued in: `PROJ-12` → `PROJ`, and `null` for a
 * value that is not a key. Jira issues keys as `<PROJECT>-<n>`, and a moved
 * issue answers its lookup with its current key, so the key a lookup returned
 * names the project the issue is in now.
 *
 * @param {unknown} key
 * @returns {string | null}
 */
export const jiraProjectKeyOf = (key) => (isJiraIssueKey(key) ? key.slice(0, key.lastIndexOf('-')) : null);

// Far longer than any id a client mints; the bound only keeps a hostile value
// from being carried around as a map key.
const JIRA_PARENT_SCOPE_MAX_LENGTH = 1024;
const JIRA_PARENT_SCOPE_PATTERN = /^(?:retro|healthcheck):./su;

/**
 * True when `value` names whose parent issue a `sessionParent` creation goes
 * under: `retro:<id>`, `healthcheck:<id>`, or `backlog` for the actions of the
 * team dashboard. The id is whatever the team record holds — the persist route
 * bounds nothing — so this checks the shape and a generous length, never the
 * 128 characters the batch route allows a request's ids: a stricter check on
 * the screens would drop a scope the server really wrote.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isJiraParentScope = (value) =>
  typeof value === 'string'
  && value.length <= JIRA_PARENT_SCOPE_MAX_LENGTH
  && (value === 'backlog' || JIRA_PARENT_SCOPE_PATTERN.test(value));

/** How many statuses one board column may map: far more than any real board. */
export const JIRA_BOARD_COLUMN_MAX_STATUSES = 20;

/**
 * @typedef {object} JiraBoardValue
 * @property {string} id The board's id, as Jira gives it.
 * @property {'scrum' | 'kanban'} type Scrum: each issue goes into the board's
 *   active sprint, else its next one. Kanban: each issue is moved to `column`.
 * @property {string} [name] The board's name when it was chosen, to show it.
 * @property {{ name: string, statusIds: string[] }} [column] Kanban only: the
 *   column the issues go to, by its name (to show it) and the statuses Jira
 *   maps to it (to move an issue there, through a transition to one of them).
 */

/**
 * The board part of a target, or `null` when it cannot be stored as given.
 * Built fresh: a Scrum board drops any column, and every other field goes.
 *
 * @param {unknown} value
 * @returns {JiraBoardValue | null}
 */
export const normalizeJiraBoard = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { id, type, name, column } = /** @type {Record<string, unknown>} */ (value);
  if (!isJiraNumericId(id) || (type !== 'scrum' && type !== 'kanban')) return null;
  if (name !== undefined && name !== null && !isJiraText(name)) return null;
  const named = typeof name === 'string' ? { name } : {};
  if (type === 'scrum') return { id, type, ...named };

  if (!column || typeof column !== 'object' || Array.isArray(column)) return null;
  const { name: columnName, statusIds } = /** @type {Record<string, unknown>} */ (column);
  if (!isJiraText(columnName) || !Array.isArray(statusIds)) return null;
  if (statusIds.length < 1 || statusIds.length > JIRA_BOARD_COLUMN_MAX_STATUSES) return null;
  if (!statusIds.every(isJiraNumericId) || new Set(statusIds).size !== statusIds.length) return null;
  return { id, type, ...named, column: { name: columnName, statusIds: [...statusIds] } };
};

/**
 * @typedef {object} JiraTargetValue
 * @property {'project' | 'parent' | 'sessionParent'} mode
 * @property {string} [projectKey] Present in `project` and `sessionParent` modes.
 * @property {string} [parentKey] Present in `parent` mode only.
 * @property {string} [parentIssueTypeId] Present in `sessionParent` mode only: the
 *   standard type of the parent issue created for each retrospective or health check.
 * @property {string} issueTypeId The type of each action's issue: a sub-task type in
 *   `parent` and `sessionParent` modes.
 * @property {string[]} labels On every issue created, parents included.
 * @property {JiraBoardValue} [board] Where each created issue is placed on the
 *   team's board, once its key is stored. Absent: wherever Jira puts it.
 */

/**
 * @typedef {{ ok: true, target: JiraTargetValue }
 *   | { ok: false, error: 'invalid_jira_target' | 'invalid_jira_labels' }} JiraTargetValidation
 */

/**
 * The target to store or use, built fresh from what was sent, or the code to
 * refuse it with. Shared by `/jira/target`, `/jira/issues` (its one-time
 * override) and the screens' target form.
 *
 *  - `project` mode creates issues in a project: a project key and an issue
 *    type id are required.
 *  - `parent` mode creates sub-tasks under one issue: a parent issue key and an
 *    issue type id are required. The project is the parent's, read from Jira.
 *  - `sessionParent` mode creates one parent issue per retrospective or health
 *    check (and one for the team dashboard's actions) in a project, the first
 *    time one of its actions is sent, and each action as its sub-task: a
 *    project key, the parent's type (`parentIssueTypeId`) and the sub-task
 *    type (`issueTypeId`) are required. Whether a type is a sub-task type only
 *    Jira knows, but the same id for both is wrong offline, and refused.
 *
 * A `board` (`normalizeJiraBoard`) may go with any mode: where each issue is
 * placed once created. It is optional, and a board that cannot be stored
 * refuses the target.
 *
 * Every other field is dropped, including the key the mode does not use, so a
 * stored target never carries a stale half. Missing labels read as none; a bad
 * target (its board included) is reported before bad labels.
 *
 * @param {unknown} target
 * @returns {JiraTargetValidation}
 */
export const validateJiraTarget = (target) => {
  const refuse = (error) => ({ ok: false, error });
  if (!target || typeof target !== 'object' || Array.isArray(target)) return refuse(INVALID_JIRA_TARGET_ERROR);

  const { mode, projectKey, parentKey, parentIssueTypeId, issueTypeId, labels, board } = /** @type {Record<string, unknown>} */ (target);
  if (!isJiraIssueTypeId(issueTypeId)) return refuse(INVALID_JIRA_TARGET_ERROR);

  let destination;
  if (mode === 'project') {
    if (!isJiraProjectKey(projectKey)) return refuse(INVALID_JIRA_TARGET_ERROR);
    destination = { mode, projectKey };
  } else if (mode === 'parent') {
    if (!isJiraIssueKey(parentKey)) return refuse(INVALID_JIRA_TARGET_ERROR);
    destination = { mode, parentKey };
  } else if (mode === 'sessionParent') {
    if (!isJiraProjectKey(projectKey)) return refuse(INVALID_JIRA_TARGET_ERROR);
    if (!isJiraIssueTypeId(parentIssueTypeId) || parentIssueTypeId === issueTypeId) return refuse(INVALID_JIRA_TARGET_ERROR);
    destination = { mode, projectKey, parentIssueTypeId };
  } else {
    return refuse(INVALID_JIRA_TARGET_ERROR);
  }

  const normalizedBoard = board === undefined || board === null ? null : normalizeJiraBoard(board);
  if (board !== undefined && board !== null && !normalizedBoard) return refuse(INVALID_JIRA_TARGET_ERROR);

  const normalizedLabels = labels === undefined || labels === null ? [] : normalizeJiraLabels(labels);
  if (!normalizedLabels) return refuse(INVALID_JIRA_LABELS_ERROR);

  return {
    ok: true,
    target: { ...destination, issueTypeId, labels: normalizedLabels, ...(normalizedBoard ? { board: normalizedBoard } : {}) }
  };
};

/**
 * True when `value` can be sent to find a Jira user (`/jira/users`): a login,
 * an email or a name as typed, bounded and with no control character.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isJiraLogin = (value) => isJiraText(value);

// A Jira Cloud account id (`5b10ac8d82e05b22cc7d4ef5`,
// `557058:f58131cb-b67d-43c7-b30d-6b58d40bd077`).
const JIRA_ACCOUNT_ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;

/**
 * @typedef {{ name: string, displayName: string } | { accountId: string, displayName: string }} JiraUserLink
 */

/**
 * The Jira user a team member's issues are assigned to, as stored in
 * `team.jiraUsers[memberId]`, or `null` when the entry is not one. Data
 * Center names a user by `name` (the login), Cloud by `accountId`; both keep
 * the `displayName` Jira gave, to show it. Every other field is dropped.
 *
 * Any team credential can post to the team record's routes, so an entry is
 * data until it passes this: the server reads it before it assigns, and the
 * screens before they show it.
 *
 * @param {unknown} value
 * @returns {JiraUserLink | null}
 */
export const jiraUserLinkOf = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { name, accountId, displayName } = /** @type {Record<string, unknown>} */ (value);
  if (!isJiraText(displayName)) return null;
  if (typeof accountId === 'string' && JIRA_ACCOUNT_ID_PATTERN.test(accountId)) return { accountId, displayName };
  if (isJiraText(name)) return { name, displayName };
  return null;
};

/** How many members' Jira users one team record may hold: far more people than any team has. */
export const JIRA_USERS_MAX = 500;

/**
 * The valid entries of a team record's `jiraUsers`, in their stored order: a
 * key that is not a plausible member id (`__proto__` among them) or an entry
 * that is not a Jira user is dropped, which is how junk any path left heals.
 *
 * @param {unknown} team
 * @returns {Array<[string, JiraUserLink]>}
 */
export const jiraUserEntries = (team) => {
  const map = team && typeof team === 'object' ? /** @type {Record<string, unknown>} */ (team).jiraUsers : null;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return [];
  const entries = [];
  for (const [memberId, value] of Object.entries(map)) {
    const link = isValidRaterId(memberId) ? jiraUserLinkOf(value) : null;
    if (link) entries.push([memberId, link]);
  }
  return entries;
};

/**
 * The Jira user stored for `memberId` on a team record (`team.jiraUsers`), or
 * `null`. Read as an own property only: a member id is a client's string, and
 * `__proto__` must not answer the map's prototype.
 *
 * @param {unknown} team
 * @param {unknown} memberId
 * @returns {JiraUserLink | null}
 */
export const jiraUserOf = (team, memberId) => {
  if (!isValidRaterId(memberId)) return null;
  const map = team && typeof team === 'object' ? /** @type {Record<string, unknown>} */ (team).jiraUsers : null;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  if (!Object.prototype.hasOwnProperty.call(map, memberId)) return null;
  return jiraUserLinkOf(/** @type {Record<string, unknown>} */ (map)[memberId]);
};
