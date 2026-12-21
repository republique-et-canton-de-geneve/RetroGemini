import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TeamLogin from '../components/TeamLogin';
import Dashboard from '../components/Dashboard';
import type { Team, TeamSummary, User } from '../types';

/**
 * The login screen and the dashboard draw the info banner every visitor reads
 * (`/api/info-message`). Each put the answer's `infoMessage` into its state as
 * it came, and drew it as a React child: the route serves text, but an answer
 * of another shape (a pod older than the route's rule, a gateway's own JSON)
 * made an object a child, and React stopped the screen, the login screen for
 * every visitor. They read it with the route's own rule now
 * (`infoMessageOfAnswer`, utils/infoMessage.js).
 */

vi.mock('../services/dataService', async () => {
  const actual = await vi.importActual<typeof import('../services/dataService')>('../services/dataService');
  return {
    TEAM_DELETE_FAILED: actual.TEAM_DELETE_FAILED,
    dataService: {
      listTeams: vi.fn(),
      getHealthCheckTemplates: vi.fn(() => []),
      getAuthenticatedPassword: vi.fn(() => 'pw'),
      getSessionToken: vi.fn(() => 'token')
    }
  };
});

let infoAnswer: unknown;

beforeEach(async () => {
  localStorage.clear();
  const { dataService } = await import('../services/dataService');
  const teams: TeamSummary[] = [{ id: 'team-1', name: 'Produit', memberCount: 1, lastConnectionDate: new Date().toISOString() }];
  vi.mocked(dataService.listTeams).mockResolvedValue(teams);
  global.fetch = vi.fn(async (url: unknown) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).endsWith('/api/info-message') ? infoAnswer : {})
  })) as unknown as typeof fetch;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const facilitator: User = { id: 'fac-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const team: Team = {
  id: 'team-1',
  name: 'Produit',
  passwordHash: 'hash',
  members: [facilitator],
  customTemplates: [],
  retrospectives: [],
  globalActions: []
};

const renderDashboard = () =>
  render(
    <Dashboard
      team={team}
      currentUser={facilitator}
      onOpenSession={vi.fn()}
      onOpenHealthCheck={vi.fn()}
      onRefresh={vi.fn()}
    />
  );

const infoRequests = () => vi.mocked(global.fetch).mock.calls.filter(([url]) => String(url).endsWith('/api/info-message'));

describe('the info banner on the login screen and the dashboard', () => {
  it('is drawn as it was served', async () => {
    infoAnswer = { infoMessage: 'Maintenance on Sunday, 2-4 AM.' };
    const login = render(<TeamLogin onLogin={vi.fn()} />);
    expect(await screen.findByText('Maintenance on Sunday, 2-4 AM.')).toBeInTheDocument();
    login.unmount();

    renderDashboard();
    expect(await screen.findByText('Maintenance on Sunday, 2-4 AM.')).toBeInTheDocument();
  });

  it.each([
    ['an object', { infoMessage: { text: 'Maintenance' } }],
    ['a list', { infoMessage: ['Maintenance', ' on Sunday'] }],
    ['a number', { infoMessage: 42 }]
  ])('is left out, and the login screen keeps working, when the answer holds %s', async (_label, answer) => {
    infoAnswer = answer;
    render(<TeamLogin onLogin={vi.fn()} />);
    await waitFor(() => expect(infoRequests()).toHaveLength(1));

    expect(await screen.findByText('Produit')).toBeInTheDocument();
    expect(screen.queryByText(/Maintenance/)).toBeNull();
    expect(screen.queryByText('42')).toBeNull();
  });

  it('is left out, and the dashboard keeps working, when the answer holds an object', async () => {
    infoAnswer = { infoMessage: { text: 'Maintenance' } };
    renderDashboard();
    await waitFor(() => expect(infoRequests()).toHaveLength(1));

    expect(await screen.findByRole('heading', { name: 'Produit Dashboard' })).toBeInTheDocument();
    expect(screen.queryByText(/Maintenance/)).toBeNull();
  });
});
