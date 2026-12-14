import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { dataService, OPEN_SESSION_STORAGE_KEY } from '../services/dataService';
import { clearSessionRevoked } from '../services/sessionRevocation';
import type { Team, TeamSummary, User } from '../types';

/**
 * The login screen's recent teams are the teams this browser opened, by any
 * door: the team list and its password, an invitation link, or a reload that
 * restores the team. App keeps them as the team opens
 * (`components/login/recentTeams.ts`), the latest first, and the team list
 * shows them under the favourites when the person comes back to it.
 *
 * `dataService` is mocked, as in the other App suites, but keeps its real
 * storage key; the Dashboard and the session are stubs that say which team
 * and who.
 */

vi.mock('../services/dataService', async (importOriginal) => ({
  OPEN_SESSION_STORAGE_KEY: (await importOriginal<typeof import('../services/dataService')>()).OPEN_SESSION_STORAGE_KEY,
  dataService: {
    hydrateFromServer: vi.fn(() => Promise.resolve()),
    refreshFromServer: vi.fn(() => Promise.resolve()),
    getAllTeams: vi.fn(() => []),
    listTeams: vi.fn(() => Promise.resolve([])),
    getTeam: vi.fn(() => null),
    getSessionToken: vi.fn(() => 'rg1.session-token'),
    restoreSession: vi.fn(),
    persistParticipants: vi.fn(),
    logout: vi.fn(),
    loginTeam: vi.fn(),
    importTeam: vi.fn(),
    autoJoinFromInvite: vi.fn(),
    ensureSessionPlaceholder: vi.fn(),
    ensureHealthCheckPlaceholder: vi.fn()
  }
}));

vi.mock('../components/Dashboard', () => ({
  default: ({ team }: { team: Team }) => <p>Dashboard of {team.name}</p>
}));

vi.mock('../components/Session', () => ({
  default: ({ currentUser }: { currentUser: User }) => <p>Session as {currentUser.name}</p>
}));

const RECENT = 'retro-recent-teams';

const facilitator: User = { id: 'fac-1', name: 'Fran', color: 'bg-indigo-500', role: 'facilitator' };
const participant: User = { id: 'p-1', name: 'Pat', color: 'bg-rose-500', role: 'participant' };

const team: Team = {
  id: 'team-1',
  name: 'Rocket Squad',
  passwordHash: 'scrypt$stub',
  members: [facilitator, participant],
  customTemplates: [],
  retrospectives: [
    { id: 'retro-1', teamId: 'team-1', name: 'Sprint 1', status: 'IN_PROGRESS', phase: 'BRAINSTORM', tickets: [], groups: [], actions: [], participants: [], columns: [], date: '2026-12-01' } as unknown as Team['retrospectives'][number]
  ],
  healthChecks: [],
  globalActions: []
};

const summaries: TeamSummary[] = [
  { id: 'team-2', name: 'Moon Base', memberCount: 3 },
  { id: 'team-1', name: 'Rocket Squad', memberCount: 2 }
];

const recent = (): unknown => JSON.parse(localStorage.getItem(RECENT) ?? 'null');

describe('the teams this browser opened', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    clearSessionRevoked();
    window.history.replaceState({}, '', '/');
    vi.mocked(dataService.listTeams).mockResolvedValue(summaries);
    global.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ version: '53.0', announcements: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('puts a team opened with its password first, and the list shows it on the way back', async () => {
    localStorage.setItem(RECENT, JSON.stringify(['team-2']));
    vi.mocked(dataService.loginTeam).mockResolvedValue(team);
    render(<App />);

    fireEvent.click(within(await screen.findByRole('group', { name: 'All Teams' })).getByRole('button', { name: /Rocket Squad/ }));
    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'correct horse battery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enter Workspace' }));
    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeTruthy();
    // App keeps it in an effect of the commit that opens the team.
    await waitFor(() => expect(recent()).toEqual(['team-1', 'team-2']));

    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    const group = await screen.findByRole('group', { name: 'Recently opened' });
    expect(within(group).getAllByRole('button').map((row) => within(row).getByText(/Rocket Squad|Moon Base/).textContent)).toEqual([
      'Rocket Squad',
      'Moon Base'
    ]);
  });

  it('counts a team a reload restores as opened', async () => {
    vi.mocked(dataService.getTeam).mockReturnValue(team);
    localStorage.setItem(OPEN_SESSION_STORAGE_KEY, JSON.stringify({
      teamId: team.id,
      userId: facilitator.id,
      userName: facilitator.name,
      view: 'DASHBOARD',
      sessionToken: dataService.getSessionToken()
    }));
    render(<App />);

    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeTruthy();
    await waitFor(() => expect(recent()).toEqual(['team-1']));
  });

  it('counts a team joined by an invitation link as opened', async () => {
    vi.mocked(dataService.importTeam).mockResolvedValue(team);
    vi.mocked(dataService.autoJoinFromInvite).mockReturnValue({ team, user: participant });
    const invite = { id: team.id, name: team.name, inviteCredential: 'invite-cred', memberId: participant.id };
    window.history.replaceState({}, '', `/?join=${encodeURIComponent(btoa(JSON.stringify(invite)))}`);
    render(<App />);

    expect(await screen.findByText('Session as Pat')).toBeTruthy();
    await waitFor(() => expect(recent()).toEqual(['team-1']));
  });
});
