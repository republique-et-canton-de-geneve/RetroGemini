import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ActionItem, JiraTarget } from '../types';
import {
  deferred,
  installJiraFetch,
  ok,
  refused,
  statusWith,
  type RouteAnswer
} from './helpers/jiraClientFetch';

/**
 * One action's Jira control (finding U-3): idle, sending, created, refused and
 * uncertain, driven against the real `jiraService` and a fetch that answers as
 * `/api/team/:teamId/jira/issues` does (contracts §3).
 *
 *  - Sending keeps the button focusable (`aria-disabled`, never `disabled`): a
 *    disabled button drops the keyboard on the page in the commit it turns off.
 *  - Created moves focus to the new link, since the button it replaces is gone,
 *    and says so in a status region that exists before anything changes.
 *  - Refused keeps the button and ties Jira's own words to it.
 *  - Uncertain never re-creates on its own: "Create anyway" asks first, then
 *    sends `force: true`.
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

import JiraActionControl from '../components/jira/JiraActionControl';
import { jiraInFlight } from '../components/jira/jiraInFlight';
import { jiraService } from '../services/jiraService';

const action = (overrides: Partial<ActionItem> = {}): ActionItem => ({
  id: 'a1',
  text: 'Speed up the build',
  assigneeId: null,
  done: false,
  type: 'new',
  proposalVotes: {},
  ...overrides
});

const issuesAnswer = (results: unknown[], extra: Record<string, unknown> = {}): RouteAnswer =>
  ok({ results, remaining: [], ...extra });

// The team the dialog of the sub-task modes previews from: retro-1 holds a1.
const TEAM = {
  name: 'Platform',
  retrospectives: [{ id: 'retro-1', name: 'Sprint 12', date: '2026-10-21', templateLanguage: 'en', actions: [action()] }],
  healthChecks: [],
  globalActions: []
};

const renderControl = (props: Partial<React.ComponentProps<typeof JiraActionControl>> = {}) =>
  render(
    <JiraActionControl
      action={action()}
      status={statusWith()}
      teamId="team-1"
      isFacilitator
      sessionId="retro-1"
      kind="retro"
      requestedBy="Ann"
      team={TEAM}
      {...props}
    />
  );

const createButton = () => screen.getByRole('button', { name: 'Create in Jira, Speed up the build' });

// Lets the promises a click started run: `createIssues` waits for the persist
// queue before it sends anything, so a check made in the same tick as the
// click would find no request whatever the control did.
const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

// A screen that reads the status again when the control asks, as the Review
// step and the Dashboard do through `useJiraStatus().refresh`.
const RefreshingScreen: React.FC<{ next: ReturnType<typeof statusWith> }> = ({ next }) => {
  const [status, setStatus] = useState(statusWith());
  return (
    <div>
      <JiraActionControl
        action={action()}
        status={status}
        teamId="team-1"
        isFacilitator
        kind="retro"
        requestedBy="Ann"
        team={TEAM}
        onStatusStale={() => setStatus(next)}
      />
      <button type="button">Elsewhere</button>
    </div>
  );
};

describe('JiraActionControl', () => {
  beforeEach(() => {
    jiraInFlight.clear();
    mocks.dataService.applyJiraLinks = vi.fn();
  });

  afterEach(() => {
    jiraInFlight.clear();
    vi.restoreAllMocks();
  });

  describe('what it offers', () => {
    it('offers a facilitator to create an open, unlinked action, named after it', () => {
      renderControl();
      const button = createButton();
      // The visible text first, then the action (WCAG 2.5.3).
      expect(button).toHaveTextContent('Create in Jira');
    });

    it('shows a participant only the link, never a button', () => {
      const { container, rerender } = renderControl({ isFacilitator: false });
      expect(container).toBeEmptyDOMElement();

      rerender(
        <JiraActionControl
          action={action({ jira: { key: 'TEAM-3', createdAt: 'x' } })}
          status={statusWith()}
          teamId="team-1"
          isFacilitator={false}
          kind="retro"
          requestedBy="Bob"
          team={TEAM}
        />
      );
      expect(screen.getByRole('link', { name: 'TEAM-3, open in Jira (new tab)' })).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('shows the link instead of a button once the action has its issue', () => {
      renderControl({ action: action({ jira: { key: 'TEAM-3', createdAt: 'x' } }) });
      expect(screen.getByRole('link', { name: /^TEAM-3/ })).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('offers nothing for a closed action or a proposal', () => {
      const { container } = renderControl({ action: action({ done: true }) });
      expect(container).toBeEmptyDOMElement();
      const { container: proposal } = renderControl({ action: action({ type: 'proposal' }) });
      expect(proposal).toBeEmptyDOMElement();
    });

    it('offers nothing while the token or the target is missing, or Jira is off', () => {
      const { container: noToken } = renderControl({ status: statusWith({ token: { configured: false, usable: false } }) });
      expect(noToken).toBeEmptyDOMElement();
      const { container: noTarget } = renderControl({ status: statusWith({ target: null }) });
      expect(noTarget).toBeEmptyDOMElement();
      const { container: off } = renderControl({ status: null });
      expect(off).toBeEmptyDOMElement();
    });
  });

  describe('sending', () => {
    it('stays focusable and named while sending, and ignores more clicks', async () => {
      const answer = deferred<RouteAnswer>();
      const routes = installJiraFetch({ '/jira/issues': () => answer.promise });
      renderControl();

      const button = createButton();
      fireEvent.click(button);

      const sending = await screen.findByRole('button', { name: 'Creating…, Speed up the build' });
      expect(sending).toBe(button);
      expect(sending).toHaveAttribute('aria-disabled', 'true');
      expect(sending).not.toBeDisabled();
      expect(sending).toHaveTextContent('Creating…');

      fireEvent.click(sending);
      fireEvent.click(sending);
      await act(async () => {
        answer.resolve(issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }]));
      });
      await screen.findByRole('link', { name: /^TEAM-12/ });
      expect(routes.callsTo('/jira/issues')).toHaveLength(1);
    });

    it('sends the one action with the session, the clicker and the interface language', async () => {
      const routes = installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }])
      });
      renderControl();
      fireEvent.click(createButton());
      await screen.findByRole('link', { name: /^TEAM-12/ });

      const [call] = routes.callsTo('/jira/issues');
      expect(call.url).toBe('/api/team/team-1/jira/issues');
      expect(call.body).toMatchObject({
        sessionToken: 'token-1',
        actionIds: ['a1'],
        sessionId: 'retro-1',
        requestedBy: 'Ann',
        language: 'en'
      });
      expect(call.body).not.toHaveProperty('force');
      // [R2] The target this screen shows, as the batch dialog sends it: a
      // screen whose status went stale while someone saved another target
      // still creates where it said it would.
      expect(call.body.target).toEqual(statusWith().target);
    });

    it('sends no session for a backlog action', async () => {
      const routes = installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }])
      });
      renderControl({ kind: 'backlog', sessionId: 'ignored' });
      fireEvent.click(createButton());
      await screen.findByRole('link', { name: /^TEAM-12/ });
      expect(routes.callsTo('/jira/issues')[0].body).not.toHaveProperty('sessionId');
    });

    it('shows the action as sending while a batch holds it, and sends nothing itself', async () => {
      const routes = installJiraFetch({});
      const createIssues = vi.spyOn(jiraService, 'createIssues');
      jiraInFlight.add(['a1']);
      renderControl();

      const button = screen.getByRole('button', { name: 'Creating…, Speed up the build' });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
      await flush();
      expect(createIssues).not.toHaveBeenCalled();
      expect(routes.calls).toHaveLength(0);
    });
  });

  describe('created', () => {
    it('moves focus to the new link and announces it through a region that was already there', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }])
      });
      const onCreated = vi.fn();
      renderControl({ onCreated });

      // Mounted empty with the control, so the announcement is a change.
      const region = screen.getByRole('status');
      expect(region).toHaveTextContent('');

      const button = createButton();
      button.focus();
      fireEvent.click(button);

      const link = await screen.findByRole('link', { name: 'TEAM-12, open in Jira (new tab)' });
      await waitFor(() => expect(link).toHaveFocus());
      expect(screen.getByRole('status')).toBe(region);
      expect(region).toHaveTextContent('TEAM-12 created');
      expect(onCreated).toHaveBeenCalledWith([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }]);
      expect(mocks.dataService.applyJiraLinks).toHaveBeenCalledWith('team-1', [
        { actionId: 'a1', jira: { key: 'TEAM-12', createdAt: expect.any(String) } }
      ]);
    });

    it('moves focus to the new link after a click that focused nothing', async () => {
      // A mouse click in Safari leaves the keyboard on the page, not on the button.
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }])
      });
      renderControl();
      expect(document.activeElement).toBe(document.body);
      fireEvent.click(createButton());

      await waitFor(() => expect(screen.getByRole('link', { name: /^TEAM-12/ })).toHaveFocus());
    });

    it('does not take the keyboard from someone who moved on while it was sending', async () => {
      const answer = deferred<RouteAnswer>();
      installJiraFetch({ '/jira/issues': () => answer.promise });
      render(
        <div>
          <JiraActionControl action={action()} status={statusWith()} teamId="team-1" isFacilitator kind="retro" requestedBy="Ann" team={TEAM} />
          <button type="button">Elsewhere</button>
        </div>
      );
      const button = createButton();
      button.focus();
      fireEvent.click(button);
      const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
      elsewhere.focus();

      await act(async () => {
        answer.resolve(issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }]));
      });
      await screen.findByRole('link', { name: /^TEAM-12/ });
      expect(elsewhere).toHaveFocus();
    });

    it('says beside the new link whom the issue was assigned to and where it went on the board', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{
          actionId: 'a1',
          status: 'created',
          key: 'TEAM-12',
          assignment: { status: 'assigned', displayName: 'Alice Martin' },
          placement: { status: 'not_placed', reason: 'no_transition' }
        }])
      });
      renderControl({ action: action({ assigneeId: 'm1' }) });
      fireEvent.click(createButton());
      await screen.findByRole('link', { name: /^TEAM-12/ });
      const region = screen.getByRole('status');
      // Shown, not only announced: the link says the creation, the notes the rest.
      expect(region).not.toHaveClass('sr-only');
      expect(within(region).getByText('Assigned to Alice Martin')).toBeInTheDocument();
      expect(within(region).getByText('Not moved to the column: its workflow does not lead there.')).toBeInTheDocument();
    });

    it('keeps the region hidden after a creation nothing followed', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }])
      });
      renderControl();
      fireEvent.click(createButton());
      await screen.findByRole('link', { name: /^TEAM-12/ });
      expect(screen.getByRole('status')).toHaveClass('sr-only');
    });

    it('shows the key of an action another window had already linked', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'already_linked', key: 'TEAM-4' }])
      });
      renderControl();
      fireEvent.click(createButton());
      await screen.findByRole('link', { name: /^TEAM-4/ });
      expect(screen.getByRole('status')).toHaveTextContent('Already in Jira as TEAM-4');
    });

    it('shows the key and warns when the link could not be saved here', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer(
          [{ actionId: 'a1', status: 'created_not_saved', key: 'TEAM-5' }],
          { stopped: 'link_not_saved' }
        )
      });
      renderControl();
      fireEvent.click(createButton());
      await screen.findByRole('link', { name: /^TEAM-5/ });
      expect(screen.getByText('TEAM-5 was created in Jira, but its link could not be saved here.')).toBeInTheDocument();
    });
  });

  describe('refused', () => {
    it('keeps the button and ties Jira\'s own words to it', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([
          { actionId: 'a1', status: 'refused', jiraMessages: ['Component/s is required.', 'Sprint: <b>closed</b>'] }
        ])
      });
      // Nothing changed on the action: the screen has nothing to refresh.
      const onCreated = vi.fn();
      renderControl({ onCreated });
      fireEvent.click(createButton());

      await waitFor(() => expect(createButton()).toHaveAttribute('aria-describedby'));
      const button = createButton();
      expect(button).not.toHaveAttribute('aria-disabled', 'true');
      const description = document.getElementById(button.getAttribute('aria-describedby') as string);
      expect(description).toHaveTextContent('Jira refused this issue:');
      expect(description).toHaveTextContent('Component/s is required.');
      // Raw: shown as Jira wrote it, as text.
      expect(description).toHaveTextContent('Sprint: <b>closed</b>');
      expect(screen.getByRole('status')).toHaveTextContent('Jira refused this issue:');
      expect(onCreated).not.toHaveBeenCalled();
    });

    // Plan decision J-5: a project whose create screen lacks the labels field
    // refuses every issue that sets them. Jira's sentence names the field, not
    // the fix, which is in the team's settings.
    it('says where to remove the labels when Jira refuses them', async () => {
      const message = "Field 'labels' cannot be set. It is not on the appropriate screen, or unknown.";
      installJiraFetch({
        '/jira/issues': () => issuesAnswer(
          [{ actionId: 'a1', status: 'refused', jiraMessages: [message], jiraFields: ['labels'] }],
          { stopped: 'jira_target_refused' }
        )
      });
      renderControl();
      fireEvent.click(createButton());

      await waitFor(() => expect(createButton()).toHaveAccessibleDescription(/Jira refused this issue:/));
      const description = createButton().getAttribute('aria-describedby') as string;
      expect(document.getElementById(description)).toHaveTextContent(message);
      expect(document.getElementById(description)).toHaveTextContent(
        'Jira does not accept labels for this project: remove them in Settings → Jira, then try again.'
      );
    });

    it('gives no labels hint when Jira refused another field', async () => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'refused', jiraMessages: ['Team is required.'], jiraFields: ['customfield_10100'] }])
      });
      renderControl();
      fireEvent.click(createButton());

      await waitFor(() => expect(createButton()).toHaveAccessibleDescription(/Team is required\./));
      expect(screen.getByRole('status')).not.toHaveTextContent('labels');
    });

    // The server answers `refused` with `reason: 'no_text'` for an action
    // whose summary comes out empty (its copy on the team record has no
    // text), and sends nothing to Jira. "Jira refused this issue." would send
    // the facilitator to Jira for a reason Jira never gave.
    it.each([
      ['no message at all', undefined],
      ['an empty list', []],
      ['only blank messages', ['', '   ']]
    ])('says the action has no text when the server refused it for that, with %s', async (_, jiraMessages) => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([
          { actionId: 'a1', status: 'refused', reason: 'no_text', ...(jiraMessages ? { jiraMessages } : {}) }
        ])
      });
      renderControl();
      fireEvent.click(createButton());

      const sentence = 'This action has no text, so it cannot be created in Jira.';
      await waitFor(() => expect(createButton()).toHaveAccessibleDescription(sentence));
      expect(screen.getByRole('status')).toHaveTextContent(sentence);
      expect(screen.getByRole('status')).not.toHaveTextContent('Jira refused');
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    // Jira refused with no words: a gateway's page, an empty `errors` object.
    // The action has text; saying it has none would be false.
    it.each([
      ['no message at all', undefined],
      ['an empty list', []],
      ['only blank messages', ['', '   ']]
    ])('says Jira refused it in a sentence of its own when Jira gave %s', async (_, jiraMessages) => {
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'refused', ...(jiraMessages ? { jiraMessages } : {}) }])
      });
      renderControl();
      fireEvent.click(createButton());

      await waitFor(() => expect(createButton()).toHaveAccessibleDescription('Jira refused this issue.'));
      expect(screen.getByRole('status')).toHaveTextContent('Jira refused this issue.');
      expect(screen.getByRole('status')).not.toHaveTextContent('no text');
      expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    });

    it('says why when the server skipped the action', async () => {
      installJiraFetch({ '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'in_progress' }]) });
      const onCreated = vi.fn();
      renderControl({ onCreated });
      fireEvent.click(createButton());
      expect(await screen.findByText('This issue is being created from another window right now.')).toBeInTheDocument();
      expect(createButton()).toBeInTheDocument();
      expect(onCreated).not.toHaveBeenCalled();
    });

    it('names a stop and asks the screen to read the status again when the token was refused', async () => {
      installJiraFetch({
        '/jira/issues': () => ok({ results: [], remaining: ['a1'], stopped: 'token_refused' })
      });
      const onStatusStale = vi.fn();
      renderControl({ onStatusStale });
      fireEvent.click(createButton());

      expect(await screen.findByText(/Jira refused the team’s token: replace it in Settings → Jira/)).toBeInTheDocument();
      expect(onStatusStale).toHaveBeenCalled();
    });

    it('translates a route\'s refusal and asks for the status again', async () => {
      installJiraFetch({ '/jira/issues': () => refused(409, 'jira_token_unusable') });
      const onStatusStale = vi.fn();
      renderControl({ onStatusStale });
      fireEvent.click(createButton());

      expect(await screen.findByText(/can no longer be used: enter it again in Settings → Jira/)).toBeInTheDocument();
      expect(onStatusStale).toHaveBeenCalled();
      expect(createButton()).toBeInTheDocument();
    });
  });

  describe('when the status read again turns creation off', () => {
    // The control asked the screen to read the status again; the answer says
    // the team cannot create any more. The button the keyboard is on must not
    // vanish in that commit, taking the keyboard to the page and the message
    // with it: it stays, unavailable and still explained, until the keyboard
    // leaves it (the rule JiraBatchButton follows for its dialog).
    it.each([
      [
        'a route refusal',
        refused(409, 'jira_token_unusable'),
        statusWith({ token: { usable: false } }),
        /can no longer be used: enter it again in Settings → Jira/
      ],
      [
        'a stop of the batch',
        ok({ results: [], remaining: ['a1'], stopped: 'token_refused' }),
        statusWith({ token: { refusedAt: '2026-10-20T09:00:00.000Z' } }),
        /Jira refused the team’s token: replace it in Settings → Jira/
      ]
    ] as [string, RouteAnswer, ReturnType<typeof statusWith>, RegExp][])(
      'keeps the button, the keyboard and the message after %s',
      async (_, answer, next, message) => {
        const routes = installJiraFetch({ '/jira/issues': () => answer });
        render(<RefreshingScreen next={next} />);
        const button = createButton();
        button.focus();
        fireEvent.click(button);

        await waitFor(() => expect(createButton()).toHaveAccessibleDescription(message));
        const kept = createButton();
        expect(kept).toBe(button);
        expect(kept).toHaveFocus();
        expect(kept).toHaveAttribute('aria-disabled', 'true');
        expect(kept).not.toBeDisabled();
        expect(screen.getByRole('status')).toHaveTextContent(message);

        // Unavailable means unavailable: another click sends nothing.
        fireEvent.click(kept);
        await flush();
        expect(routes.callsTo('/jira/issues')).toHaveLength(1);

        // Once the keyboard moves on, the control follows the status.
        act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());
        expect(screen.queryByRole('button', { name: /Speed up the build/ })).toBeNull();
      }
    );

    it('keeps the button the keyboard is on when the status turns creation off while it sends', async () => {
      const answer = deferred<RouteAnswer>();
      installJiraFetch({ '/jira/issues': () => answer.promise });
      const { rerender } = renderControl();
      const button = createButton();
      button.focus();
      fireEvent.click(button);
      await screen.findByRole('button', { name: 'Creating…, Speed up the build' });

      // A reconnect read the status meanwhile: the token went.
      rerender(
        <JiraActionControl
          action={action()}
          status={statusWith({ token: { configured: false, usable: false } })}
          teamId="team-1"
          isFacilitator
          sessionId="retro-1"
          kind="retro"
          requestedBy="Ann"
          team={TEAM}
        />
      );
      const sending = screen.getByRole('button', { name: 'Creating…, Speed up the build' });
      expect(sending).toBe(button);
      expect(sending).toHaveFocus();

      // The request ran anyway: its issue is shown, and the keyboard goes to it.
      await act(async () => {
        answer.resolve(issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-12' }]));
      });
      await waitFor(() => expect(screen.getByRole('link', { name: /^TEAM-12/ })).toHaveFocus());
    });

    it('keeps the button the keyboard is on when the facilitator role moves while it sends', async () => {
      const answer = deferred<RouteAnswer>();
      installJiraFetch({ '/jira/issues': () => answer.promise });
      const { rerender } = renderControl();
      const button = createButton();
      button.focus();
      fireEvent.click(button);
      await screen.findByRole('button', { name: 'Creating…, Speed up the build' });

      rerender(
        <JiraActionControl action={action()} status={statusWith()} teamId="team-1" isFacilitator={false} kind="retro" requestedBy="Ann" team={TEAM} />
      );
      expect(screen.getByRole('button', { name: 'Creating…, Speed up the build' })).toHaveFocus();

      // A refusal now leaves the button inert and explained, for as long as the keyboard stays.
      await act(async () => {
        answer.resolve(issuesAnswer([{ actionId: 'a1', status: 'refused', jiraMessages: ['Component/s is required.'] }]));
      });
      const kept = createButton();
      expect(kept).toHaveFocus();
      expect(kept).toHaveAttribute('aria-disabled', 'true');
      expect(kept).toHaveAccessibleDescription(/Component\/s is required\./);

      act(() => kept.blur());
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('lets the control go at once when the keyboard was not on it', async () => {
      installJiraFetch({ '/jira/issues': () => refused(409, 'jira_token_unusable') });
      render(<RefreshingScreen next={statusWith({ token: { usable: false } })} />);
      const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
      fireEvent.click(createButton());
      elsewhere.focus();

      await waitFor(() => expect(screen.queryByRole('button', { name: /Speed up the build/ })).toBeNull());
      expect(elsewhere).toHaveFocus();
    });
  });

  describe('in the sub-task modes', () => {
    const SESSION_TARGET: JiraTarget = { mode: 'sessionParent', projectKey: 'TEAM', parentIssueTypeId: '10001', issueTypeId: '10003', labels: [] };
    const PARENT_TARGET: JiraTarget = { mode: 'parent', parentKey: 'TEAM-7', issueTypeId: '10003', labels: [] };
    const types = () => ok({ issueTypes: [{ id: '10001', name: 'Task', subtask: false }, { id: '10003', name: 'Sub-task', subtask: true }], projectKey: 'TEAM', subtasksIncluded: true });
    const dialogButton = () => screen.getByRole('button', { name: 'Create in Jira…, Speed up the build' });

    it.each([['parent', PARENT_TARGET], ['sessionParent', SESSION_TARGET]] as const)(
      'opens the dialog with the one action in %s mode, so the parent issue can be named',
      (_mode, target) => {
        const routes = installJiraFetch({ '/jira/issue-types': types });
        renderControl({ status: statusWith({ target }) });

        const button = dialogButton();
        expect(button).toHaveAttribute('aria-haspopup', 'dialog');
        expect(button).toHaveTextContent('Create in Jira…');
        fireEvent.click(button);

        const dialog = screen.getByRole('dialog', { name: 'Create the actions in Jira' });
        const previews = within(within(dialog).getByRole('list', { name: 'What will be sent to Jira' })).getAllByRole('listitem');
        expect(previews).toHaveLength(1);
        expect(previews[0]).toHaveTextContent('Speed up the build');
        expect(within(dialog).getByLabelText('Parent issue (optional)')).toBeInTheDocument();
        expect(routes.callsTo('/jira/issues')).toHaveLength(0);
      }
    );

    it('creates from the dialog, then gives the keyboard to the new link on Close', async () => {
      const onCreated = vi.fn();
      const routes = installJiraFetch({
        '/jira/issue-types': types,
        '/jira/issues': () => issuesAnswer(
          [{ actionId: 'a1', status: 'created', key: 'TEAM-91', parentKey: 'TEAM-90' }],
          { parents: [{ scope: 'retro:retro-1', status: 'created', key: 'TEAM-90' }] }
        )
      });
      renderControl({ status: statusWith({ target: SESSION_TARGET }), onCreated });
      const button = dialogButton();
      button.focus();
      fireEvent.click(button);
      const dialog = screen.getByRole('dialog', { name: 'Create the actions in Jira' });

      // The action and its retrospective's new parent issue.
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create 2 issues' }));
      const close = await within(dialog).findByRole('button', { name: 'Close' });
      expect(routes.callsTo('/jira/issues')[0].body).toMatchObject({ actionIds: ['a1'], sessionId: 'retro-1', target: SESSION_TARGET });
      expect(onCreated).toHaveBeenCalledTimes(1);

      fireEvent.click(close);
      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => expect(screen.getByRole('link', { name: 'TEAM-91, open in Jira (new tab)' })).toHaveFocus());
    });

    it('gives the keyboard back to its button when the dialog is cancelled', async () => {
      installJiraFetch({ '/jira/issue-types': types });
      renderControl({ status: statusWith({ target: PARENT_TARGET }) });
      const button = dialogButton();
      button.focus();
      fireEvent.click(button);

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => expect(dialogButton()).toHaveFocus());
    });

    // The button that opened the dialog gives way to "Create anyway" when the
    // answer leaves the action in doubt, so the dialog cannot hand the keyboard
    // back to it: the control does (final review, WCAG 2.4.3).
    it.each([
      ['Jira marked the action', { '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'uncertain' }], { stopped: 'jira_unavailable' }) }],
      ['the answer was lost', {
        '/jira/issues': () => ({ status: 504, html: '<html>Gateway Timeout</html>' }),
        '/api/team/team-1': () => refused(500, 'failed_to_load')
      }]
    ] as const)('gives the keyboard to "Create anyway" on Close when %s', async (_case, routes) => {
      installJiraFetch({ '/jira/issue-types': types, ...routes });
      renderControl({ status: statusWith({ target: PARENT_TARGET }) });
      const button = dialogButton();
      button.focus();
      fireEvent.click(button);
      const dialog = screen.getByRole('dialog', { name: 'Create the actions in Jira' });

      fireEvent.click(within(dialog).getByRole('button', { name: 'Create 1 issue' }));
      const close = await within(dialog).findByRole('button', { name: 'Close' });
      fireEvent.click(close);

      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Create anyway, Speed up the build' })).toHaveFocus());
    });

    it('opens the dialog with force for "Create anyway"', async () => {
      const routes = installJiraFetch({
        '/jira/issue-types': types,
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-92', parentKey: 'TEAM-7' }])
      });
      renderControl({ status: statusWith({ target: PARENT_TARGET }), action: action({ jira: { uncertainSince: '2026-10-20T09:00:00.000Z' } }) });

      const anyway = screen.getByRole('button', { name: 'Create anyway, Speed up the build' });
      expect(anyway).toHaveAttribute('aria-haspopup', 'dialog');
      fireEvent.click(anyway);
      // No inline confirmation: the dialog asks.
      expect(screen.queryByRole('button', { name: 'Yes, create it, Speed up the build' })).toBeNull();
      const dialog = screen.getByRole('dialog', { name: 'Create the actions in Jira' });
      expect(within(dialog).getByText('This action may already be in Jira. Create another issue only if Jira has none for it.')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: 'Create anyway' }));
      await within(dialog).findByRole('button', { name: 'Close' });
      expect(routes.callsTo('/jira/issues')[0].body).toMatchObject({ actionIds: ['a1'], force: true, target: PARENT_TARGET });
    });

    // [R10] An action in doubt in session-parent mode is searched under its
    // session's parent issue when this screen knows it.
    it('searches an action in doubt under its session\'s parent issue', () => {
      installJiraFetch({});
      renderControl({
        status: statusWith({ target: SESSION_TARGET }),
        action: action({ jira: { uncertainSince: '2026-10-20T09:00:00.000Z' } }),
        team: { ...TEAM, jiraParents: { 'retro:retro-1': { key: 'OPS-5', createdAt: 'x' } } }
      });
      const check = screen.getByRole('link', { name: 'Check in Jira, Speed up the build (new tab)' });
      expect(decodeURIComponent(check.getAttribute('href') ?? '')).toContain('parent = "OPS-5" AND summary ~ "speed up the build"');
    });
  });

  // Nothing was sent for the action: its parent issue held it back. The safe
  // reading of these is never "may already be in Jira" — that would send the
  // facilitator to check Jira for an issue that was never asked for.
  describe('held back by its parent issue', () => {
    it.each([
      ['parent_uncertain', {}, 'Not sent: its parent issue may already be in Jira. Check it, then send again naming it as the parent, or create a new parent anyway.'],
      ['parent_in_progress', {}, 'Not sent: its parent issue is being created from another window. Try again in a moment.'],
      ['parent_refused', { jiraMessages: ['Epic Name is required.'] }, 'Not sent: Jira refused its parent issue:']
    ] as const)('says %s in its own words', async (status, extra, sentence) => {
      installJiraFetch({ '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status, ...extra }]) });
      renderControl();
      const button = createButton();
      fireEvent.click(button);

      expect(await screen.findByText(sentence)).toBeInTheDocument();
      expect(createButton()).toHaveAccessibleDescription(new RegExp(sentence.slice(0, 20)));
      expect(screen.queryByText('May already be in Jira')).toBeNull();
      expect(screen.queryByRole('button', { name: /Create anyway/ })).toBeNull();
      if (status === 'parent_refused') expect(screen.getByText('Epic Name is required.')).toBeInTheDocument();
    });

    it('adds where to remove the labels when Jira refused them on the parent issue', async () => {
      installJiraFetch({ '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'parent_refused', jiraMessages: ['Field labels cannot be set.'], jiraFields: ['labels'] }]) });
      renderControl();
      fireEvent.click(createButton());
      expect(await screen.findByText('Jira does not accept labels for this project: remove them in Settings → Jira, then try again.')).toBeInTheDocument();
    });
  });

  describe('uncertain', () => {
    it('never re-sends a request whose answer was lost, and marks the action as possibly created', async () => {
      const routes = installJiraFetch({
        '/jira/issues': () => ({ status: 504, html: '<html>Gateway Timeout</html>' })
      });
      // The action may have an issue now: the screen re-reads what landed.
      const onCreated = vi.fn();
      renderControl({ onCreated });
      const button = createButton();
      button.focus();
      fireEvent.click(button);

      expect(await screen.findByText('May already be in Jira')).toBeInTheDocument();
      expect(screen.getByText(/The answer from the server was lost/)).toBeInTheDocument();
      expect(routes.callsTo('/jira/issues')).toHaveLength(1);
      expect(onCreated).toHaveBeenCalledTimes(1);
      // The button it replaced is gone; the keyboard lands on what replaced it.
      await waitFor(() => expect(screen.getByRole('button', { name: 'Create anyway, Speed up the build' })).toHaveFocus());
      // The message is the description of the button that replaced it.
      expect(screen.getByRole('button', { name: 'Create anyway, Speed up the build' }))
        .toHaveAccessibleDescription(/The answer from the server was lost/);
    });

    it('never offers a plain creation again for an action the server marked as possibly created', async () => {
      // After a Jira 5xx the server marks the action and stops the batch.
      installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'uncertain' }], { stopped: 'jira_unavailable' })
      });
      const onCreated = vi.fn();
      renderControl({ onCreated });
      fireEvent.click(createButton());

      expect(await screen.findByText('May already be in Jira')).toBeInTheDocument();
      expect(screen.getByText('May already be in Jira: check it, then create anyway')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Create anyway, Speed up the build' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Create in Jira, Speed up the build' })).toBeNull();
      expect(onCreated).toHaveBeenCalledTimes(1);
    });

    it('offers a search of the target for an action stored as uncertain', () => {
      installJiraFetch({});
      renderControl({ action: action({ jira: { uncertainSince: '2026-10-20T09:00:00.000Z' } }) });

      expect(screen.getByText('May already be in Jira')).toBeInTheDocument();
      const check = screen.getByRole('link', { name: 'Check in Jira, Speed up the build (new tab)' });
      expect(check).toHaveAttribute('target', '_blank');
      expect(check).toHaveAttribute('rel', 'noopener noreferrer');
      expect(check.getAttribute('href')).toMatch(/^https:\/\/jira\.example\.org\/issues\/\?jql=/);
    });

    it('creates anyway only after a confirmation, with force', async () => {
      const routes = installJiraFetch({
        '/jira/issues': () => issuesAnswer([{ actionId: 'a1', status: 'created', key: 'TEAM-20' }])
      });
      renderControl({ action: action({ jira: { uncertainSince: '2026-10-20T09:00:00.000Z' } }) });

      const anyway = screen.getByRole('button', { name: 'Create anyway, Speed up the build' });
      anyway.focus();
      fireEvent.click(anyway);
      expect(routes.calls).toHaveLength(0);

      const confirm = screen.getByRole('button', { name: 'Yes, create it, Speed up the build' });
      await waitFor(() => expect(confirm).toHaveFocus());
      expect(confirm).toHaveAccessibleDescription(/Create another issue for this action\?/);

      // Cancel goes back to where it was, keyboard included.
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Create anyway, Speed up the build' })).toHaveFocus());
      expect(routes.calls).toHaveLength(0);

      fireEvent.click(screen.getByRole('button', { name: 'Create anyway, Speed up the build' }));
      fireEvent.click(screen.getByRole('button', { name: 'Yes, create it, Speed up the build' }));
      await screen.findByRole('link', { name: /^TEAM-20/ });
      expect(routes.callsTo('/jira/issues')[0].body).toMatchObject({ actionIds: ['a1'], force: true });
    });

    it('shows a participant the doubt, without the controls', () => {
      renderControl({
        isFacilitator: false,
        action: action({ jira: { uncertainSince: '2026-10-20T09:00:00.000Z' } })
      });
      expect(screen.getByText('May already be in Jira')).toBeInTheDocument();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
    });
  });
});
