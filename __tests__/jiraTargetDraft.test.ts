import { describe, expect, it } from 'vitest';
import {
  DEFAULT_JIRA_LABELS,
  INVALID_JIRA_BOARD_ERROR,
  draftFromTarget,
  labelsFromText,
  sameJiraTarget,
  splitJiraLabels,
  targetFromDraft
} from '../components/jira/jiraTargetDraft';

/**
 * The target form keeps what the facilitator typed (a draft of strings) and
 * turns it into a `JiraTarget` only through the shared `validateJiraTarget`,
 * so the form never accepts a value the route then refuses (finding U-2).
 */

describe('draftFromTarget', () => {
  it('starts an empty form in project mode with the default label', () => {
    expect(draftFromTarget(null)).toEqual({
      mode: 'project',
      projectKey: '',
      parentKey: '',
      issueTypeId: '',
      parentIssueTypeId: '',
      labels: DEFAULT_JIRA_LABELS,
      boardId: '',
      board: null
    });
    expect(DEFAULT_JIRA_LABELS).toBe('retrospective');
  });

  it('fills the form from a stored target, labels separated by spaces', () => {
    expect(draftFromTarget({ mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: ['retro', 'q4'] }))
      .toEqual({ mode: 'parent', projectKey: '', parentKey: 'TEAM-7', issueTypeId: '10003', parentIssueTypeId: '', labels: 'retro q4', boardId: '', board: null });
  });

  it('keeps the session-parent mode and both of its types', () => {
    expect(draftFromTarget({ mode: 'sessionParent', projectKey: 'TEAM', parentIssueTypeId: '10001', issueTypeId: '10003', labels: ['retro'] }))
      .toEqual({ mode: 'sessionParent', projectKey: 'TEAM', parentKey: '', issueTypeId: '10003', parentIssueTypeId: '10001', labels: 'retro', boardId: '', board: null });
  });

  it('reads a mode it does not know as a project', () => {
    expect(draftFromTarget({ mode: 'epic' as never, projectKey: 'TEAM', issueTypeId: '10001', labels: [] }).mode).toBe('project');
  });
});

describe('labels', () => {
  it('accepts commas, spaces and both as separators', () => {
    expect(splitJiraLabels(' retro, q4  sprint-12,,')).toEqual(['retro', 'q4', 'sprint-12']);
    expect(splitJiraLabels('')).toEqual([]);
  });

  it('validates the list with the shared rule', () => {
    expect(labelsFromText('a, a b')).toEqual(['a', 'b']);
    expect(labelsFromText('x'.repeat(256))).toBeNull();
    expect(labelsFromText(Array.from({ length: 11 }, (_, i) => `l${i}`).join(' '))).toBeNull();
  });
});

describe('targetFromDraft', () => {
  it('builds a project target, trimming the keys', () => {
    expect(targetFromDraft({ mode: 'project', projectKey: ' TEAM ', parentKey: 'OLD-1', issueTypeId: '10001', parentIssueTypeId: '9', labels: 'retro', boardId: '', board: null }))
      .toEqual({ ok: true, target: { mode: 'project', projectKey: 'TEAM', issueTypeId: '10001', labels: ['retro'] } });
  });

  it('builds a parent target', () => {
    expect(targetFromDraft({ mode: 'parent', projectKey: '', parentKey: 'TEAM-7', issueTypeId: '10003', parentIssueTypeId: '9', labels: '', boardId: '', board: null }))
      .toEqual({ ok: true, target: { mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: [] } });
  });

  it('builds a session-parent target in the project, with the parent issue\'s type', () => {
    expect(targetFromDraft({ mode: 'sessionParent', projectKey: ' TEAM ', parentKey: 'OLD-1', issueTypeId: '10003', parentIssueTypeId: '10001', labels: 'retro', boardId: '', board: null }))
      .toEqual({ ok: true, target: { mode: 'sessionParent', projectKey: 'TEAM', parentIssueTypeId: '10001', issueTypeId: '10003', labels: ['retro'] } });
    // Without the parent issue's type, or with the same type twice: the route's refusal.
    expect(targetFromDraft({ mode: 'sessionParent', projectKey: 'TEAM', parentKey: '', issueTypeId: '10003', parentIssueTypeId: '', labels: '', boardId: '', board: null }))
      .toEqual({ ok: false, error: 'invalid_jira_target' });
    expect(targetFromDraft({ mode: 'sessionParent', projectKey: 'TEAM', parentKey: '', issueTypeId: '10003', parentIssueTypeId: '10003', labels: '', boardId: '', board: null }))
      .toEqual({ ok: false, error: 'invalid_jira_target' });
  });

  it('refuses what the route would refuse, with the route\'s code', () => {
    expect(targetFromDraft({ mode: 'project', projectKey: 'team', parentKey: '', issueTypeId: '10001', parentIssueTypeId: '', labels: '', boardId: '', board: null }))
      .toEqual({ ok: false, error: 'invalid_jira_target' });
    expect(targetFromDraft({ mode: 'project', projectKey: 'TEAM', parentKey: '', issueTypeId: '', parentIssueTypeId: '', labels: '', boardId: '', board: null }))
      .toEqual({ ok: false, error: 'invalid_jira_target' });
    expect(targetFromDraft({ mode: 'project', projectKey: 'TEAM', parentKey: '', issueTypeId: '1', parentIssueTypeId: '', labels: 'x'.repeat(256), boardId: '', board: null }))
      .toEqual({ ok: false, error: 'invalid_jira_labels' });
  });
});

describe('sameJiraTarget', () => {
  it('compares targets as the server stores them', () => {
    const stored = { mode: 'project' as const, projectKey: 'TEAM', issueTypeId: '1', labels: ['a', 'b'] };
    expect(sameJiraTarget(stored, { ...stored, parentKey: 'IGNORED-1' })).toBe(true);
    expect(sameJiraTarget(stored, { ...stored, labels: ['b', 'a'] })).toBe(false);
    expect(sameJiraTarget(stored, { ...stored, issueTypeId: '2' })).toBe(false);
    expect(sameJiraTarget(stored, null)).toBe(false);
  });

  it('tells two session-parent targets apart by the parent issue\'s type', () => {
    const stored = { mode: 'sessionParent' as const, projectKey: 'TEAM', parentIssueTypeId: '1', issueTypeId: '3', labels: [] };
    expect(sameJiraTarget(stored, { ...stored })).toBe(true);
    expect(sameJiraTarget(stored, { ...stored, parentIssueTypeId: '2' })).toBe(false);
    // The same project and type in project mode is another target.
    expect(sameJiraTarget(stored, { mode: 'project', projectKey: 'TEAM', issueTypeId: '3', labels: [] })).toBe(false);
  });
});

// The board is optional; once an id is typed, it is Jira's to say what the
// board is (its kind, its columns), so nothing is a target until it was read.
describe('the board in the draft', () => {
  const SCRUM = { id: '7', type: 'scrum' as const, name: 'PROJ Scrum board' };
  const KANBAN = { id: '8', type: 'kanban' as const, name: 'OPS board', column: { name: 'Ready', statusIds: ['10001'] } };
  const base = { mode: 'project' as const, projectKey: 'TEAM', parentKey: '', issueTypeId: '10001', parentIssueTypeId: '', labels: '' };
  const TARGET = { mode: 'project' as const, projectKey: 'TEAM', issueTypeId: '10001', labels: [] };

  it('fills the board from a stored target, and drops one it cannot read', () => {
    expect(draftFromTarget({ ...TARGET, board: KANBAN })).toMatchObject({ boardId: '8', board: KANBAN });
    expect(draftFromTarget({ ...TARGET, board: { id: '8', type: 'kanban' } as never })).toMatchObject({ boardId: '', board: null });
  });

  it('builds the target with the board read for the id typed', () => {
    expect(targetFromDraft({ ...base, boardId: ' 7 ', board: SCRUM })).toEqual({ ok: true, target: { ...TARGET, board: SCRUM } });
    expect(targetFromDraft({ ...base, boardId: '8', board: KANBAN })).toEqual({ ok: true, target: { ...TARGET, board: KANBAN } });
  });

  it('places nothing when no id is typed, whatever was read before', () => {
    expect(targetFromDraft({ ...base, boardId: '  ', board: SCRUM })).toEqual({ ok: true, target: TARGET });
  });

  it('refuses an id not read yet, a board read for another id, and a Kanban board without its column', () => {
    const refused = { ok: false, error: INVALID_JIRA_BOARD_ERROR };
    expect(targetFromDraft({ ...base, boardId: '7', board: null })).toEqual(refused);
    expect(targetFromDraft({ ...base, boardId: '9', board: SCRUM })).toEqual(refused);
    expect(targetFromDraft({ ...base, boardId: '8', board: { id: '8', type: 'kanban', name: 'OPS board' } })).toEqual(refused);
    expect(INVALID_JIRA_BOARD_ERROR).toBe('invalid_jira_board');
  });

  it('says the target’s own fields first', () => {
    expect(targetFromDraft({ ...base, projectKey: 'team', boardId: '7', board: null })).toEqual({ ok: false, error: 'invalid_jira_target' });
  });

  it('tells two targets apart by their board', () => {
    expect(sameJiraTarget({ ...TARGET, board: SCRUM }, { ...TARGET, board: { ...SCRUM } })).toBe(true);
    expect(sameJiraTarget({ ...TARGET, board: SCRUM }, TARGET)).toBe(false);
    expect(sameJiraTarget({ ...TARGET, board: KANBAN }, { ...TARGET, board: { ...KANBAN, column: { name: 'Ready', statusIds: ['3'] } } })).toBe(false);
  });
});
