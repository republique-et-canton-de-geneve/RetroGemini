import { afterEach, describe, expect, it, vi } from 'vitest';
import { installJiraFetch, ok, refused } from './helpers/jiraClientFetch';

/**
 * The client side of `/jira/board`, `/jira/users` and what `/jira/issues`
 * says followed each creation: every answer is read as data, so what a
 * screen shows or caches is only what it can say.
 */

const mocks = vi.hoisted(() => ({
  dataService: {
    getSessionToken: () => 'token-1',
    getAuthenticatedPassword: () => null,
    whenPersisted: async () => {},
    applyJiraLinks: vi.fn(),
    applyJiraParents: vi.fn(),
    applyJiraUsers: vi.fn()
  }
}));
vi.mock('../services/dataService', () => ({ dataService: mocks.dataService }));

import { jiraService } from '../services/jiraService';

describe('jiraService and the team\'s board', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads a Scrum board with the sprint an issue would go into now', async () => {
    const { calls } = installJiraFetch({
      '/jira/board': () => ok({ board: { id: '7', name: 'Team board', type: 'scrum', sprint: { name: 'Sprint 12', state: 'active', id: 41 } } })
    });
    await expect(jiraService.lookupBoard('team-1', '7')).resolves.toEqual({
      id: '7', name: 'Team board', type: 'scrum', sprint: { name: 'Sprint 12', state: 'active' }
    });
    expect(calls[0]).toMatchObject({ path: '/api/team/team-1/jira/board', body: { boardId: '7', sessionToken: 'token-1' } });
  });

  it('reads a sprint it cannot show as none', async () => {
    installJiraFetch({ '/jira/board': () => ok({ board: { id: '7', name: 'Team board', type: 'scrum', sprint: { name: 'Sprint 12', state: 'closed' } } }) });
    await expect(jiraService.lookupBoard('team-1', '7')).resolves.toMatchObject({ sprint: null });
  });

  it('keeps only the Kanban columns a target could store: a name and the statuses Jira maps to it', async () => {
    installJiraFetch({
      '/jira/board': () => ok({
        board: {
          id: '8',
          name: 'Flow',
          type: 'kanban',
          columns: [
            { name: 'Selected for Development', statusIds: ['10001'] },
            { name: 'Unmapped', statusIds: [] },
            { name: 'Odd', statusIds: ['ten'] },
            { name: '', statusIds: ['3'] },
            'Done'
          ]
        }
      })
    });
    await expect(jiraService.lookupBoard('team-1', '8')).resolves.toEqual({
      id: '8', name: 'Flow', type: 'kanban', columns: [{ name: 'Selected for Development', statusIds: ['10001'] }]
    });
  });

  it.each([
    ['no board', {}],
    ['a board without a name', { board: { id: '7', type: 'scrum', sprint: null } }],
    ['a board of another kind', { board: { id: '7', name: 'X', type: 'simple' } }],
    ['a Kanban board without columns', { board: { id: '8', name: 'Flow', type: 'kanban' } }],
    ['an id that is not one', { board: { id: '7a', name: 'X', type: 'scrum', sprint: null } }]
  ])('refuses an answer that is not a board (%s)', async (_label, answer) => {
    installJiraFetch({ '/jira/board': () => ok(answer) });
    await expect(jiraService.lookupBoard('team-1', '7')).rejects.toMatchObject({ code: 'unknown_error' });
  });

  it('rejects with the route\'s code', async () => {
    installJiraFetch({ '/jira/board': () => refused(404, 'jira_board_not_found') });
    await expect(jiraService.lookupBoard('team-1', '7')).rejects.toMatchObject({ code: 'jira_board_not_found' });
  });
});

describe('jiraService and the members\' Jira users', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mocks.dataService.applyJiraUsers.mockReset();
  });

  it('sends the login trimmed, and caches the whole map the route stored, junk dropped', async () => {
    const { calls } = installJiraFetch({
      '/jira/users': () => ok({
        jiraUsers: {
          m1: { name: 'alice', displayName: 'Alice Martin', emailAddress: 'alice@example.org' },
          m2: { accountId: '5b10ac8d82e05b22cc7d4ef5', displayName: 'Bob Keller' },
          m3: { displayName: 'No login' },
          ['__proto__']: { name: 'x', displayName: 'X' }
        }
      })
    });
    const users = await jiraService.setJiraUser('team-1', 'm1', '  alice  ');
    expect(calls[0]).toMatchObject({ path: '/api/team/team-1/jira/users', body: { memberId: 'm1', login: 'alice' } });
    expect(users).toEqual({
      m1: { name: 'alice', displayName: 'Alice Martin' },
      m2: { accountId: '5b10ac8d82e05b22cc7d4ef5', displayName: 'Bob Keller' }
    });
    expect(mocks.dataService.applyJiraUsers).toHaveBeenCalledWith('team-1', users);
  });

  it('removes with a null login, a blank one included', async () => {
    const { calls } = installJiraFetch({ '/jira/users': () => ok({ jiraUsers: {} }) });
    await jiraService.setJiraUser('team-1', 'm1', null);
    await jiraService.setJiraUser('team-1', 'm1', '   ');
    expect(calls.map(call => call.body.login)).toEqual([null, null]);
    expect(mocks.dataService.applyJiraUsers).toHaveBeenLastCalledWith('team-1', {});
  });

  it('caches nothing when the answer is not a map, or a refusal', async () => {
    installJiraFetch({ '/jira/users': () => ok({ jiraUsers: [] }) });
    await expect(jiraService.setJiraUser('team-1', 'm1', 'alice')).rejects.toMatchObject({ code: 'unknown_error' });
    installJiraFetch({ '/jira/users': () => refused(409, 'jira_user_ambiguous') });
    await expect(jiraService.setJiraUser('team-1', 'm1', 'al')).rejects.toMatchObject({ code: 'jira_user_ambiguous' });
    expect(mocks.dataService.applyJiraUsers).not.toHaveBeenCalled();
  });
});

describe('what followed each creation, as the client reads it', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the assignments and placements it can show, and drops the rest', async () => {
    installJiraFetch({
      '/jira/issues': () => ok({
        results: [
          {
            actionId: 'a1',
            status: 'created',
            key: 'TEAM-1',
            assignment: { status: 'assigned', displayName: 'Alice Martin', accountId: 'x' },
            placement: { status: 'placed', sprint: { name: 'Sprint 12', state: 'active', id: 41 } }
          },
          {
            actionId: 'a2',
            status: 'created',
            key: 'TEAM-2',
            assignment: { status: 'not_assigned', reason: 'refused', jiraMessages: ['No.', 7] },
            placement: { status: 'not_placed', reason: 'no_transition' }
          },
          {
            actionId: 'a3',
            status: 'created',
            key: 'TEAM-3',
            // A later release's words: not said rather than said wrong.
            assignment: { status: 'assigned' },
            placement: { status: 'not_placed', reason: 'cosmic_rays' }
          },
          { actionId: 'a4', status: 'created', key: 'TEAM-4', placement: { status: 'placed', column: 'Doing' } }
        ],
        remaining: [],
        parents: [
          { scope: 'retro:r1', status: 'created', key: 'TEAM-9', placement: { status: 'placed', sprint: { name: 'Sprint 13', state: 'future' } } },
          { scope: 'retro:r2', status: 'created', key: 'TEAM-8', placement: { status: 'placed' } }
        ]
      })
    });
    const outcome = await jiraService.createIssues('team-1', ['a1', 'a2', 'a3', 'a4'], {
      requestedBy: 'Alice',
      language: 'en'
    });
    expect(outcome.results).toEqual([
      {
        actionId: 'a1',
        status: 'created',
        key: 'TEAM-1',
        assignment: { status: 'assigned', displayName: 'Alice Martin' },
        placement: { status: 'placed', sprint: { name: 'Sprint 12', state: 'active' } }
      },
      {
        actionId: 'a2',
        status: 'created',
        key: 'TEAM-2',
        assignment: { status: 'not_assigned', reason: 'refused', jiraMessages: ['No.'] },
        placement: { status: 'not_placed', reason: 'no_transition' }
      },
      { actionId: 'a3', status: 'created', key: 'TEAM-3' },
      { actionId: 'a4', status: 'created', key: 'TEAM-4', placement: { status: 'placed', column: 'Doing' } }
    ]);
    expect(outcome.parents).toEqual([
      { scope: 'retro:r1', status: 'created', key: 'TEAM-9', placement: { status: 'placed', sprint: { name: 'Sprint 13', state: 'future' } } },
      { scope: 'retro:r2', status: 'created', key: 'TEAM-8' }
    ]);
  });
});
