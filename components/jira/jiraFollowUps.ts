import type { JiraAssignment, JiraIssueResult, JiraParentResult, JiraPlacement } from '../../types';
import type { Notice } from '../../i18n/notice';

/**
 * What followed a creation, as the screens say it: whom the issue was
 * assigned to in Jira, and where it went on the team's board (`assignment`
 * and `placement` on a result, `jiraIssues.js` "After the creation").
 *
 * Neither can cost the issue, which exists whatever they say: a line is a
 * note beside its key, never a refusal of the action. Each one says in words
 * what was not done and what to do about it (`problem` only lets a screen
 * repeat it in amber); Jira's own words follow a refusal.
 */
export interface JiraFollowUpLine {
  notice: Exclude<Notice, null>;
  /** Jira's words, after the line: what it refused, as it wrote it. */
  messages: string[];
  /** Something was not done. Said by the line itself; a colour only repeats it. */
  problem: boolean;
}

const wordsOf = (messages: string[] | undefined): string[] =>
  (messages ?? []).filter((message): message is string => typeof message === 'string' && message.trim() !== '');

const line = (notice: Exclude<Notice, null>, problem: boolean, messages: string[] = []): JiraFollowUpLine =>
  ({ notice, messages, problem });

export const assignmentLine = (assignment: JiraAssignment | undefined): JiraFollowUpLine | null => {
  if (!assignment) return null;
  if (assignment.status === 'assigned') {
    return line({ key: 'jira.followUp.assigned', params: { name: assignment.displayName } }, false);
  }
  const messages = wordsOf(assignment.jiraMessages);
  switch (assignment.reason) {
    case 'refused':
      return messages.length > 0
        ? line({ key: 'jira.followUp.notAssignedRefused' }, true, messages)
        : line({ key: 'jira.followUp.notAssignedRefusedNoMessage' }, true);
    case 'failed':
      return line({ key: 'jira.followUp.notAssignedFailed' }, true);
    case 'no_jira_user':
      return line({ key: 'jira.followUp.notAssignedNoUser' }, true);
    case 'ambiguous_jira_user':
      return line({ key: 'jira.followUp.notAssignedAmbiguous' }, true);
    default:
      return line({ key: 'jira.followUp.notAssignedNotAttempted' }, true);
  }
};

export const placementLine = (placement: JiraPlacement | undefined): JiraFollowUpLine | null => {
  if (!placement) return null;
  if (placement.status === 'placed') {
    if (placement.sprint) return line({ key: 'jira.followUp.placedSprint', params: { sprint: placement.sprint.name } }, false);
    return placement.column ? line({ key: 'jira.followUp.placedColumn', params: { column: placement.column } }, false) : null;
  }
  const messages = wordsOf(placement.jiraMessages);
  switch (placement.reason) {
    case 'no_sprint':
      return line({ key: 'jira.followUp.noSprint' }, true);
    case 'no_transition':
      return line({ key: 'jira.followUp.noTransition' }, true);
    case 'refused':
      return messages.length > 0
        ? line({ key: 'jira.followUp.notPlacedRefused' }, true, messages)
        : line({ key: 'jira.followUp.notPlacedRefusedNoMessage' }, true);
    case 'failed':
      return line({ key: 'jira.followUp.notPlacedFailed' }, true);
    default:
      return line({ key: 'jira.followUp.notPlacedNotAttempted' }, true);
  }
};

/** The lines of one result, assignee first: none when nothing followed its creation. */
export const followUpLines = (result: Pick<JiraIssueResult, 'assignment' | 'placement'>): JiraFollowUpLine[] =>
  [assignmentLine(result.assignment), placementLine(result.placement)].filter((entry): entry is JiraFollowUpLine => entry !== null);

/**
 * How many issues of a batch were left unassigned, and how many off the
 * board: the actions' issues, and the parent issues the batch created (a
 * parent left out of the sprint keeps its sub-tasks out with it).
 */
export const followUpProblems = (
  results: Pick<JiraIssueResult, 'status' | 'assignment' | 'placement'>[],
  parents: Pick<JiraParentResult, 'status' | 'placement'>[] = []
) => ({
  notAssigned: results.filter(result => result.status === 'created' && result.assignment?.status === 'not_assigned').length,
  notPlaced: results.filter(result => result.status === 'created' && result.placement?.status === 'not_placed').length
    + parents.filter(parent => parent.status === 'created' && parent.placement?.status === 'not_placed').length
});
