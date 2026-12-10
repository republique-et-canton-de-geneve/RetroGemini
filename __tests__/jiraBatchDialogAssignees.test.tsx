import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ActionItem, JiraAssigneeCheck, JiraTarget, RetroSession, Team } from '../types';
import { deferred, installJiraFetch, ok, refused, statusWith, type RouteAnswer } from './helpers/jiraClientFetch';

/**
 * The assignees of the issues an action creates, said before anything is
 * created (*Assignees*, docs/agents/jira.md): the batch dialog asks Jira about
 * each assignee where the issues go, says on each issue whom it will be
 * assigned to or why nobody, counts the issues left without one and ties that
 * count to Create, whose click waits for the check and stops on what it
 * finds. The one-click control of project mode asks first, and opens the
 * dialog instead of creating when Jira would leave the issue without its
 * assignee. Driven against the real `jiraService` and a fetch answering as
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
import JiraActionControl from '../components/jira/JiraActionControl';
import { jiraInFlight } from '../components/jira/jiraInFlight';
import { assigneeCheckKey } from '../components/jira/jiraAssignees';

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
const A4 = action('a4', 'Fix the flaky test', 'm1');

const sprint12 = {
  id: 'r1',
  teamId: 'team-1',
  name: 'Sprint 12',
  date: '2026-10-21',
  templateLanguage: 'en',
  actions: [A1, A2, A3, A4],
  tickets: [],
  groups: []
} as unknown as RetroSession;

const PROJECT: JiraTarget = { mode: 'project', projectKey: 'TEAM', issueTypeId: '10001', labels: [] };
const PARENT: JiraTarget = { mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: [] };

const TEAM = {
  id: 'team-1',
  name: 'Platform',
  members: [{ id: 'm1', name: 'Ann', email: 'ann@example.org' }, { id: 'm2', name: 'Ben' }],
  archivedMembers: [],
  retrospectives: [sprint12],
  healthChecks: [],
  globalActions: []
} as unknown as Team;

type Props = React.ComponentProps<typeof JiraBatchDialog>;
const props = (overrides: Partial<Props> = {}): Props => ({
  actions: [A1, A2],
  status: statusWith({ target: PROJECT }),
  teamId: 'team-1',
  sessionId: 'r1',
  kind: 'retro',
  team: TEAM,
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

const ALICE: JiraAssigneeCheck = { status: 'assignable', displayName: 'Alice Martin', match: 'link' };
const assigneesAnswer = (assignees: Record<string, JiraAssigneeCheck>): RouteAnswer => ok({ assignees });
const created = (body: Record<string, unknown>): RouteAnswer => ok({
  results: (body.actionIds as string[]).map((id, index) => ({ actionId: id, status: 'created', key: `TEAM-${index + 1}` })),
  remaining: []
});

const dialog = () => screen.getByRole('dialog', { name: 'Create the actions in Jira' });
const previewOf = (summary: string) => within(dialog()).getByText(summary).closest('li') as HTMLElement;
const assigneeOf = (summary: string) => {
  const term = within(previewOf(summary)).queryByText('Assignee in Jira');
  return term ? (term.nextElementSibling as HTMLElement) : null;
};
const createButton = (name: string | RegExp = /^Create \d+ issues?$/) => within(dialog()).getByRole('button', { name });
// The dialog's one live region: the check, the progress, the counts.
const statusRegion = () => within(dialog()).getByRole('status');

describe('the assignees of the issues, checked in Jira before anything is created', () => {
  beforeEach(() => {
    jiraInFlight.clear();
    mocks.dataService.applyJiraLinks = vi.fn();
    mocks.dataService.applyJiraParents = vi.fn();
  });

  afterEach(() => {
    jiraInFlight.clear();
    vi.restoreAllMocks();
  });

  describe('in the batch dialog', () => {
    it('asks once for each assignee on the roster, where the issues go', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => assigneesAnswer({ m1: ALICE, m2: ALICE })
      });
      const ghost = action('a5', 'Ask the ghost', 'gone');
      render(<JiraBatchDialog {...props({ actions: [A1, A2, A3, A4, ghost] })} />);
      await waitFor(() => expect(routes.callsTo('/jira/assignees')).toHaveLength(1));
      expect(routes.callsTo('/jira/assignees')[0].body).toMatchObject({ memberIds: ['m1', 'm2'], scope: { projectKey: 'TEAM' } });
      // Nobody to assign: an action without an assignee, or one the roster
      // no longer holds.
      expect(assigneeOf('Tidy the board')).toBeNull();
      expect(assigneeOf('Ask the ghost')).toBeNull();
    });

    it.each([
      ['a stored Jira user', ALICE, 'Alice Martin', false],
      [
        'the account with their address',
        { status: 'assignable', displayName: 'Alice Martin', match: 'email', email: 'ann@example.org' },
        'Alice Martin, found in Jira by the address ann@example.org',
        false
      ],
      [
        'an account Jira does not let be assigned issues there',
        { status: 'not_assignable', displayName: 'Alice Martin', match: 'link' },
        'Nobody: Jira does not let Alice Martin be assigned issues in TEAM',
        true
      ],
      [
        'no account with their address',
        { status: 'not_found', email: 'ann@example.org' },
        'Nobody: no Jira account has the address of Ann (ann@example.org)',
        true
      ],
      [
        'several accounts with their address',
        { status: 'ambiguous', email: 'ann@example.org', count: 2 },
        'Nobody: several Jira accounts have the address of Ann (ann@example.org)',
        true
      ],
      [
        'neither a Jira user nor an address',
        { status: 'no_account' },
        'Nobody: Ann has no Jira user in Settings → Jira, and no email address to find one',
        true
      ],
      [
        'an assignee Jira did not answer about',
        { status: 'unchecked' },
        'Ann: not checked, Jira did not answer. The issue is assigned once created if Jira accepts it.',
        false
      ]
    ] as [string, JiraAssigneeCheck, string, boolean][])('says whom the issue goes to for %s', async (_case, check, line, problem) => {
      installJiraFetch({ '/jira/issue-types': issueTypes, '/jira/assignees': () => assigneesAnswer({ m1: check }) });
      render(<JiraBatchDialog {...props({ actions: [A1] })} />);
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent(line));
      if (problem) {
        expect(within(dialog()).getByText('1 issue will be created without an assignee in Jira: its line “Assignee in Jira” says why.', { selector: 'p' })).toBeInTheDocument();
      } else {
        expect(within(dialog()).queryByText(/without an assignee in Jira/)).toBeNull();
      }
    });

    it('says it is checking until Jira answers', async () => {
      const answer = deferred<RouteAnswer>();
      installJiraFetch({ '/jira/issue-types': issueTypes, '/jira/assignees': () => answer.promise });
      render(<JiraBatchDialog {...props()} />);
      expect(assigneeOf('Speed up the build')).toHaveTextContent('Checking in Jira…');
      expect(assigneeOf('Write the runbook')).toHaveTextContent('Checking in Jira…');
      await act(async () => { answer.resolve(assigneesAnswer({ m1: ALICE, m2: { status: 'no_account' } })); });
      expect(assigneeOf('Speed up the build')).toHaveTextContent('Alice Martin');
      expect(assigneeOf('Write the runbook')).toHaveTextContent('Nobody: Ben has no Jira user');
    });

    it('counts the issues left without an assignee, says the count, and ties it to Create', async () => {
      installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => assigneesAnswer({ m1: { status: 'not_found', email: 'ann@example.org' }, m2: ALICE })
      });
      render(<JiraBatchDialog {...props({ actions: [A1, A2, A4] })} />);
      const count = '2 issues will be created without an assignee in Jira: their line “Assignee in Jira” says why.';
      await waitFor(() => expect(statusRegion()).toHaveTextContent(count));
      expect(within(dialog()).getByText(count, { selector: 'p' })).toBeVisible();
      expect(within(dialog()).getByText(
        'To assign them, choose each member’s Jira user in Settings → Jira, or assign the issues in Jira once created.'
      )).toBeVisible();
      expect(createButton('Create 3 issues')).toHaveAccessibleDescription(expect.stringContaining(count));
    });

    it('creates at once from a click once the check has answered, the problems on screen', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => assigneesAnswer({ m1: { status: 'no_account' }, m2: ALICE }),
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props()} />);
      await within(dialog()).findByText(/^1 issue will be created without an assignee/, { selector: 'p' });
      fireEvent.click(createButton('Create 2 issues'));
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
    });

    it('makes a click before the check answers wait for it, stop on a problem, and create on the next click', async () => {
      const answer = deferred<RouteAnswer>();
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => answer.promise,
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props()} />);
      fireEvent.click(createButton('Create 2 issues'));
      const waiting = createButton('Checking the assignees in Jira…');
      expect(waiting).toHaveAttribute('aria-disabled', 'true');
      expect(statusRegion()).toHaveTextContent('Checking the assignees in Jira…');
      // A second click while it waits sends nothing either.
      fireEvent.click(waiting);

      await act(async () => { answer.resolve(assigneesAnswer({ m1: { status: 'ambiguous', email: 'ann@example.org', count: 2 }, m2: ALICE })); });
      await waitFor(() => expect(createButton('Create 2 issues')).not.toHaveAttribute('aria-disabled'));
      expect(statusRegion()).toHaveTextContent('1 issue will be created without an assignee in Jira');
      expect(routes.callsTo('/jira/issues')).toHaveLength(0);

      fireEvent.click(createButton('Create 2 issues'));
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
      expect(routes.callsTo('/jira/assignees')).toHaveLength(1);
    });

    // Value: protects=while a click waits for the check, what decides the request (the target changed for this
    // creation, the parent and its choices, "Change the target") is off as while it sends, so Jira receives what
    // the click saw; fails_when=one of them stays live during the wait, where a change would not be sent;
    // why_new=the test above covers the waiting button and status only; seam=none; no_claim=what Jira does with
    // the request (route tests)
    it('keeps the target and the parent off while a click waits for the check, as while it sends', async () => {
      const answer = deferred<RouteAnswer>();
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => answer.promise,
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props({ actions: [A1], status: statusWith({ target: PARENT }) })} />);
      const change = within(dialog()).getByRole('button', { name: 'Change the target for this creation only' });
      fireEvent.click(change);
      expect(within(dialog()).getByLabelText('Labels')).toBeEnabled();
      expect(within(dialog()).getByLabelText('Parent issue (optional)')).toBeEnabled();

      fireEvent.click(createButton());
      expect(createButton('Checking the assignees in Jira…')).toHaveAttribute('aria-disabled', 'true');
      expect(change).toHaveAttribute('aria-disabled', 'true');
      expect(within(dialog()).getByLabelText('Labels')).toBeDisabled();
      expect(within(dialog()).getByLabelText('Parent issue (optional)')).toBeDisabled();
      // A click on it while it waits leaves the target as it was.
      fireEvent.click(change);
      expect(within(dialog()).getByLabelText('Labels')).toBeInTheDocument();

      // The check stops the click on a problem: everything is live again.
      await act(async () => { answer.resolve(assigneesAnswer({ m1: { status: 'no_account' } })); });
      await waitFor(() => expect(createButton()).not.toHaveAttribute('aria-disabled'));
      expect(routes.callsTo('/jira/issues')).toHaveLength(0);
      expect(change).not.toHaveAttribute('aria-disabled');
      expect(within(dialog()).getByLabelText('Labels')).toBeEnabled();
      expect(within(dialog()).getByLabelText('Parent issue (optional)')).toBeEnabled();
    });

    // Value: protects=a click that waited for the check and is then refused for the parent field moves the keyboard
    // to that field, as a click that did not wait does (JiraParentField: "moves the keyboard there"); fails_when=the
    // field is still off when the refusal focuses it, so the keyboard stays on Create and nothing says why;
    // why_new=the test above covers the lock during the wait, not what the refusal after it does; seam=none;
    // no_claim=what a screen reader announces (jsdom focus only)
    it('moves the keyboard to the parent field when a click that waited is refused for it', async () => {
      const answer = deferred<RouteAnswer>();
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        // The target's parent is checked at once; the key typed is asked about
        // after the pause, and that answer is held.
        '/jira/assignees': (body) => ((body.scope as { issueKey?: string }).issueKey === 'TEAM-42'
          ? answer.promise
          : assigneesAnswer({ m1: ALICE })),
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props({ actions: [A1], status: statusWith({ target: PARENT }) })} />);
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent('Alice Martin'));

      // A key typed, then Create at once, before its check: the click leaves
      // the field, which starts the parent's own check, and waits.
      const parent = within(dialog()).getByLabelText('Parent issue (optional)');
      fireEvent.change(parent, { target: { value: 'team-42' } });
      fireEvent.blur(parent);
      fireEvent.click(createButton());
      expect(createButton('Checking the assignees in Jira…')).toHaveAttribute('aria-disabled', 'true');
      expect(parent).toBeDisabled();

      // Everyone found: the click goes on to send, and stops on the parent the
      // click saw unchecked. The keyboard is on the field that says why.
      await act(async () => { answer.resolve(assigneesAnswer({ m1: ALICE })); });
      await waitFor(() => expect(parent).toHaveAttribute('aria-invalid', 'true'));
      expect(parent).toHaveAccessibleDescription(expect.stringContaining('Check the parent issue first: leave the field or press Enter.'));
      expect(parent).toBeEnabled();
      expect(parent).toHaveFocus();
      expect(routes.callsTo('/jira/issues')).toHaveLength(0);
    });

    it('creates from a click that waited for a check finding everyone', async () => {
      const answer = deferred<RouteAnswer>();
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => answer.promise,
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props()} />);
      fireEvent.click(createButton('Create 2 issues'));
      await act(async () => { answer.resolve(assigneesAnswer({ m1: ALICE, m2: ALICE })); });
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
    });

    it('lets the issues be created when the check fails, each assignee unchecked', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => refused(502, 'jira_unreachable'),
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props()} />);
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent('Ann: not checked, Jira did not answer.'));
      expect(assigneeOf('Write the runbook')).toHaveTextContent('Ben: not checked, Jira did not answer.');
      expect(within(dialog()).queryByText(/without an assignee in Jira/)).toBeNull();
      fireEvent.click(createButton('Create 2 issues'));
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
    });

    it('checks again under a parent issue named for this send', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': (body) => assigneesAnswer({
          m1: (body.scope as { issueKey?: string }).issueKey === 'OPS-5'
            ? { status: 'not_assignable', displayName: 'Alice Martin', match: 'link' }
            : ALICE
        })
      });
      render(<JiraBatchDialog {...props({ actions: [A1], status: statusWith({ target: PARENT }) })} />);
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent('Alice Martin'));
      expect(routes.callsTo('/jira/assignees')[0].body.scope).toEqual({ issueKey: 'TEAM-7' });

      fireEvent.change(within(dialog()).getByLabelText('Parent issue (optional)'), { target: { value: 'OPS-5' } });
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent(
        'Nobody: Jira does not let Alice Martin be assigned issues in OPS'
      ));
      expect(routes.callsTo('/jira/assignees')[1].body.scope).toEqual({ issueKey: 'OPS-5' });
    });

    it('drops an answer that came for a parent changed while Create waited', async () => {
      const first = deferred<RouteAnswer>();
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': (body) => ((body.scope as { issueKey?: string }).issueKey === 'TEAM-7'
          ? first.promise
          : assigneesAnswer({ m1: { status: 'not_assignable', displayName: 'Alice Martin', match: 'link' } })),
        '/jira/issues': created
      });
      render(<JiraBatchDialog {...props({ actions: [A1], status: statusWith({ target: PARENT }) })} />);
      fireEvent.click(createButton('Create 1 issue'));
      fireEvent.change(within(dialog()).getByLabelText('Parent issue (optional)'), { target: { value: 'OPS-5' } });
      // The answer for TEAM-7 finds nothing wrong, but no longer stands for
      // where the issue would go.
      await act(async () => { first.resolve(assigneesAnswer({ m1: ALICE })); });
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent('Nobody: Jira does not let Alice Martin'));
      expect(routes.callsTo('/jira/issues')).toHaveLength(0);
    });

    it('asks nothing when no action has an assignee on the roster', async () => {
      const routes = installJiraFetch({ '/jira/issue-types': issueTypes, '/jira/issues': created });
      render(<JiraBatchDialog {...props({ actions: [A3] })} />);
      fireEvent.click(createButton('Create 1 issue'));
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
      expect(routes.callsTo('/jira/assignees')).toHaveLength(0);
    });

    it('says a check it was handed without asking again', async () => {
      // On a fake clock run past the pause a check asked again waits for
      // (`RECHECK_DELAY_MS`): a short real wait would end before it.
      vi.useFakeTimers();
      let view: ReturnType<typeof render> | null = null;
      try {
        const routes = installJiraFetch({ '/jira/issue-types': issueTypes });
        view = render(<JiraBatchDialog {...props({
          actions: [A1],
          initialAssignees: {
            key: assigneeCheckKey('team-1', ['m1'], { projectKey: 'TEAM' }),
            answer: { checks: { m1: { status: 'not_found', email: 'ann@example.org' } }, error: null }
          }
        })} />);
        expect(assigneeOf('Speed up the build')).toHaveTextContent('Nobody: no Jira account has the address of Ann (ann@example.org)');
        await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
        expect(routes.callsTo('/jira/assignees')).toHaveLength(0);
      } finally {
        // docs/agents/testing.md: unmount, run the clock dry, then the real clock.
        view?.unmount();
        act(() => { vi.runOnlyPendingTimers(); });
        vi.useRealTimers();
      }
    });

    it('waits for a target being typed before checking where it goes', async () => {
      installJiraFetch({ '/jira/issue-types': issueTypes, '/jira/assignees': () => assigneesAnswer({ m1: ALICE }) });
      render(<JiraBatchDialog {...props({ actions: [A1] })} />);
      await waitFor(() => expect(assigneeOf('Speed up the build')).toHaveTextContent('Alice Martin'));
      fireEvent.click(within(dialog()).getByRole('button', { name: 'Change the target for this creation only' }));
      fireEvent.change(within(dialog()).getByLabelText('Project key'), { target: { value: '' } });
      expect(assigneeOf('Speed up the build')).toHaveTextContent('Ann: checked in Jira once the target is complete');
    });
  });

  describe('from the one-click control of project mode', () => {
    const renderControl = (assigneeId: string | null) => render(
      <JiraActionControl
        action={action('a1', 'Speed up the build', assigneeId)}
        status={statusWith({ target: PROJECT })}
        teamId="team-1"
        isFacilitator
        sessionId="r1"
        kind="retro"
        requestedBy="Ann"
        team={TEAM}
        session={sprint12}
      />
    );
    const oneClick = () => screen.getByRole('button', { name: 'Create in Jira, Speed up the build' });

    it('creates at once when Jira would assign the issue to the assignee', async () => {
      const routes = installJiraFetch({ '/jira/assignees': () => assigneesAnswer({ m1: ALICE }), '/jira/issues': created });
      renderControl('m1');
      fireEvent.click(oneClick());
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
      expect(routes.callsTo('/jira/assignees')[0].body).toMatchObject({ memberIds: ['m1'], scope: { projectKey: 'TEAM' } });
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('opens the dialog instead, saying why, when Jira would leave the issue without its assignee', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': issueTypes,
        '/jira/assignees': () => assigneesAnswer({ m1: { status: 'not_found', email: 'ann@example.org' } }),
        '/jira/issues': created
      });
      renderControl('m1');
      fireEvent.click(oneClick());
      await screen.findByRole('dialog', { name: 'Create the actions in Jira' });
      expect(assigneeOf('Speed up the build')).toHaveTextContent('Nobody: no Jira account has the address of Ann (ann@example.org)');
      expect(routes.callsTo('/jira/issues')).toHaveLength(0);
      // The dialog says the answer the click had: it does not ask again.
      expect(routes.callsTo('/jira/assignees')).toHaveLength(1);

      fireEvent.click(createButton('Create 1 issue'));
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
    });

    it('creates as before when the check cannot answer, or there is nobody to check', async () => {
      const routes = installJiraFetch({ '/jira/assignees': () => ({ networkError: true }), '/jira/issues': created });
      const { unmount } = renderControl('m1');
      fireEvent.click(oneClick());
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(1));
      expect(screen.queryByRole('dialog')).toBeNull();
      unmount();

      jiraInFlight.clear();
      renderControl(null);
      fireEvent.click(oneClick());
      await waitFor(() => expect(routes.callsTo('/jira/issues')).toHaveLength(2));
      expect(routes.callsTo('/jira/assignees')).toHaveLength(1);
    });
  });
});
