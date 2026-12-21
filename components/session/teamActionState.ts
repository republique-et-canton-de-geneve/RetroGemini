import type { ActionItem, HealthCheckSession, JiraLink, RetroSession } from '../../types';
import { recordStateIsNewer, stampActionStateChanges } from '../../utils/actionState.js';
import { withJiraLinkFrom } from '../jira/jiraLinkMerge';

/**
 * What the team record says about an action, which a session's copy defers
 * to when the two are reconciled on opening a session (Session.tsx), unless
 * the session's copy is the newer (utils/actionState.js → `stateChangedAt`):
 * the browser's cache of the record is refreshed only on entering the
 * Dashboard, and imposed whatever its age it undid an assignment or a close
 * made since in the session. The Jira link is the exception: the server
 * patches the live session row with it, a participant's cache never learns
 * it, and the browser that clicked learns it before the row is patched, so
 * neither copy may erase a link the other knows (finding A-5,
 * jira/jiraLinkMerge.ts).
 */
export type TeamActionState = {
  done: boolean;
  assigneeId: string | null;
  text: string;
  jira?: JiraLink;
  stateChangedAt?: string;
};

export const teamActionState = (action: ActionItem): TeamActionState => ({
  done: action.done,
  assigneeId: action.assigneeId,
  text: action.text,
  jira: action.jira,
  stateChangedAt: action.stateChangedAt
});

export const applyTeamActionState = (action: ActionItem, state: TeamActionState): ActionItem =>
  withJiraLinkFrom(
    recordStateIsNewer(action, state)
      ? { ...action, done: state.done, assigneeId: state.assigneeId, text: state.text, stateChangedAt: state.stateChangedAt }
      : action,
    state.jira
  );

type ActionLists = Partial<Pick<RetroSession, 'actions' | 'openActionsSnapshot' | 'historyActionsSnapshot'>>
  | Partial<Pick<HealthCheckSession, 'actions'>>;

// An action new to the session's own list is created by the write; one new to
// a snapshot is a copy of the team's, built from the cache, whose state the
// write did not change (utils/actionState.js → `additions`).
const STAMPED_LISTS = [
  { list: 'actions', additions: true },
  { list: 'openActionsSnapshot', additions: false },
  { list: 'historyActionsSnapshot', additions: false }
] as const;

/**
 * Stamps, in `after`, each action whose state this write changed from
 * `before`: the session's own actions and its snapshots of the team's
 * (never `closedActionsSnapshot`, which only the facilitator writes). Both
 * session screens call it on every write, before it goes out.
 */
export const stampSessionActionChanges = (before: ActionLists, after: ActionLists, now = new Date().toISOString()): void => {
  const from = before as Record<string, unknown>;
  const to = after as Record<string, unknown>;
  for (const { list, additions } of STAMPED_LISTS) {
    if (Array.isArray(to[list])) to[list] = stampActionStateChanges(from[list], to[list] as ActionItem[], now, { additions });
  }
};
