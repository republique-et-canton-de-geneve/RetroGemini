import type { JiraBoard, JiraTarget } from '../../types';
import { normalizeJiraBoard, normalizeJiraLabels, validateJiraTarget } from '../../utils/jira.js';

/**
 * The target form's state: what the facilitator typed, as strings, so a key
 * half-typed or a labels field mid-edit can be held without being a target
 * yet. It becomes a `JiraTarget` only through `validateJiraTarget`, the rule
 * `/jira/target` and `/jira/issues` apply (finding U-2), so the form never
 * accepts what the route then refuses.
 *
 * Both keys are kept while the mode changes, so switching modes back and forth
 * does not lose what was typed; the target built from the draft carries only
 * the key of its mode. `project` and `sessionParent` share the project key.
 *
 * The board is optional, and kept with the id typed: `board` is the board
 * read from Jira for that id (or the stored one), with the column chosen on a
 * Kanban board. A board id typed and not read yet, or a Kanban board without
 * its column, is not a target (`INVALID_JIRA_BOARD_ERROR`): its kind and its
 * columns are Jira's to say.
 */
export interface JiraTargetDraft {
  mode: 'project' | 'parent' | 'sessionParent';
  projectKey: string;
  parentKey: string;
  /** The type of each action's issue: a sub-task type in `parent` and `sessionParent` modes. */
  issueTypeId: string;
  /** `sessionParent` only: the standard type of the issue created per retrospective or health check. */
  parentIssueTypeId: string;
  /** As typed: labels separated by spaces or commas. */
  labels: string;
  /** As typed: the board's id, or nothing for no board. */
  boardId: string;
  /** The board read for `boardId` (or stored), as the target would store it; `null` until read. */
  board: JiraBoard | null;
}

/** A board id typed but not read from Jira, or a Kanban board without its column: said on the form. */
export const INVALID_JIRA_BOARD_ERROR = 'invalid_jira_board';

/** The labels a new target starts with (spec §2: default `retrospective`). */
export const DEFAULT_JIRA_LABELS = 'retrospective';

export const draftFromTarget = (target: JiraTarget | null | undefined): JiraTargetDraft => {
  if (!target) {
    return { mode: 'project', projectKey: '', parentKey: '', issueTypeId: '', parentIssueTypeId: '', labels: DEFAULT_JIRA_LABELS, boardId: '', board: null };
  }
  const board = normalizeJiraBoard(target.board) as JiraBoard | null;
  return {
    // A mode this release does not know reads as a project, as before.
    mode: target.mode === 'parent' || target.mode === 'sessionParent' ? target.mode : 'project',
    projectKey: target.projectKey ?? '',
    parentKey: target.parentKey ?? '',
    issueTypeId: target.issueTypeId ?? '',
    parentIssueTypeId: target.parentIssueTypeId ?? '',
    labels: Array.isArray(target.labels) ? target.labels.join(' ') : '',
    boardId: board?.id ?? '',
    board
  };
};

/** The labels typed, split on spaces and commas; empty pieces dropped. */
export const splitJiraLabels = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);

/** The labels typed, as the shared rule accepts them, or `null` when it does not. */
export const labelsFromText = (text: string): string[] | null => normalizeJiraLabels(splitJiraLabels(text));

export type JiraTargetFromDraft =
  | { ok: true; target: JiraTarget }
  | { ok: false; error: 'invalid_jira_target' | 'invalid_jira_labels' | typeof INVALID_JIRA_BOARD_ERROR };

/** The board the draft places issues on: `null` for none, `undefined` when it is typed and not ready. */
export const boardFromDraft = (draft: JiraTargetDraft): JiraBoard | null | undefined => {
  const boardId = draft.boardId.trim();
  if (boardId === '') return null;
  const board = normalizeJiraBoard(draft.board) as JiraBoard | null;
  return board && board.id === boardId ? board : undefined;
};

export const targetFromDraft = (draft: JiraTargetDraft): JiraTargetFromDraft => {
  const key = draft.mode === 'parent' ? { parentKey: draft.parentKey.trim() } : { projectKey: draft.projectKey.trim() };
  const built = validateJiraTarget({
    mode: draft.mode,
    ...key,
    ...(draft.mode === 'sessionParent' ? { parentIssueTypeId: draft.parentIssueTypeId } : {}),
    issueTypeId: draft.issueTypeId,
    labels: splitJiraLabels(draft.labels)
  }) as JiraTargetFromDraft;
  // The target's own fields are said first, as the route says them.
  if (!built.ok) return built;
  const board = boardFromDraft(draft);
  if (board === undefined) return { ok: false, error: INVALID_JIRA_BOARD_ERROR };
  return board ? { ok: true, target: { ...built.target, board } } : built;
};

/**
 * Whether two targets are the same once validated as the server stores them:
 * the key of the other mode is ignored (and so is the parent issue's type
 * outside `sessionParent`), labels compare in order, and so do boards.
 */
export const sameJiraTarget = (a: JiraTarget | null | undefined, b: JiraTarget | null | undefined): boolean => {
  const left = validateJiraTarget(a);
  const right = validateJiraTarget(b);
  if (!left.ok || !right.ok) return false;
  const { target: x } = left;
  const { target: y } = right;
  return x.mode === y.mode
    && x.projectKey === y.projectKey
    && x.parentKey === y.parentKey
    && x.parentIssueTypeId === y.parentIssueTypeId
    && x.issueTypeId === y.issueTypeId
    && x.labels.length === y.labels.length
    && x.labels.every((label, index) => label === y.labels[index])
    && JSON.stringify(x.board ?? null) === JSON.stringify(y.board ?? null);
};
