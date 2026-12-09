import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { JiraUserLink, Team } from '../types';
import { deferred, installJiraFetch, ok, refused, statusWith, type RouteAnswer } from './helpers/jiraClientFetch';
import { orphanLabels } from './helpers/formLabels';
import LanguageProvider from '../i18n/LanguageProvider';

/**
 * Whom each member's issues are assigned to in Jira (`team.jiraUsers`), in the
 * Jira card of the settings: one row per member, found in Jira by the server
 * before anything is stored, and said in words on the row and in the card's
 * status line.
 */

const applyJiraUsers = vi.fn();
vi.mock('../services/dataService', () => ({
  dataService: {
    getSessionToken: () => 'token-1',
    getAuthenticatedPassword: () => null,
    applyJiraUsers: (...args: unknown[]) => applyJiraUsers(...args)
  }
}));

import JiraMemberUsers from '../components/jira/JiraMemberUsers';
import JiraTeamSettings from '../components/jira/JiraTeamSettings';

const ALICE: JiraUserLink = { name: 'alice', displayName: 'Alice Martin' };
const BOB_CLOUD: JiraUserLink = { accountId: '5b10ac8d82e05b22cc7d4ef5', displayName: 'Bob Keller' };

const teamWith = (jiraUsers?: Record<string, unknown>) => ({
  id: 'team-1',
  name: 'Alpha',
  members: [
    { id: 'm1', name: 'Ann', color: 'bg-indigo-500', role: 'participant' },
    { id: 'm2', name: 'Ben', color: 'bg-rose-500', role: 'participant' }
  ],
  retrospectives: [],
  healthChecks: [],
  globalActions: [],
  ...(jiraUsers ? { jiraUsers } : {})
}) as unknown as Team;

const rowOf = (memberName: string) => screen.getByText(memberName).closest('li') as HTMLElement;

describe('JiraMemberUsers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    applyJiraUsers.mockReset();
  });

  it('names each member\'s Jira user, by name and login on Data Center, by name alone on Cloud', () => {
    installJiraFetch({});
    render(<JiraMemberUsers team={teamWith({ m1: ALICE, m2: BOB_CLOUD })} />);
    expect(screen.getByRole('heading', { name: 'Assignees in Jira' })).toBeInTheDocument();
    expect(within(rowOf('Ann')).getByText('Alice Martin (alice)')).toBeInTheDocument();
    // A Cloud account id is not something a person reads.
    expect(within(rowOf('Ben')).getByText('Bob Keller')).toBeInTheDocument();
    expect(within(rowOf('Ben')).queryByText(/5b10ac8d/)).toBeNull();
    // Every button names its member after its visible text.
    expect(screen.getByRole('button', { name: 'Change, Jira user of Ann' })).toHaveTextContent('Change');
    expect(screen.getByRole('button', { name: 'Remove, Jira user of Ben' })).toHaveTextContent('Remove');
  });

  it('offers a field to a member without a Jira user, labelled by their name', () => {
    installJiraFetch({});
    render(<JiraMemberUsers team={teamWith({ m1: ALICE })} />);
    const field = screen.getByRole('textbox', { name: 'Jira user of Ben' });
    expect(field).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save, Jira user of Ben' })).toHaveTextContent('Save');
    expect(orphanLabels()).toEqual([]);
    // The name is the field's label: a click on it lands in the field.
    expect((within(rowOf('Ben')).getByText('Ben') as HTMLLabelElement).control).toBe(field);
  });

  it('shows nothing it cannot read: a junk entry reads as no Jira user', () => {
    installJiraFetch({});
    render(<JiraMemberUsers team={teamWith({ m1: { displayName: 'No login' }, m2: 'bob' })} />);
    expect(screen.getByRole('textbox', { name: 'Jira user of Ann' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Jira user of Ben' })).toBeInTheDocument();
    expect(screen.queryByText('No login')).toBeNull();
  });

  it('renders nothing for a team without members', () => {
    installJiraFetch({});
    const { container } = render(<JiraMemberUsers team={{ ...teamWith(), members: [] } as unknown as Team} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('saves the login typed, says whom Jira found and moves the keyboard to the row\'s Change', async () => {
    const { callsTo } = installJiraFetch({
      '/jira/users': () => ok({ jiraUsers: { m1: ALICE, m2: BOB_CLOUD } })
    });
    render(<JiraMemberUsers team={teamWith({ m2: BOB_CLOUD })} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Jira user of Ann' }), { target: { value: '  alice  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save, Jira user of Ann' }));

    expect(await screen.findByRole('status')).toHaveTextContent('The issues of Ann are now assigned to Alice Martin in Jira.');
    expect(callsTo('/jira/users')).toHaveLength(1);
    expect(callsTo('/jira/users')[0].body).toMatchObject({ memberId: 'm1', login: 'alice' });
    expect(within(rowOf('Ann')).getByText('Alice Martin (alice)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change, Jira user of Ann' })).toHaveFocus();
    // The team the screens hold learns it too, so the next dialog shows it.
    expect(applyJiraUsers).toHaveBeenCalledWith('team-1', { m1: ALICE, m2: BOB_CLOUD });
  });

  it('saves on Enter in the field', async () => {
    const { callsTo } = installJiraFetch({ '/jira/users': () => ok({ jiraUsers: { m1: ALICE } }) });
    render(<JiraMemberUsers team={teamWith()} />);
    const field = screen.getByRole('textbox', { name: 'Jira user of Ann' });
    fireEvent.change(field, { target: { value: 'alice' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(callsTo('/jira/users')).toHaveLength(1));
    expect(await screen.findByText('Alice Martin (alice)')).toBeInTheDocument();
  });

  it('says on the row when Jira finds nobody, or several people, and stores nothing', async () => {
    const answers: RouteAnswer[] = [refused(404, 'jira_user_not_found'), refused(409, 'jira_user_ambiguous')];
    installJiraFetch({ '/jira/users': () => answers.shift() as RouteAnswer });
    render(<JiraMemberUsers team={teamWith()} />);
    const field = screen.getByRole('textbox', { name: 'Jira user of Ann' });
    fireEvent.change(field, { target: { value: 'nobody' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save, Jira user of Ann' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Jira found no active user for this login.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby')).toBe(alert.id);
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(applyJiraUsers).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: 'al' } });
    // Typing again clears the row's error.
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save, Jira user of Ann' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Several Jira users match.');
  });

  it('asks for a login before it asks Jira', () => {
    const { callsTo } = installJiraFetch({ '/jira/users': () => ok({ jiraUsers: {} }) });
    render(<JiraMemberUsers team={teamWith()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Jira user of Ben' }), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save, Jira user of Ben' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a login, an email or a name first.');
    expect(screen.getByRole('textbox', { name: 'Jira user of Ben' })).toHaveFocus();
    expect(callsTo('/jira/users')).toHaveLength(0);
  });

  it('sends one request while one is on its way', async () => {
    const answer = deferred<RouteAnswer>();
    const { callsTo } = installJiraFetch({ '/jira/users': () => answer.promise });
    render(<JiraMemberUsers team={teamWith()} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Jira user of Ann' }), { target: { value: 'alice' } });
    const save = screen.getByRole('button', { name: 'Save, Jira user of Ann' });
    fireEvent.click(save);
    expect(save).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Looking for the user in Jira…');
    fireEvent.click(save);
    answer.resolve(ok({ jiraUsers: { m1: ALICE } }));
    expect(await screen.findByText('Alice Martin (alice)')).toBeInTheDocument();
    expect(callsTo('/jira/users')).toHaveLength(1);
  });

  it('removes a member\'s Jira user, says so and gives the keyboard their field', async () => {
    const { callsTo } = installJiraFetch({ '/jira/users': () => ok({ jiraUsers: { m2: BOB_CLOUD } }) });
    render(<JiraMemberUsers team={teamWith({ m1: ALICE, m2: BOB_CLOUD })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove, Jira user of Ann' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Ann has no Jira user anymore: their issues go to the Jira account with their email address, if there is one.'
    );
    expect(callsTo('/jira/users')[0].body).toMatchObject({ memberId: 'm1', login: null });
    expect(screen.getByRole('textbox', { name: 'Jira user of Ann' })).toHaveFocus();
    expect(within(rowOf('Ben')).getByText('Bob Keller')).toBeInTheDocument();
  });

  it('changes a user from a field that starts on the stored login, and Cancel puts the row back', async () => {
    installJiraFetch({});
    render(<JiraMemberUsers team={teamWith({ m1: ALICE })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change, Jira user of Ann' }));
    const field = screen.getByRole('textbox', { name: 'Jira user of Ann' });
    expect(field).toHaveValue('alice');
    expect(field).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel, Jira user of Ann' }));
    expect(screen.queryByRole('textbox', { name: 'Jira user of Ann' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Change, Jira user of Ann' })).toHaveFocus();
  });

  it('starts a Cloud user\'s field empty: an account id is not something to edit', () => {
    installJiraFetch({});
    render(<JiraMemberUsers team={teamWith({ m2: BOB_CLOUD })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change, Jira user of Ben' }));
    expect(screen.getByRole('textbox', { name: 'Jira user of Ben' })).toHaveValue('');
  });

  it('speaks French, with its typography', () => {
    installJiraFetch({});
    render(
      <LanguageProvider initialLanguage="fr">
        <JiraMemberUsers team={teamWith({ m1: ALICE })} />
      </LanguageProvider>
    );
    expect(screen.getByRole('heading', { name: 'Responsables dans Jira' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Modifier, utilisateur Jira de Ann' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Utilisateur Jira de Ben' })).toBeInTheDocument();
  });
});

describe('the Jira card of the settings', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const route = { '/jira/status': () => ok(statusWith()), '/jira/issue-types': () => ok({ issueTypes: [], projectKey: 'TEAM' }) };

  it('lists the members\' Jira users to the facilitator once the token works', async () => {
    installJiraFetch(route);
    render(<JiraTeamSettings team={teamWith({ m1: ALICE })} />);
    expect(await screen.findByRole('heading', { name: 'Assignees in Jira' })).toBeInTheDocument();
    expect(screen.getByText('Alice Martin (alice)')).toBeInTheDocument();
  });

  it('lists nothing to a member who is not the facilitator', async () => {
    const { callsTo } = installJiraFetch(route);
    render(<JiraTeamSettings team={teamWith({ m1: ALICE })} isFacilitatorView={false} />);
    await waitFor(() => expect(callsTo('/jira/status')).toHaveLength(1));
    await screen.findByRole('heading', { name: 'Jira' });
    expect(screen.queryByRole('heading', { name: 'Assignees in Jira' })).toBeNull();
  });

  it('lists nothing while the token does not work: the server could not look anybody up', async () => {
    const { callsTo } = installJiraFetch({
      ...route,
      '/jira/status': () => ok(statusWith({ token: { refusedAt: '2026-11-01T08:00:00.000Z' } }))
    });
    render(<JiraTeamSettings team={teamWith({ m1: ALICE })} />);
    await waitFor(() => expect(callsTo('/jira/status')).toHaveLength(1));
    await screen.findByRole('heading', { name: 'Jira' });
    expect(screen.queryByRole('heading', { name: 'Assignees in Jira' })).toBeNull();
  });
});
