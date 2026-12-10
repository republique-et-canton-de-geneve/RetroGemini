import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ActionItem, JiraBoard, JiraTarget, RetroSession, Team } from '../types';
import { installJiraFetch, ok, statusWith, type RouteAnswer } from './helpers/jiraClientFetch';

/**
 * The batch dialog with the team's board and its members' Jira users: where
 * each issue goes on the board, said under the target; whom each issue will
 * be assigned to, in the preview; and what followed each creation, in the
 * results. Driven against the real `jiraService` and a fetch answering as
 * the routes do.
 */

const mocks = vi.hoisted(() => ({
  dataService: {
    getSessionToken: () => 'token-1',
    getAuthenticatedPassword: () => null,
    whenPersisted: async () => {},
    applyJiraLinks: (() => {}) as (teamId: string, links: unknown[]) => void,
    applyJiraParents: (() => {}) as (teamId: string, entries: unknown[]) => void
  }
}));
vi.mock('../services/dataService', () => ({ dataService: mocks.dataService }));

import JiraBatchDialog from '../components/jira/JiraBatchDialog';
import { jiraInFlight } from '../components/jira/jiraInFlight';

const action = (id: string, text: string, assigneeId: string | null): ActionItem => ({
  id,
  text,
  assigneeId,
  done: false,
  type: 'new',
  proposalVotes: {}
});

const A1 = action('a1', 'Speed up the build', 'm1');
const A2 = action('a2', 'Write the runbook', 'm2');
const A3 = action('a3', 'Tidy the board', null);

const sprint12 = {
  id: 'r1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-10-21',
  templateLanguage: 'en',
  actions: [A1, A2, A3],
  tickets: [],
  groups: []
} as unknown as RetroSession;

const SCRUM: JiraBoard = { id: '7', type: 'scrum', name: 'Team board' };
const KANBAN: JiraBoard = { id: '8', type: 'kanban', name: 'Flow', column: { name: 'Selected for Development', statusIds: ['10001'] } };
const PROJECT: JiraTarget = { mode: 'project', projectKey: 'TEAM', issueTypeId: '10001', labels: [] };

const teamWith = (jiraUsers?: Record<string, unknown>) => ({
  id: 'team-1',
  name: 'Platform',
  members: [{ id: 'm1', name: 'Ann' }, { id: 'm2', name: 'Ben' }],
  archivedMembers: [],
  retrospectives: [sprint12],
  healthChecks: [],
  globalActions: [],
  ...(jiraUsers ? { jiraUsers } : {})
} as unknown as Team);

type Props = React.ComponentProps<typeof JiraBatchDialog>;
const props = (target: JiraTarget, overrides: Partial<Props> = {}): Props => ({
  actions: [A1, A2],
  status: statusWith({ target }),
  teamId: 'team-1',
  sessionId: 'r1',
  kind: 'retro',
  team: teamWith(),
  session: sprint12,
  requestedBy: 'Ann',
  onClose: vi.fn(),
  ...overrides
});

const TYPES = [
  { id: '10001', name: 'Task', subtask: false },
  { id: '10003', name: 'Sub-task', subtask: true }
];
const issueTypes = (body: Record<string, unknown>): RouteAnswer =>
  ok({ issueTypes: body.parentKey ? [TYPES[1]] : TYPES, projectKey: 'TEAM', subtasksIncluded: true });

const dialog = () => screen.getByRole('dialog', { name: 'Create the actions in Jira' });
const targetSection = () => within(dialog()).getByRole('region', { name: 'Where issues are created' });
const previewOf = (summary: string) => within(dialog()).getByText(summary).closest('li') as HTMLElement;

describe('JiraBatchDialog with the team\'s board and Jira users', () => {
  beforeEach(() => {
    jiraInFlight.clear();
    mocks.dataService.applyJiraLinks = vi.fn();
    mocks.dataService.applyJiraParents = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the board, under the target', () => {
    it.each([
      ['project', { ...PROJECT, board: SCRUM }, 'Board Team board: each issue goes into the active sprint, else the next one'],
      ['parent', { mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: [], board: SCRUM }, 'Board Team board: the sub-tasks go wherever their parent issue is'],
      [
        'sessionParent',
        { mode: 'sessionParent', projectKey: 'TEAM', parentIssueTypeId: '10001', issueTypeId: '10003', labels: [], board: SCRUM },
        'Board Team board: each parent issue created goes into the active sprint, else the next one, its sub-tasks with it'
      ],
      ['project', { ...PROJECT, board: KANBAN }, 'Board Flow: each action’s issue goes to the column Selected for Development']
    ] as [string, JiraTarget, string][])('says where each issue goes in %s mode', async (_mode, target, line) => {
      installJiraFetch({ '/jira/issue-types': issueTypes });
      render(<JiraBatchDialog {...props(target)} />);
      expect(within(targetSection()).getByText(line)).toBeInTheDocument();
    });

    it('names a board without a name by its id, and says nothing for a target without a board', () => {
      installJiraFetch({ '/jira/issue-types': issueTypes });
      const { unmount } = render(<JiraBatchDialog {...props({ ...PROJECT, board: { id: '7', type: 'scrum' } })} />);
      expect(within(targetSection()).getByText('Board 7: each issue goes into the active sprint, else the next one')).toBeInTheDocument();
      unmount();
      render(<JiraBatchDialog {...props(PROJECT)} />);
      expect(within(targetSection()).queryByText(/^Board /)).toBeNull();
    });

    it('keeps the board in a target named for one send under a parent issue', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/issues': () => ok({ results: [], remaining: [] })
      });
      const target: JiraTarget = { mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: [], board: KANBAN };
      render(<JiraBatchDialog {...props(target)} />);
      const input = within(dialog()).getByLabelText('Parent issue (optional)');
      fireEvent.change(input, { target: { value: 'TEAM-5' } });
      fireEvent.blur(input);
      await waitFor(() => expect(routes.callsTo('/jira/issue-types').some(call => call.body.parentKey === 'TEAM-5')).toBe(true));
      await within(dialog()).findByText(/TEAM-5 is in the project TEAM/);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create 2 issues' }));
      await within(dialog()).findByRole('button', { name: 'Close' });
      expect(routes.callsTo('/jira/issues')[0].body.target).toEqual({
        mode: 'parent', parentKey: 'TEAM-5', issueTypeId: '10003', labels: [], board: KANBAN
      });
    });
  });

  // Checked in Jira where the issues go (*Assignees*): the cases are in
  // jiraBatchDialogAssignees.test.tsx.
  describe('the assignee, in the preview', () => {
    it('names the Jira user each issue will be assigned to, and the member who has none', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => ok({ assignees: {
          m1: { status: 'assignable', displayName: 'Alice Martin', match: 'link' },
          m2: { status: 'no_account' }
        } })
      });
      render(<JiraBatchDialog {...props(PROJECT, {
        actions: [A1, A2, A3],
        team: teamWith({ m1: { name: 'alice', displayName: 'Alice Martin' } })
      })} />);
      const first = previewOf('Speed up the build');
      expect(within(first).getByText('Assignee in Jira')).toBeInTheDocument();
      expect(await within(first).findByText('Alice Martin')).toBeInTheDocument();
      expect(within(previewOf('Write the runbook')).getByText(
        'Nobody: Ben has no Jira user in Settings → Jira, and no email address to find one'
      )).toBeInTheDocument();
      // An action with nobody assigned: nothing to assign.
      expect(within(previewOf('Tidy the board')).queryByText('Assignee in Jira')).toBeNull();
      expect(routes.callsTo('/jira/assignees')[0].body).toMatchObject({ memberIds: ['m1', 'm2'], scope: { projectKey: 'TEAM' } });
    });

    it('looks for the assignees of a team that links nobody to Jira by their address', async () => {
      installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => ok({ assignees: {
          m1: { status: 'assignable', displayName: 'Ann Lee', match: 'email', email: 'ann@example.org' },
          m2: { status: 'not_found', email: 'ben@example.org' }
        } })
      });
      render(<JiraBatchDialog {...props(PROJECT)} />);
      expect(await within(previewOf('Speed up the build')).findByText(
        'Ann Lee, found in Jira by the address ann@example.org'
      )).toBeInTheDocument();
      expect(within(previewOf('Write the runbook')).getByText(
        'Nobody: no Jira account has the address of Ben (ben@example.org)'
      )).toBeInTheDocument();
    });
  });

  describe('what followed each creation, in the results', () => {
    it('says whom each issue was assigned to and where it went, and counts what was not done', async () => {
      installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/issues': () => ok({
          results: [
            {
              actionId: 'a1',
              status: 'created',
              key: 'TEAM-11',
              assignment: { status: 'assigned', displayName: 'Alice Martin' },
              placement: { status: 'placed', sprint: { name: 'Sprint 12', state: 'active' } }
            },
            {
              actionId: 'a2',
              status: 'created',
              key: 'TEAM-12',
              assignment: { status: 'not_assigned', reason: 'refused', jiraMessages: ['User \'ben\' cannot be assigned issues.'] },
              placement: { status: 'not_placed', reason: 'no_sprint' }
            }
          ],
          remaining: []
        })
      });
      render(<JiraBatchDialog {...props({ ...PROJECT, board: SCRUM }, { team: teamWith({ m1: { name: 'alice', displayName: 'Alice Martin' } }) })} />);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create 2 issues' }));
      await within(dialog()).findByRole('button', { name: 'Close' });

      const results = within(dialog()).getByRole('region', { name: 'Result' });
      const first = within(results).getByText('Speed up the build').closest('li') as HTMLElement;
      expect(within(first).getByText('Assigned to Alice Martin')).toBeInTheDocument();
      expect(within(first).getByText('In the sprint Sprint 12')).toBeInTheDocument();
      const second = within(results).getByText('Write the runbook').closest('li') as HTMLElement;
      expect(within(second).getByText('Not assigned: Jira refused it:')).toBeInTheDocument();
      expect(within(second).getByText('User \'ben\' cannot be assigned issues.')).toBeInTheDocument();
      expect(within(second).getByText('In the backlog: the board has no active or planned sprint.')).toBeInTheDocument();
      // Still created: a follow-up never moves an issue to another group.
      expect(within(results).getByText('2 issues created')).toBeInTheDocument();

      expect(within(dialog()).getByRole('status')).toHaveTextContent(
        '2 issues created. 1 issue not assigned in Jira. 1 issue not placed on the board.'
      );
    });

    it('says which sprint a created parent issue went into, and counts one left out', async () => {
      installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/issues': () => ok({
          results: [{ actionId: 'a1', status: 'created', key: 'TEAM-92', parentKey: 'TEAM-91' }],
          remaining: [],
          parents: [{ scope: 'retro:r1', status: 'created', key: 'TEAM-91', placement: { status: 'not_placed', reason: 'not_attempted' } }]
        })
      });
      const target: JiraTarget = { mode: 'sessionParent', projectKey: 'TEAM', parentIssueTypeId: '10001', issueTypeId: '10003', labels: [], board: SCRUM };
      render(<JiraBatchDialog {...props(target, { actions: [A1] })} />);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create 2 issues' }));
      await within(dialog()).findByRole('button', { name: 'Close' });
      expect(within(dialog()).getByText('Not placed on the board: there was no time left. Place it in Jira.')).toBeInTheDocument();
      expect(within(dialog()).getByRole('status')).toHaveTextContent('1 issue not placed on the board.');
    });

    it('says nothing more for an answer without follow-ups, as a pod of an earlier release gives', async () => {
      installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/issues': () => ok({ results: [{ actionId: 'a1', status: 'created', key: 'TEAM-11' }], remaining: [] })
      });
      render(<JiraBatchDialog {...props({ ...PROJECT, board: SCRUM }, { actions: [A1] })} />);
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Create 1 issue' }));
      await within(dialog()).findByRole('button', { name: 'Close' });
      expect(within(dialog()).queryByText(/^Assigned to|^In the sprint|^Not placed|^Not assigned/)).toBeNull();
      expect(within(dialog()).getByRole('status')).toHaveTextContent(/^1 issue created\.$/);
    });
  });
});
