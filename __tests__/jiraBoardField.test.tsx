import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { JiraTarget } from '../types';
import { deferred, installJiraFetch, ok, refused, type RouteAnswer } from './helpers/jiraClientFetch';
import { orphanLabels } from './helpers/formLabels';

/**
 * The team's board, at the end of the target form: read from Jira when its
 * id is left, so its kind and its columns are Jira's; a Scrum board says
 * which sprint an issue would go into, a Kanban board asks for its column.
 * The board belongs to the id it was read for, so a target cannot be built
 * from an id that was not read.
 */

vi.mock('../services/dataService', () => ({
  dataService: {
    getSessionToken: () => 'token-1',
    getAuthenticatedPassword: () => null
  }
}));

import JiraTargetFields from '../components/jira/JiraTargetFields';
import { draftFromTarget, targetFromDraft, type JiraTargetDraft } from '../components/jira/jiraTargetDraft';

const TYPES = [
  { id: '10001', name: 'Task', subtask: false },
  { id: '10003', name: 'Sub-task', subtask: true }
];
const PROJECT: JiraTarget = { mode: 'project', projectKey: 'TEAM', issueTypeId: '10001', labels: [] };

const SCRUM = (sprint: { name: string; state: 'active' | 'future' } | null) =>
  ok({ board: { id: '7', name: 'Team board', type: 'scrum', sprint } });
const KANBAN = ok({
  board: {
    id: '8',
    name: 'Flow',
    type: 'kanban',
    columns: [
      { name: 'Backlog', statusIds: ['10000'] },
      { name: 'Selected for Development', statusIds: ['10001'] },
      { name: 'In Progress', statusIds: ['3'] },
      // Jira maps no status to it: nothing can be moved there.
      { name: 'Unmapped', statusIds: [] },
      { name: 'Done', statusIds: ['10002'] }
    ]
  }
});

let latest: JiraTargetDraft;
const Harness: React.FC<{ initial: JiraTargetDraft }> = ({ initial }) => {
  const [draft, setDraft] = useState(initial);
  latest = draft;
  return (
    <JiraTargetFields
      teamId="team-1"
      value={draft}
      onChange={(next) => {
        latest = next;
        setDraft(next);
      }}
      idPrefix="target"
    />
  );
};

const describedBy = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map(id => document.getElementById(id)?.textContent ?? '')
    .join(' ');

const boardField = () => screen.getByLabelText('Board (optional)');
const typeBoard = (value: string) => {
  fireEvent.change(boardField(), { target: { value } });
  fireEvent.blur(boardField());
};

const install = (board: (body: Record<string, unknown>) => RouteAnswer | Promise<RouteAnswer>) => installJiraFetch({
  '/jira/issue-types': () => ok({ issueTypes: TYPES, projectKey: 'TEAM' }),
  '/jira/board': board
});

describe('the board field of the target form', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is optional: an empty field asks Jira nothing and leaves the target without a board', async () => {
    const routes = install(() => SCRUM(null));
    const { container } = render(<Harness initial={draftFromTarget(PROJECT)} />);
    expect(orphanLabels(container)).toEqual([]);
    expect(describedBy(boardField())).toContain('The number at the end of the board’s address in Jira');
    fireEvent.blur(boardField());
    expect(routes.callsTo('/jira/board')).toHaveLength(0);
    expect(targetFromDraft(latest)).toEqual({ ok: true, target: PROJECT });
  });

  it('says a malformed id beside the field and never sends it', () => {
    const routes = install(() => SCRUM(null));
    render(<Harness initial={draftFromTarget(PROJECT)} />);
    typeBoard('board 7');
    expect(boardField()).toHaveAttribute('aria-invalid', 'true');
    expect(describedBy(boardField())).toContain('Enter the board’s number, such as 42.');
    expect(routes.callsTo('/jira/board')).toHaveLength(0);
    expect(targetFromDraft(latest)).toEqual({ ok: false, error: 'invalid_jira_board' });
  });

  it.each([
    [{ name: 'Sprint 12', state: 'active' as const }, 'Scrum board Team board: each issue goes into the active sprint, Sprint 12.'],
    [{ name: 'Sprint 13', state: 'future' as const }, 'Scrum board Team board: no sprint is active, so each issue goes into the next one, Sprint 13.'],
    [null, 'Scrum board Team board: it has no active or planned sprint, so the issues stay in the backlog until one is planned.']
  ])('reads a Scrum board when the field is left and says where an issue would go (%j)', async (sprint, line) => {
    const routes = install(() => SCRUM(sprint));
    render(<Harness initial={draftFromTarget(PROJECT)} />);
    typeBoard(' 7 ');
    expect(describedBy(boardField())).toContain('Reading the board…');
    await waitFor(() => expect(describedBy(boardField())).toContain(line));
    expect(routes.callsTo('/jira/board')[0].body).toMatchObject({ boardId: '7' });
    expect(targetFromDraft(latest)).toEqual({ ok: true, target: { ...PROJECT, board: { id: '7', type: 'scrum', name: 'Team board' } } });
    // A Scrum board has no column to choose.
    expect(screen.queryByLabelText('Column')).toBeNull();
  });

  it('says that a sub-task goes wherever its parent is, in the sub-task modes', async () => {
    install(() => SCRUM({ name: 'Sprint 12', state: 'active' }));
    render(<Harness initial={draftFromTarget({ mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: [], board: { id: '7', type: 'scrum', name: 'Team board' } })} />);
    await waitFor(() => expect(describedBy(boardField())).toContain('on a Scrum board, RetroGemini moves nothing in this mode.'));
  });

  it('asks for the column of a Kanban board, among the columns Jira maps a status to', async () => {
    install(() => KANBAN);
    render(<Harness initial={draftFromTarget(PROJECT)} />);
    typeBoard('8');
    await waitFor(() => expect(describedBy(boardField())).toContain('Kanban board Flow: each issue goes to the column chosen below.'));
    const column = screen.getByLabelText('Column') as HTMLSelectElement;
    expect([...column.options].map(option => option.text)).toEqual(['Choose a column', 'Backlog', 'Selected for Development', 'In Progress', 'Done']);
    expect(describedBy(column)).toContain('RetroGemini moves each issue there through its workflow');
    // No column yet: the target cannot be built.
    expect(targetFromDraft(latest)).toEqual({ ok: false, error: 'invalid_jira_board' });

    fireEvent.change(column, { target: { value: 'Selected for Development' } });
    expect(targetFromDraft(latest)).toEqual({
      ok: true,
      target: { ...PROJECT, board: { id: '8', type: 'kanban', name: 'Flow', column: { name: 'Selected for Development', statusIds: ['10001'] } } }
    });
  });

  it('forgets the board as soon as the id changes: a Save straight after typing cannot store another board', async () => {
    install(() => SCRUM(null));
    render(<Harness initial={draftFromTarget({ ...PROJECT, board: { id: '7', type: 'scrum', name: 'Team board' } })} />);
    await waitFor(() => expect(describedBy(boardField())).toContain('Scrum board Team board'));
    fireEvent.change(boardField(), { target: { value: '9' } });
    expect(latest.board).toBeNull();
    expect(targetFromDraft(latest)).toEqual({ ok: false, error: 'invalid_jira_board' });
    expect(describedBy(boardField())).not.toContain('Team board');
    // Emptied: no board at all, which is a target of its own.
    fireEvent.change(boardField(), { target: { value: '' } });
    expect(targetFromDraft(latest)).toEqual({ ok: true, target: PROJECT });
  });

  it('says what Jira refused, and offers to read the board again', async () => {
    const answers: RouteAnswer[] = [refused(404, 'jira_board_not_found'), SCRUM({ name: 'Sprint 12', state: 'active' })];
    const routes = install(() => answers.shift() as RouteAnswer);
    render(<Harness initial={draftFromTarget(PROJECT)} />);
    typeBoard('7');
    await waitFor(() => expect(describedBy(boardField())).toContain('Jira found no board with this id'));
    expect(targetFromDraft(latest)).toEqual({ ok: false, error: 'invalid_jira_board' });

    fireEvent.click(screen.getByRole('button', { name: 'Read the board' }));
    expect(boardField()).toHaveFocus();
    await waitFor(() => expect(describedBy(boardField())).toContain('each issue goes into the active sprint, Sprint 12.'));
    expect(routes.callsTo('/jira/board')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Read the board' })).toBeNull();
  });

  it('never shows an answer about an id the facilitator has since changed', async () => {
    const first = deferred<RouteAnswer>();
    install((body) => (body.boardId === '7' ? first.promise : KANBAN));
    render(<Harness initial={draftFromTarget(PROJECT)} />);
    typeBoard('7');
    expect(describedBy(boardField())).toContain('Reading the board…');
    typeBoard('8');
    await waitFor(() => expect(describedBy(boardField())).toContain('Kanban board Flow'));
    first.resolve(SCRUM({ name: 'Sprint 12', state: 'active' }));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(describedBy(boardField())).toContain('Kanban board Flow');
    expect(latest.board).toMatchObject({ id: '8', type: 'kanban' });
  });

  it('reads a stored Kanban board when the form opens, and keeps its column with the statuses Jira maps to it now', async () => {
    const routes = install(() => KANBAN);
    render(<Harness initial={draftFromTarget({
      ...PROJECT,
      board: { id: '8', type: 'kanban', name: 'Flow', column: { name: 'Selected for Development', statusIds: ['10099'] } }
    })} />);
    expect(screen.getByLabelText('Column')).toHaveValue('Selected for Development');
    await waitFor(() => expect(routes.callsTo('/jira/board')).toHaveLength(1));
    await waitFor(() => expect(latest.board).toEqual({
      id: '8', type: 'kanban', name: 'Flow', column: { name: 'Selected for Development', statusIds: ['10001'] }
    }));
  });

  it('says when the board no longer has the stored column, and asks for another before the target can be saved', async () => {
    install(() => KANBAN);
    render(<Harness initial={draftFromTarget({
      ...PROJECT,
      board: { id: '8', type: 'kanban', name: 'Flow', column: { name: 'Ready', statusIds: ['10050'] } }
    })} />);
    // Until Jira answers, the stored column is shown as it was saved.
    expect(screen.getByLabelText('Column')).toHaveValue('Ready');
    await waitFor(() => expect(describedBy(boardField())).toContain(
      'Kanban board Flow: the column Ready is no longer on it. Choose the column each issue goes to.'
    ));
    const column = screen.getByLabelText('Column') as HTMLSelectElement;
    expect(column).toHaveValue('');
    expect([...column.options].map(option => option.text)).not.toContain('Ready');
    expect(targetFromDraft(latest)).toEqual({ ok: false, error: 'invalid_jira_board' });

    fireEvent.change(column, { target: { value: 'Done' } });
    expect(latest.board).toEqual({ id: '8', type: 'kanban', name: 'Flow', column: { name: 'Done', statusIds: ['10002'] } });
    expect(describedBy(boardField())).toContain('Kanban board Flow: each issue goes to the column chosen below.');
  });
});
