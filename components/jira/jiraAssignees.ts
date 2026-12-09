import type { ActionItem, JiraAssigneeCheck, JiraTarget } from '../../types';
import type { Notice } from '../../i18n/notice';
import { isJiraIssueKey, jiraProjectKeyOf } from '../../utils/jira.js';
import type { JiraAssigneeScope } from '../../services/jiraService';
import type { PreviewTeam } from './jiraIssuePreview';

/**
 * Whom each issue will be assigned to in Jira, said before anything is
 * created (*Assignees*, `docs/agents/jira.md`): the server checks each
 * assignee (`/jira/assignees`) where the issues go, and the dialog says, on
 * each issue, the account it goes to — or why nobody, in words.
 */

/** A check that means the issue will be created without an assignee. */
export const isAssigneeProblem = (check: JiraAssigneeCheck | undefined | null): boolean =>
  !!check && (check.status === 'not_found'
    || check.status === 'ambiguous'
    || check.status === 'not_assignable'
    || check.status === 'no_account');

/**
 * Where the issues the dialog shows would be created, as the check takes it:
 * the parent issue named for this send, else the target's parent issue or
 * project. `null` while the target shown is not one (a change being typed).
 */
export const assigneeScopeOf = (target: JiraTarget | null | undefined, parentKey: string | null = null): JiraAssigneeScope | null => {
  if (parentKey && isJiraIssueKey(parentKey)) return { issueKey: parentKey };
  if (!target) return null;
  if (target.mode === 'parent') return isJiraIssueKey(target.parentKey) ? { issueKey: target.parentKey as string } : null;
  return typeof target.projectKey === 'string' && target.projectKey !== '' ? { projectKey: target.projectKey } : null;
};

/** The roster's names by member id, archived members included: an action keeps its assignee. */
export const rosterNamesOf = (team: PreviewTeam | null | undefined): Map<string, string> => new Map(
  [...(team?.members ?? []), ...(team?.archivedMembers ?? [])]
    .filter(member => member && typeof member.id === 'string' && typeof member.name === 'string')
    .map(member => [member.id, member.name])
);

/**
 * The members the actions are assigned to, each once, in the actions' order:
 * only the ones on the roster, since an id it does not hold names nobody the
 * server could assign either.
 */
export const assigneeIdsOf = (actions: Pick<ActionItem, 'assigneeId'>[], names: Map<string, string>): string[] => [
  ...new Set(actions.map(action => action.assigneeId).filter((id): id is string => typeof id === 'string' && names.has(id)))
];

/** What one check of the dialog is keyed by: the same members, where the same issues go. */
export const assigneeCheckKey = (teamId: string, memberIds: string[], scope: JiraAssigneeScope): string =>
  JSON.stringify([teamId, memberIds, scope]);

/**
 * The line "Assignee in Jira" of one issue. A Jira user stored for the member
 * is named as Jira names it (`name`); everything else is said in words.
 * `problem`: the issue will be created without an assignee, which the dialog
 * counts and says before anything is sent. `check` undefined: still checking;
 * `scope` null: the target shown is still being typed.
 */
export type JiraAssigneeLine =
  | { name: string; problem: false }
  | { notice: Exclude<Notice, null>; problem: boolean };

export const assigneeLine = ({
  check,
  memberName,
  scope
}: {
  check: JiraAssigneeCheck | undefined;
  memberName: string;
  scope: JiraAssigneeScope | null;
}): JiraAssigneeLine => {
  // A target being typed is not one yet: there is nowhere to check.
  if (!scope) return { notice: { key: 'jira.batch.assignee.waitingTarget', params: { name: memberName } }, problem: false };
  if (!check) return { notice: { key: 'jira.batch.assignee.checking' }, problem: false };
  switch (check.status) {
    case 'assignable':
      return check.match === 'email' && check.email
        ? { notice: { key: 'jira.batch.assignee.byAddress', params: { user: check.displayName, email: check.email } }, problem: false }
        : { name: check.displayName, problem: false };
    case 'not_assignable': {
      const project = !scope ? '' : 'issueKey' in scope ? jiraProjectKeyOf(scope.issueKey) ?? scope.issueKey : scope.projectKey;
      return { notice: { key: 'jira.batch.assignee.notAssignable', params: { user: check.displayName, project } }, problem: true };
    }
    case 'not_found':
      return { notice: { key: 'jira.batch.assignee.notFound', params: { name: memberName, email: check.email } }, problem: true };
    case 'ambiguous':
      return { notice: { key: 'jira.batch.assignee.ambiguous', params: { name: memberName, email: check.email } }, problem: true };
    case 'no_account':
      return { notice: { key: 'jira.batch.previewAssigneeNone', params: { name: memberName } }, problem: true };
    default:
      return { notice: { key: 'jira.batch.assignee.unchecked', params: { name: memberName } }, problem: false };
  }
};

/** How many of `actions` a set of checks leaves without an assignee. */
export const assigneeProblemCount = (
  actions: Pick<ActionItem, 'assigneeId'>[],
  checks: Record<string, JiraAssigneeCheck> | null | undefined
): number => (checks
  ? actions.filter(action => typeof action.assigneeId === 'string' && isAssigneeProblem(checks[action.assigneeId])).length
  : 0);
