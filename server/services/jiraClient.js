/**
 * Jira client — the only code that talks to Jira.
 *
 * Every call goes to the Jira the super admin configured: the URL is the base
 * URL plus one of a fixed set of REST paths (`jiraApiUrl`, which keeps a
 * context path such as `/jira`), and a project key, an issue key or a numeric
 * id (a board, a sprint, a transition) is validated before it becomes part of
 * a path; a user's login only ever travels encoded in a query. A client of
 * this module therefore cannot make the server call any other address,
 * whatever a request body holds.
 *
 * It speaks REST API v2, which Data Center and Cloud both serve, and the Agile
 * REST API 1.0 for boards and sprints. The two differ in how a team
 * authenticates, and the credential says which applies: an email beside the
 * token means Cloud's Basic `email:api-token`, a token alone means a Data
 * Center personal access token sent as `Bearer`. It also says how a user is
 * named: by `accountId` on Cloud, by `name` (the login) on Data Center.
 *
 * ## Errors
 *
 * Every failure is a `JiraError`. Its `outcome` is what the caller decides on
 * when the call was a creation:
 *
 *  - `'refused'`: Jira answered, and did not create anything (a 3xx or a 4xx);
 *  - `'not_sent'`: Jira never received the request (no connection, no TLS);
 *  - `'unknown'`: the issue may exist — a 5xx, a request sent whose answer was
 *    lost, or a 2xx without a usable key. Such an action is never created again
 *    automatically.
 *
 * `jiraMessages` carries what Jira wrote (`errorMessages` and the values of
 * `errors`), bounded, so a refusal can be shown to the facilitator in Jira's
 * own words, and `jiraFields` the fields Jira named (the keys of `errors`),
 * which tell a refusal of the action's own text from one of the target's.
 *
 * A call that got no answer is `jira_unreachable` whatever stopped it, and
 * `transport` says what did (`tls`, `network`, `timeout`, `deadline`,
 * `too_large`) with `transportCode`, the system's or OpenSSL's code
 * (`UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, `ENOTFOUND`, `ECONNREFUSED`): what an
 * administrator needs to tell a missing CA from a wrong `NO_PROXY` or a host
 * that is down. Both are codes, never the transport's message, which names the
 * host, its address and its port.
 *
 * Nothing in an error carries the token or the request URL.
 */

import {
  isJiraIssueKey,
  isJiraIssueTypeId,
  isJiraNumericId,
  isJiraProjectKey,
  JIRA_BOARD_COLUMN_MAX_STATUSES,
  jiraApiUrl,
  jiraUserLinkOf,
  parseJiraBaseUrl
} from '../../utils/jira.js';
import { OutboundHttpError, request as outboundRequest } from './outboundHttp.js';

/**
 * The wall-clock limit of one Jira call. A draining pod waits for one such
 * call and the write of its key before it exits (`shutdown.js`).
 */
export const JIRA_CALL_DEADLINE_MS = 15000;

/** No Jira answer this client reads is anywhere near this size. */
export const JIRA_RESPONSE_MAX_BYTES = 1024 * 1024;

// The issue-type list is paged; ten pages of a hundred is far beyond any real
// project, and stops a server that never says it is done.
const ISSUE_TYPE_PAGE_SIZE = 100;
const ISSUE_TYPE_MAX_PAGES = 10;

// A board's columns and sprints, a user search, an issue's transitions: one
// page of each is read, bounded far beyond any real board.
const BOARD_MAX_COLUMNS = 50;
const SPRINT_PAGE_SIZE = 50;
const USER_SEARCH_MAX_RESULTS = 10;
// Data Center's assignable search is a search: a login matches every user it
// is part of, and the one whose login it is may come anywhere in the answer.
// Jira answers a thousand at most.
const ASSIGNABLE_SEARCH_MAX_RESULTS = 1000;
const TRANSITIONS_MAX = 100;
// The Agile API moves at most fifty issues to a sprint in one call.
export const JIRA_SPRINT_MOVE_MAX_ISSUES = 50;

// Jira's refusal is shown to the facilitator as written, within these bounds.
const JIRA_MESSAGES_MAX = 20;
const JIRA_MESSAGE_MAX_LENGTH = 500;

// A rate limit's Retry-After is honoured as whole seconds only (an HTTP date
// would need a trustworthy clock on both sides), and never beyond two minutes.
const RETRY_AFTER_MAX_SECONDS = 120;

const LOCATION_MAX_LENGTH = 2048;
const TEXT_MAX_LENGTH = 255;

// A field Jira names in `errors`: `summary`, `labels`, `customfield_10100`.
const JIRA_FIELD_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

// What stopped a call that got no answer (`OutboundHttpError.code`), and the
// shape of the code underneath it: an errno (`ECONNREFUSED`), a Node code
// (`ERR_TLS_CERT_ALTNAME_INVALID`) or an OpenSSL one.
const TRANSPORT_KINDS = new Set(['tls', 'network', 'timeout', 'deadline', 'too_large']);
const TRANSPORT_CODE_PATTERN = /^[A-Z0-9_]{1,64}$/;

/**
 * @typedef {'refused' | 'not_sent' | 'unknown'} JiraOutcome
 */

export class JiraError extends Error {
  /**
   * @param {object} details
   * @param {string} details.code `jira_refused`, `jira_auth_failed`, `jira_forbidden`, `jira_not_found`,
   *   `jira_rate_limited`, `jira_redirect`, `jira_unavailable` or `jira_unreachable`.
   * @param {JiraOutcome} details.outcome
   * @param {number | null} [details.status] Jira's HTTP status; `null` when no answer came back.
   * @param {string[]} [details.jiraMessages]
   * @param {string[]} [details.jiraFields] The fields Jira's `errors` named.
   * @param {number | null} [details.retryAfterSeconds] Only for `jira_rate_limited`.
   * @param {string | null} [details.location] Only for `jira_redirect`.
   * @param {string | null} [details.transport] Only for `jira_unreachable`: what stopped the call.
   * @param {string | null} [details.transportCode] Only for `jira_unreachable`: the code underneath, when known.
   * @param {{ cause?: unknown }} [options]
   */
  constructor({
    code,
    outcome,
    status = null,
    jiraMessages = [],
    jiraFields = [],
    retryAfterSeconds = null,
    location = null,
    transport = null,
    transportCode = null
  }, options) {
    super(status === null ? `Jira request failed: ${code}` : `Jira answered ${status}: ${code}`, options);
    this.name = 'JiraError';
    this.code = code;
    this.status = status;
    this.jiraMessages = jiraMessages;
    this.jiraFields = jiraFields;
    this.retryAfterSeconds = retryAfterSeconds;
    this.outcome = outcome;
    this.location = location;
    this.transport = transport;
    this.transportCode = transportCode;
  }
}

/**
 * What stopped a call that got no answer, as codes a log line or the console
 * may show: never the transport's message, which names the host and its port.
 *
 * @param {OutboundHttpError} err
 * @returns {{ transport: string | null, transportCode: string | null }}
 */
const transportOf = (err) => {
  const inner = err.cause && typeof err.cause === 'object' ? /** @type {{ code?: unknown }} */ (err.cause).code : undefined;
  return {
    transport: TRANSPORT_KINDS.has(err.code) ? err.code : null,
    transportCode: typeof inner === 'string' && TRANSPORT_CODE_PATTERN.test(inner) ? inner : null
  };
};

// A Bearer token travels in the header as typed, so it must be visible ASCII
// with no space. Personal access tokens and Cloud API tokens all are.
const HEADER_TOKEN_PATTERN = /^[\x21-\x7e]+$/;
const hasControlCharacter = (text) => [...text].some((char) => {
  const code = char.charCodeAt(0);
  return code < 0x20 || code === 0x7f;
});

/**
 * True when `credential` can be sent to Jira: `{ token }` for Data Center or
 * `{ token, email }` for Cloud. An email is refused when it holds a colon,
 * which would move the boundary between email and token in a Basic header.
 *
 * @param {unknown} credential
 * @returns {boolean}
 */
export const isJiraCredential = (credential) => {
  if (!credential || typeof credential !== 'object') return false;
  const { token, email } = /** @type {Record<string, unknown>} */ (credential);
  if (typeof token !== 'string' || !HEADER_TOKEN_PATTERN.test(token)) return false;
  if (email === undefined || email === null) return true;
  return typeof email === 'string' && email !== '' && !email.includes(':') && !hasControlCharacter(email);
};

const authorizationFor = (credential) => {
  if (credential === null || credential === undefined) return null;
  if (!isJiraCredential(credential)) throw new TypeError('createJiraClient: the credential cannot be sent to Jira');
  const { token, email } = credential;
  if (typeof email === 'string') return `Basic ${Buffer.from(`${email}:${token}`, 'utf8').toString('base64')}`;
  return `Bearer ${token}`;
};

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Cut at `max` UTF-16 units, one less when the cut would halve an emoji.
 *
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export const truncate = (text, max) => {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
};

const boundedText = (value) => (typeof value === 'string' && value !== '' ? truncate(value, TEXT_MAX_LENGTH) : null);

/** Jira's own words: `errorMessages`, then the values of `errors`. */
const jiraMessagesOf = (body) => {
  const data = parseJson(body);
  if (!isObject(data)) return [];
  const messages = [
    ...(Array.isArray(data.errorMessages) ? data.errorMessages : []),
    ...(isObject(data.errors) ? Object.values(data.errors) : [])
  ];
  return messages
    .filter((message) => typeof message === 'string' && message.trim() !== '')
    .slice(0, JIRA_MESSAGES_MAX)
    .map((message) => truncate(message, JIRA_MESSAGE_MAX_LENGTH));
};

const headerValue = (headers, name) => {
  const value = headers?.[name];
  return Array.isArray(value) ? value[0] : value;
};

const retryAfterOf = (headers) => {
  const value = headerValue(headers, 'retry-after');
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) return null;
  return Math.min(Number.parseInt(value.trim(), 10), RETRY_AFTER_MAX_SECONDS);
};

/**
 * What stopped a call that got no answer, as `transport` and its code
 * (`tls DEPTH_ZERO_SELF_SIGNED_CERT`), or `null` for any other error.
 *
 * @param {unknown} err
 * @returns {string | null}
 */
export const unreachableCause = (err) => {
  if (!(err instanceof JiraError) || err.code !== 'jira_unreachable') return null;
  return `${err.transport ?? 'unknown'}${err.transportCode ? ` ${err.transportCode}` : ''}`;
};

/**
 * Logs why Jira could not be reached, where a team route or a batch stops on
 * it, so the super admin's log viewer tells a certificate from a proxy or a
 * host that is down. The team's answer says only `jira_unreachable`, as the
 * `/api/ai/*` routes say only `ai_error`.
 *
 * @param {string} where What the call was for.
 * @param {string} teamId
 * @param {unknown} err
 */
export const logUnreachable = (where, teamId, err) => {
  const cause = unreachableCause(err);
  if (cause) console.warn(`[Server] Jira could not be reached (${where}, team ${JSON.stringify(teamId)}): ${cause}`);
};

/** The fields Jira named in `errors`, bounded. */
const jiraFieldsOf = (body) => {
  const data = parseJson(body);
  if (!isObject(data) || !isObject(data.errors)) return [];
  return Object.keys(data.errors).filter((field) => JIRA_FIELD_PATTERN.test(field)).slice(0, JIRA_MESSAGES_MAX);
};

/** The error a non-2xx answer stands for. */
const errorForAnswer = ({ status, headers, body }) => {
  const details = { status, jiraMessages: jiraMessagesOf(body), jiraFields: jiraFieldsOf(body) };
  if (status >= 300 && status < 400) {
    const location = headerValue(headers, 'location');
    return new JiraError({
      ...details,
      code: 'jira_redirect',
      outcome: 'refused',
      location: typeof location === 'string' ? truncate(location, LOCATION_MAX_LENGTH) : null
    });
  }
  if (status === 400) return new JiraError({ ...details, code: 'jira_refused', outcome: 'refused' });
  if (status === 401) return new JiraError({ ...details, code: 'jira_auth_failed', outcome: 'refused' });
  if (status === 403) return new JiraError({ ...details, code: 'jira_forbidden', outcome: 'refused' });
  if (status === 404) return new JiraError({ ...details, code: 'jira_not_found', outcome: 'refused' });
  if (status === 429) {
    return new JiraError({ ...details, code: 'jira_rate_limited', outcome: 'refused', retryAfterSeconds: retryAfterOf(headers) });
  }
  // A 408 can come from a proxy that already passed the request on, so it is
  // not proof that nothing was created; every other 4xx is a refusal.
  if (status >= 400 && status < 500 && status !== 408) {
    return new JiraError({ ...details, code: 'jira_refused', outcome: 'refused' });
  }
  return new JiraError({ ...details, code: 'jira_unavailable', outcome: 'unknown' });
};

// A 2xx this client cannot read: it is not Jira answering as documented, and
// for a creation nothing proves the issue was not made.
const unreadable = (status) => new JiraError({ code: 'jira_unavailable', outcome: 'unknown', status });

// Jira's ids (issue types, projects, issues) are digit strings, which some
// versions send as numbers. They are kept as the string Jira expects back; an
// issue-type id and any other Jira id share that shape.
const numericId = (value) => {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  return isJiraIssueTypeId(id) ? id : null;
};

// Where a type sits in Jira Cloud's hierarchy: −1 a sub-task, 0 a standard
// issue, 1 an epic and above. Data Center sends none, and none is invented.
const hierarchyLevelOf = (issueType) =>
  (isObject(issueType) && Number.isSafeInteger(issueType.hierarchyLevel) ? { hierarchyLevel: issueType.hierarchyLevel } : {});

const issueTypeOf = (entry) => {
  const id = isObject(entry) ? numericId(entry.id) : null;
  if (!id) return null;
  return { id, name: boundedText(entry.name) ?? id, subtask: entry.subtask === true, ...hierarchyLevelOf(entry) };
};

/**
 * True when Jira would refuse a sub-task under this parent (`parentIssue`'s
 * answer): a sub-task cannot hold sub-tasks, and Jira Cloud puts them under
 * level-0 issues only, so an epic (level 1) or anything above cannot either.
 * Data Center gives no level, and then only the sub-task flag decides.
 *
 * @param {{ subtask?: boolean, hierarchyLevel?: number } | null | undefined} parent
 * @returns {boolean}
 */
export const cannotHoldSubtasks = (parent) =>
  parent?.subtask === true || (Number.isSafeInteger(parent?.hierarchyLevel) && parent.hierarchyLevel > 0);

/**
 * The sprint a Scrum board takes new issues into, from its `boardSprints`:
 * its active sprint, else the next one to start, or `null`. Jira also lists,
 * on a board, the sprints of other boards that hold issues the board shows (a
 * project several teams share), each with the board it was created on: the
 * board's own sprints come first, and another board's only when it has none
 * (a board that shows the sprints another one plans), as when Jira says no
 * sprint's board.
 *
 * @param {Array<{ id: string, name: string, state: 'active' | 'future', originBoardId?: string }>} sprints
 * @param {string} boardId
 * @returns {{ id: string, name: string, state: 'active' | 'future' } | null}
 */
export const currentSprintOf = (sprints, boardId) => {
  const own = sprints.filter((sprint) => sprint.originBoardId === boardId);
  const open = own.length > 0 ? own : sprints;
  return open.find((sprint) => sprint.state === 'active') ?? open.find((sprint) => sprint.state === 'future') ?? null;
};

/**
 * @param {object} options
 * @param {string} options.baseUrl The configured Jira, as `parseJiraBaseUrl` accepts it.
 * @param {boolean} [options.allowSelfSignedCerts=false]
 * @param {{ token: string, email?: string } | null} [options.credential=null] `null` calls Jira anonymously.
 * @param {number} [options.timeoutMs=15000] Socket idle timeout of each call.
 * @param {number} [options.deadlineMs=15000] Wall-clock limit of each call.
 * @param {typeof outboundRequest} [options.request] The transport; tests inject one.
 */
export const createJiraClient = ({
  baseUrl,
  allowSelfSignedCerts = false,
  credential = null,
  timeoutMs = 15000,
  deadlineMs = JIRA_CALL_DEADLINE_MS,
  request = outboundRequest
}) => {
  const base = parseJiraBaseUrl(baseUrl);
  if (!base) throw new TypeError('createJiraClient: the base is not a Jira base URL');

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'RetroGemini'
  };
  const authorization = authorizationFor(credential);
  if (authorization) headers.Authorization = authorization;
  // Cloud names a user by account id, Data Center by login (see above).
  const cloud = typeof credential?.email === 'string';

  /**
   * Sends one call; resolves with a 2xx answer, throws a JiraError for anything else.
   * `ownConnection`: never on a pooled connection (see `createIssue`).
   */
  const send = async (method, path, payload, { ownConnection = false } = {}) => {
    let answer;
    try {
      answer = await request({
        url: jiraApiUrl(base, path),
        method,
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
        timeoutMs,
        deadlineMs,
        maxBytes: JIRA_RESPONSE_MAX_BYTES,
        rejectUnauthorized: allowSelfSignedCerts === true ? false : undefined,
        ...(ownConnection ? { keepAlive: false } : {})
      });
    } catch (err) {
      if (!(err instanceof OutboundHttpError)) throw err;
      throw new JiraError(
        { ...transportOf(err), code: 'jira_unreachable', outcome: err.phase === 'not_sent' ? 'not_sent' : 'unknown' },
        { cause: err }
      );
    }
    if (answer.status < 200 || answer.status >= 300) throw errorForAnswer(answer);
    return answer;
  };

  const getJson = async (path) => {
    const answer = await send('GET', path);
    const data = parseJson(answer.body);
    if (!isObject(data)) throw unreadable(answer.status);
    return { data, status: answer.status };
  };

  // A list answered bare (Cloud's user search) rather than in an object.
  const getJsonArray = async (path) => {
    const answer = await send('GET', path);
    const data = parseJson(answer.body);
    if (!Array.isArray(data)) throw unreadable(answer.status);
    return data;
  };

  /**
   * The Jira's version and kind. Callable anonymously: the super admin's
   * connection test uses it before any team has a token.
   *
   * @returns {Promise<{ version: string, versionNumbers: number[], deploymentType: 'Cloud' | 'Server' }>}
   */
  const serverInfo = async () => {
    const { data, status } = await getJson('/rest/api/2/serverInfo');
    if (typeof data.version !== 'string' || data.version === '') throw unreadable(status);
    return {
      version: truncate(data.version, TEXT_MAX_LENGTH),
      versionNumbers: Array.isArray(data.versionNumbers)
        ? data.versionNumbers.filter((part) => Number.isSafeInteger(part)).slice(0, 4)
        : [],
      // Only Cloud says so; Data Center and Server answer "Server", and an
      // old Server says nothing.
      deploymentType: data.deploymentType === 'Cloud' ? 'Cloud' : 'Server'
    };
  };

  /**
   * Who the credential belongs to. Data Center names a user by `name`, Cloud
   * by `accountId`; both carry a `displayName`.
   *
   * @returns {Promise<{ displayName: string | null, name: string | null, accountId: string | null, emailAddress: string | null }>}
   */
  const myself = async () => {
    const { data, status } = await getJson('/rest/api/2/myself');
    const identity = {
      displayName: boundedText(data.displayName),
      name: boundedText(data.name),
      accountId: boundedText(data.accountId),
      emailAddress: boundedText(data.emailAddress)
    };
    if (!identity.displayName && !identity.name && !identity.accountId) throw unreadable(status);
    return identity;
  };

  /**
   * The issue types a project accepts for creation, every page of them. Data
   * Center answers `{ values, isLast }`, Cloud `{ issueTypes }`; both carry
   * `startAt` and `total`. The next page starts after the types actually
   * returned, since a server may answer fewer than `maxResults`.
   *
   * @param {string} projectKey
   * @returns {Promise<Array<{ id: string, name: string, subtask: boolean, hierarchyLevel?: number }>>}
   */
  const issueTypes = async (projectKey) => {
    if (!isJiraProjectKey(projectKey)) throw new TypeError('jiraClient.issueTypes: not a project key');
    const types = [];
    const seen = new Set();
    let startAt = 0;
    for (let page = 0; page < ISSUE_TYPE_MAX_PAGES; page += 1) {
      const { data, status } = await getJson(
        `/rest/api/2/issue/createmeta/${projectKey}/issuetypes?startAt=${startAt}&maxResults=${ISSUE_TYPE_PAGE_SIZE}`
      );
      const values = Array.isArray(data.values) ? data.values : Array.isArray(data.issueTypes) ? data.issueTypes : null;
      if (!values) throw unreadable(status);
      if (values.length === 0) break;

      let added = 0;
      for (const entry of values) {
        const type = issueTypeOf(entry);
        if (!type || seen.has(type.id)) continue;
        seen.add(type.id);
        types.push(type);
        added += 1;
      }

      startAt += values.length;
      if (data.isLast === true) break;
      if (typeof data.total === 'number' && startAt >= data.total) break;
      // A server that ignores `startAt` answers its first page again.
      if (added === 0) break;
    }
    return types;
  };

  /**
   * What a sub-task needs to know about its parent: its project (a sub-task is
   * created in the parent's project) and whether it is a sub-task itself,
   * which Jira refuses as a parent. Jira Cloud also says where the parent's
   * type sits in its hierarchy (`hierarchyLevel`, absent on Data Center): it
   * puts sub-tasks under level-0 issues only, so an epic (level 1) cannot hold
   * them either. The key is Jira's current one, which differs from the one
   * asked for when the issue was moved.
   *
   * @param {string} key
   * @returns {Promise<{ key: string, projectId: string, projectKey: string, subtask: boolean, hierarchyLevel?: number }>}
   */
  const parentIssue = async (key) => {
    if (!isJiraIssueKey(key)) throw new TypeError('jiraClient.parentIssue: not an issue key');
    const { data, status } = await getJson(`/rest/api/2/issue/${key}?fields=project,issuetype`);
    const project = isObject(data.fields) && isObject(data.fields.project) ? data.fields.project : null;
    const issueType = isObject(data.fields) && isObject(data.fields.issuetype) ? data.fields.issuetype : null;
    const projectId = numericId(project?.id);
    if (!isJiraIssueKey(data.key) || !projectId || !isJiraProjectKey(project?.key)) throw unreadable(status);
    return { key: data.key, projectId, projectKey: project.key, subtask: issueType?.subtask === true, ...hierarchyLevelOf(issueType) };
  };

  /**
   * Creates one issue from Jira's `fields` object, which the caller builds.
   *
   * Sent on a connection of its own, never on a pooled one. Jira's Tomcat
   * closes an idle connection after a while; a pooled one closed at the moment
   * it is reused fails after the body was written, which is read as "sent,
   * answer lost" — and the action is marked "may already be in Jira" for an
   * issue that was never created. The reads keep the pool: a read that fails
   * so is simply not answered.
   *
   * @param {Record<string, unknown>} fields
   * @returns {Promise<{ key: string, id: string | null }>}
   */
  const createIssue = async (fields) => {
    if (!isObject(fields)) throw new TypeError('jiraClient.createIssue: fields must be an object');
    const answer = await send('POST', '/rest/api/2/issue', { fields }, { ownConnection: true });
    const data = parseJson(answer.body);
    if (!isObject(data) || !isJiraIssueKey(data.key)) throw unreadable(answer.status);
    return { key: data.key, id: numericId(data.id) };
  };

  /**
   * A board of the Agile API: its name and kind. Jira's `type` is `scrum`,
   * `kanban`, or `simple` (a team-managed project's board), passed on as Jira
   * says it: what it means for placing an issue is the caller's to decide.
   *
   * @param {string} boardId
   * @returns {Promise<{ id: string, name: string, type: string }>}
   */
  const board = async (boardId) => {
    if (!isJiraNumericId(boardId)) throw new TypeError('jiraClient.board: not a board id');
    const { data, status } = await getJson(`/rest/agile/1.0/board/${boardId}`);
    const id = numericId(data.id);
    const type = boundedText(data.type);
    if (!id || !type) throw unreadable(status);
    return { id, name: boundedText(data.name) ?? id, type };
  };

  /**
   * A board's columns, left to right, each with the statuses Jira maps to it.
   * A column no status maps to is left out: no issue can be moved there.
   *
   * @param {string} boardId
   * @returns {Promise<Array<{ name: string, statusIds: string[] }>>}
   */
  const boardColumns = async (boardId) => {
    if (!isJiraNumericId(boardId)) throw new TypeError('jiraClient.boardColumns: not a board id');
    const { data, status } = await getJson(`/rest/agile/1.0/board/${boardId}/configuration`);
    const columns = isObject(data.columnConfig) && Array.isArray(data.columnConfig.columns) ? data.columnConfig.columns : null;
    if (!columns) throw unreadable(status);
    const read = [];
    for (const column of columns.slice(0, BOARD_MAX_COLUMNS)) {
      const name = isObject(column) ? boundedText(column.name) : null;
      const statuses = isObject(column) && Array.isArray(column.statuses) ? column.statuses : [];
      const statusIds = [...new Set(statuses.map((entry) => (isObject(entry) ? numericId(entry.id) : null)).filter(Boolean))]
        .slice(0, JIRA_BOARD_COLUMN_MAX_STATUSES);
      if (name && statusIds.length > 0) read.push({ name, statusIds });
    }
    return read;
  };

  /**
   * The sprints an issue can be put in: the board's active sprints, then its
   * future ones, in Jira's order (by state, then by their place in the
   * backlog, so the first future sprint is the next one to start). One page:
   * the first of each state is all a caller needs. Each keeps the board it
   * was created on (`originBoardId`) when Jira says it: Jira also lists
   * another board's sprint that holds issues this board shows
   * (`currentSprintOf` puts the board's own first).
   *
   * @param {string} boardId
   * @returns {Promise<Array<{ id: string, name: string, state: 'active' | 'future', originBoardId?: string }>>}
   */
  const boardSprints = async (boardId) => {
    if (!isJiraNumericId(boardId)) throw new TypeError('jiraClient.boardSprints: not a board id');
    const { data, status } = await getJson(`/rest/agile/1.0/board/${boardId}/sprint?state=active,future&maxResults=${SPRINT_PAGE_SIZE}`);
    if (!Array.isArray(data.values)) throw unreadable(status);
    const sprints = [];
    for (const entry of data.values) {
      const id = isObject(entry) ? numericId(entry.id) : null;
      if (!id || (entry.state !== 'active' && entry.state !== 'future')) continue;
      const originBoardId = numericId(entry.originBoardId);
      sprints.push({ id, name: boundedText(entry.name) ?? id, state: entry.state, ...(originBoardId ? { originBoardId } : {}) });
    }
    return sprints;
  };

  /**
   * Puts issues in a sprint (the Agile API's move, which ranks them last).
   * Jira refuses a sub-task: it goes wherever its parent is.
   *
   * @param {string} sprintId
   * @param {string[]} keys At most `JIRA_SPRINT_MOVE_MAX_ISSUES`.
   */
  const moveToSprint = async (sprintId, keys) => {
    if (!isJiraNumericId(sprintId)) throw new TypeError('jiraClient.moveToSprint: not a sprint id');
    if (!Array.isArray(keys) || keys.length < 1 || keys.length > JIRA_SPRINT_MOVE_MAX_ISSUES || !keys.every(isJiraIssueKey)) {
      throw new TypeError('jiraClient.moveToSprint: one to fifty issue keys');
    }
    await send('POST', `/rest/agile/1.0/sprint/${sprintId}/issue`, { issues: [...keys] });
  };

  /**
   * An issue's status and the transitions its workflow offers from there,
   * each with the status it leads to: what moving it to a board column needs.
   *
   * @param {string} key
   * @returns {Promise<{ statusId: string, transitions: Array<{ id: string, toStatusId: string }> }>}
   */
  const issueTransitions = async (key) => {
    if (!isJiraIssueKey(key)) throw new TypeError('jiraClient.issueTransitions: not an issue key');
    const { data, status } = await getJson(`/rest/api/2/issue/${key}?fields=status&expand=transitions`);
    const statusId = isObject(data.fields) && isObject(data.fields.status) ? numericId(data.fields.status.id) : null;
    if (!statusId || !Array.isArray(data.transitions)) throw unreadable(status);
    const transitions = [];
    for (const entry of data.transitions.slice(0, TRANSITIONS_MAX)) {
      const id = isObject(entry) ? numericId(entry.id) : null;
      const toStatusId = isObject(entry) && isObject(entry.to) ? numericId(entry.to.id) : null;
      if (id && toStatusId) transitions.push({ id, toStatusId });
    }
    return { statusId, transitions };
  };

  /**
   * Moves an issue through one transition of its workflow. Jira refuses one
   * whose screen asks for a field (a resolution, a comment) that is not sent.
   *
   * @param {string} key
   * @param {string} transitionId
   */
  const transitionIssue = async (key, transitionId) => {
    if (!isJiraIssueKey(key)) throw new TypeError('jiraClient.transitionIssue: not an issue key');
    if (!isJiraNumericId(transitionId)) throw new TypeError('jiraClient.transitionIssue: not a transition id');
    await send('POST', `/rest/api/2/issue/${key}/transitions`, { transition: { id: transitionId } });
  };

  /**
   * Assigns an issue to a user (`jiraUserLinkOf`): by account id on Cloud, by
   * login on Data Center, whichever the link holds. Jira refuses a user who
   * cannot be assigned issues in the project, and an account that may not
   * assign them.
   *
   * @param {string} key
   * @param {{ name?: string, accountId?: string, displayName?: string }} user
   */
  const assignIssue = async (key, user) => {
    if (!isJiraIssueKey(key)) throw new TypeError('jiraClient.assignIssue: not an issue key');
    const link = jiraUserLinkOf({ displayName: 'user', ...user });
    if (!link) throw new TypeError('jiraClient.assignIssue: not a Jira user');
    await send('PUT', `/rest/api/2/issue/${key}/assignee`, 'accountId' in link ? { accountId: link.accountId } : { name: link.name });
  };

  /**
   * The active users a login could name: on Cloud the user search (an email
   * or a name: Cloud has no login), on Data Center its user search, which
   * matches the login, the name and the email. `emailAddress` is kept for
   * the caller to tell an exact match, when Jira shows it; it is never stored.
   *
   * @param {string} login
   * @returns {Promise<Array<{ name: string | null, accountId: string | null, displayName: string, emailAddress: string | null }>>}
   */
  const findUsers = async (login) => {
    if (typeof login !== 'string' || login.trim() === '' || hasControlCharacter(login)) {
      throw new TypeError('jiraClient.findUsers: not a login');
    }
    const query = encodeURIComponent(login.trim());
    const entries = cloud
      ? await getJsonArray(`/rest/api/2/user/search?query=${query}&maxResults=${USER_SEARCH_MAX_RESULTS}`)
      : await getJsonArray(`/rest/api/2/user/search?username=${query}&maxResults=${USER_SEARCH_MAX_RESULTS}`);
    const users = [];
    for (const entry of entries.slice(0, USER_SEARCH_MAX_RESULTS)) {
      if (!isObject(entry) || entry.active === false) continue;
      // An app's account (Cloud) is not a person a team member could be.
      if (typeof entry.accountType === 'string' && entry.accountType !== 'atlassian') continue;
      const displayName = boundedText(entry.displayName);
      const name = cloud ? null : boundedText(entry.name);
      const accountId = cloud ? boundedText(entry.accountId) : null;
      if (!displayName || !jiraUserLinkOf({ displayName, ...(accountId ? { accountId } : { name }) })) continue;
      users.push({ name, accountId, displayName, emailAddress: boundedText(entry.emailAddress) });
    }
    return users;
  };

  /**
   * Whether a user (`jiraUserLinkOf`) can be assigned issues where `scope`
   * says: `{ projectKey }` for an issue created in that project, `{ issueKey }`
   * for a sub-task created under that issue, whose project decides. Jira's
   * assignable search, as the issue would be created: by the account id,
   * exactly, on Cloud; on Data Center by the login, among the users the
   * search matches, keeping the one whose login it is (letter case aside).
   *
   * @param {{ name?: string, accountId?: string, displayName?: string }} user
   * @param {{ projectKey?: string, issueKey?: string }} scope
   * @returns {Promise<boolean>}
   */
  const isAssignable = async (user, scope) => {
    const link = jiraUserLinkOf({ displayName: 'user', ...user });
    if (!link) throw new TypeError('jiraClient.isAssignable: not a Jira user');
    let where = null;
    if (scope && isJiraIssueKey(scope.issueKey)) where = `issueKey=${encodeURIComponent(scope.issueKey)}`;
    else if (scope && isJiraProjectKey(scope.projectKey)) where = `project=${encodeURIComponent(scope.projectKey)}`;
    if (!where) throw new TypeError('jiraClient.isAssignable: neither a project nor an issue');
    if ('accountId' in link) {
      const entries = await getJsonArray(`/rest/api/2/user/assignable/search?${where}&accountId=${encodeURIComponent(link.accountId)}&maxResults=1`);
      return entries.some((entry) => isObject(entry) && entry.accountId === link.accountId && entry.active !== false);
    }
    const entries = await getJsonArray(
      `/rest/api/2/user/assignable/search?${where}&username=${encodeURIComponent(link.name)}&maxResults=${ASSIGNABLE_SEARCH_MAX_RESULTS}`
    );
    const wanted = link.name.toLowerCase();
    return entries.some((entry) => isObject(entry)
      && typeof entry.name === 'string'
      && entry.name.toLowerCase() === wanted
      && entry.active !== false);
  };

  return {
    serverInfo,
    myself,
    issueTypes,
    parentIssue,
    createIssue,
    board,
    boardColumns,
    boardSprints,
    moveToSprint,
    issueTransitions,
    transitionIssue,
    assignIssue,
    findUsers,
    isAssignable,
    cloud
  };
};
