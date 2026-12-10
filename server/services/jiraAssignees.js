/**
 * Whom an action's issue is assigned to in Jira (`docs/agents/jira.md`,
 * *Assignees*): the action's assignee in RetroGemini, matched with their Jira
 * account by one of two reliable ways, in this order:
 *
 *  1. the Jira user the team stored for that member in Settings → Jira
 *     (`team.jiraUsers`, written only by `/jira/users`): a choice someone made;
 *  2. else the address on the member's roster row, which Jira is asked for:
 *     the account whose address it is, exactly (`jiraUserByAddress`).
 *
 * Never a name: two colleagues can share one, and a guess would assign an
 * issue to the wrong person without anyone being told. A member with neither
 * is assigned nothing.
 *
 * The same match serves twice: `/jira/assignees` checks it before anything is
 * created, so the dialog can say who cannot be found, who is ambiguous and
 * who Jira does not let be assigned issues where they go; and the batch
 * (`jiraIssues.js`) assigns each created issue by it. Nothing it finds is
 * stored: a match by address is made again each time, from the roster as it
 * is then.
 */

import {
  isJiraIssueKey,
  isJiraProjectKey,
  jiraUserLinkOf,
  jiraUserOf
} from '../../utils/jira.js';
import { isValidRaterId } from '../../utils/memberId.js';
import { parseEmailInput } from '../../utils/emailAddress.js';

/** Members one check may ask about: far more than the actions of one send have assignees. */
export const JIRA_ASSIGNEE_CHECK_MAX_MEMBERS = 50;

// The refusals Jira explains (`jiraClient.js`: 400, 403, 404), each about the
// call that met it; any other failure says Jira is in trouble (`checkJiraAssignees`).
const JIRA_REFUSALS = new Set(['jira_refused', 'jira_forbidden', 'jira_not_found']);

// Data Center masks an address it shows in part: "alice at example dot org".
const unmasked = (address) => address.replace(/\s+at\s+/giu, '@').replace(/\s+dot\s+/giu, '.');

const shownAddress = (user) => (typeof user?.emailAddress === 'string' && user.emailAddress.trim() !== ''
  ? unmasked(user.emailAddress.trim()).toLowerCase()
  : null);

/**
 * The Jira user an address names, among the active users Jira's search
 * answered for it (`jiraClient.findUsers`): the one whose address it is,
 * letter case aside, even masked; else, when Jira shows none of the
 * addresses (Cloud's privacy setting), the only user it found for the whole
 * address. Several accounts with the address, or several hidden ones, are
 * ambiguous; none is `not_found` — and so is a search that showed an address
 * that is another (a name or an address that merely starts so), whatever it
 * found beside it: the search matched more than the whole address, so a user
 * whose address it hides may be anyone.
 *
 * @template {{ emailAddress: string | null }} U
 * @param {U[]} users
 * @param {string} email An address as `parseEmailInput` cleans it.
 * @returns {{ status: 'found', user: U } | { status: 'ambiguous', count: number } | { status: 'not_found' }}
 */
export const jiraUserByAddress = (users, email) => {
  const wanted = email.toLowerCase();
  const exact = users.filter((user) => shownAddress(user) === wanted);
  if (exact.length === 1) return { status: 'found', user: exact[0] };
  if (exact.length > 1) return { status: 'ambiguous', count: exact.length };
  if (users.some((user) => shownAddress(user) !== null)) return { status: 'not_found' };
  if (users.length === 1) return { status: 'found', user: users[0] };
  if (users.length > 1) return { status: 'ambiguous', count: users.length };
  return { status: 'not_found' };
};

/** The link a user found by the search is assigned by (`jiraUserLinkOf`), or `null`. */
export const jiraLinkOfFoundUser = (user) => jiraUserLinkOf(user?.accountId
  ? { accountId: user.accountId, displayName: user.displayName }
  : { name: user?.name, displayName: user?.displayName });

const rosterMemberOf = (team, memberId) => [
  ...(Array.isArray(team?.members) ? team.members : []),
  ...(Array.isArray(team?.archivedMembers) ? team.archivedMembers : [])
].find((member) => member && typeof member === 'object' && member.id === memberId) ?? null;

/**
 * How a member's Jira account is found, decided from the team record alone:
 * `{ link }` (the Jira user stored for them), `{ email }` (their roster
 * address, cleaned by the shared rule), `{ none: true }` when they have
 * neither, `null` for no member (an action nobody is assigned to).
 *
 * @returns {{ link: object } | { email: string } | { none: true } | null}
 */
export const assigneeSourceOf = (team, memberId) => {
  if (!isValidRaterId(memberId)) return null;
  const link = jiraUserOf(team, memberId);
  if (link) return { link };
  const member = rosterMemberOf(team, memberId);
  const parsed = parseEmailInput(typeof member?.email === 'string' ? member.email : '');
  return parsed.ok && parsed.email ? { email: parsed.email } : { none: true };
};

/**
 * Where an issue of `target` is created, as Jira's assignable search takes
 * it: the project, or the parent issue a sub-task goes under (its project's
 * permissions decide). `null` for no usable target.
 *
 * @returns {{ projectKey: string } | { issueKey: string } | null}
 */
export const assigneeScopeOf = (target) => {
  if (!target || typeof target !== 'object') return null;
  if (target.mode === 'parent') return isJiraIssueKey(target.parentKey) ? { issueKey: target.parentKey } : null;
  return isJiraProjectKey(target.projectKey) ? { projectKey: target.projectKey } : null;
};

/**
 * A scope a request names, `{ projectKey }` or `{ issueKey }`, exactly one of
 * them; `null` when it is not one.
 */
export const parseAssigneeScope = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { projectKey, issueKey } = value;
  if (projectKey !== undefined && issueKey !== undefined) return null;
  if (isJiraProjectKey(projectKey)) return { projectKey };
  if (isJiraIssueKey(issueKey)) return { issueKey };
  return null;
};

/**
 * Looks addresses up in Jira, each once however many of a request's actions
 * its member is assigned (a failed lookup included: it is not asked again).
 *
 * @param {{ findUsers: (login: string) => Promise<Array<object>> }} client
 */
export const createAddressLookup = (client) => {
  const lookups = new Map();
  return (email) => {
    if (!lookups.has(email)) lookups.set(email, client.findUsers(email).then((users) => jiraUserByAddress(users, email)));
    return lookups.get(email);
  };
};

/**
 * What `/jira/assignees` answers for each member, checked in Jira with the
 * team's token where an issue of theirs would be created (`scope`):
 *
 *  - `assignable`, with Jira's display name and how it was matched (`link`,
 *    or `email` with the address);
 *  - `not_assignable`: the account exists, and Jira does not let it be
 *    assigned issues there;
 *  - `not_found` / `ambiguous` (with `count`): no Jira account, or several,
 *    has the member's address;
 *  - `no_account`: no Jira user stored for them, and no address to look for;
 *  - `unchecked`: Jira did not answer, was in trouble before their turn, or
 *    there was no time left to ask.
 *
 * Members are checked one after the other, and none is started past
 * `isPastBudget()`, nor after Jira was in trouble: a rate limit, no answer, a
 * failure or a redirect — any failure but a refusal Jira explained (400, 403,
 * 404), which is about the call that met it. Every further call would meet
 * the same answer, and keep a throttled token throttled for the creation that
 * follows. A token Jira refuses ends the whole check (it throws): the route
 * answers it as every route does.
 *
 * @param {object} deps
 * @param {object} deps.team The team record.
 * @param {string[]} deps.memberIds Distinct member ids.
 * @param {{ findUsers: Function, isAssignable: Function }} deps.client
 * @param {{ projectKey: string } | { issueKey: string }} deps.scope
 * @param {() => boolean} deps.isPastBudget
 * @param {(err: unknown) => boolean} deps.isRefusedToken Whether an error is the token refused.
 * @param {(err: unknown) => boolean} deps.isJiraFailure Whether an error is Jira's (else it is thrown).
 * @param {(where: string, err: unknown) => void} [deps.logFailure]
 */
export const checkJiraAssignees = async ({
  team,
  memberIds,
  client,
  scope,
  isPastBudget,
  isRefusedToken,
  isJiraFailure,
  logFailure = () => {}
}) => {
  const lookup = createAddressLookup(client);
  /** @type {Record<string, object>} */
  const checks = {};
  let troubled = false;
  for (const memberId of memberIds) {
    const source = assigneeSourceOf(team, memberId);
    if (!source || 'none' in source) {
      checks[memberId] = { status: 'no_account' };
      continue;
    }
    if (troubled || isPastBudget()) {
      checks[memberId] = { status: 'unchecked' };
      continue;
    }
    try {
      let link;
      let how;
      if ('link' in source) {
        link = source.link;
        how = { match: 'link' };
      } else {
        const found = await lookup(source.email);
        if (found.status === 'not_found') {
          checks[memberId] = { status: 'not_found', email: source.email };
          continue;
        }
        if (found.status === 'ambiguous') {
          checks[memberId] = { status: 'ambiguous', email: source.email, count: found.count };
          continue;
        }
        link = jiraLinkOfFoundUser(found.user);
        if (!link) {
          checks[memberId] = { status: 'not_found', email: source.email };
          continue;
        }
        how = { match: 'email', email: source.email };
        if (isPastBudget()) {
          checks[memberId] = { status: 'unchecked' };
          continue;
        }
      }
      const assignable = await client.isAssignable(link, scope);
      checks[memberId] = { status: assignable ? 'assignable' : 'not_assignable', displayName: link.displayName, ...how };
    } catch (err) {
      if (isRefusedToken(err) || !isJiraFailure(err)) throw err;
      logFailure('checking an assignee', err);
      checks[memberId] = { status: 'unchecked' };
      if (!JIRA_REFUSALS.has(err.code)) troubled = true;
    }
  }
  return checks;
};
