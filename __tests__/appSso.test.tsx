import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { dataService } from '../services/dataService';
import { clearSessionRevoked } from '../services/sessionRevocation';
import { rememberInviteForSso, resetSsoForTests } from '../services/ssoService';
import { Team, User } from '../types';

// `RequestInit` is a DOM global ESLint's environment does not name here.
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

/**
 * Single sign-on, as App wires it (`docs/agents/sso.md`):
 *  - a team opened with its own access while someone is signed in is linked
 *    to their account — as its facilitator only with the team password, as a
 *    member otherwise — and a team opened by single sign-on is not linked again;
 *  - a linked team opens from the login screen as a password login (the
 *    facilitator) or an invitation (a member) would;
 *  - the header's Logout ends the single sign-on too;
 *  - an invitation remembered across a sign-in opens on the way back.
 *
 * `dataService` is mocked, as in the other App suites; the network the SSO
 * service reaches is a fetch stub answering by route.
 */

vi.mock('../services/dataService', () => ({
  OPEN_SESSION_STORAGE_KEY: 'retro-open-session',
  dataService: {
    hydrateFromServer: vi.fn(() => Promise.resolve()),
    refreshFromServer: vi.fn(() => Promise.resolve()),
    getAllTeams: vi.fn(() => []),
    listTeams: vi.fn(() => Promise.resolve([])),
    getTeam: vi.fn(),
    getSessionToken: vi.fn(),
    restoreSession: vi.fn(),
    persistParticipants: vi.fn(),
    logout: vi.fn(),
    importTeam: vi.fn(),
    autoJoinFromInvite: vi.fn(),
    ensureSessionPlaceholder: vi.fn(),
    ensureHealthCheckPlaceholder: vi.fn(),
    openTeamWithSessionToken: vi.fn((team: Team) => team),
    whenPersisted: vi.fn(() => Promise.resolve())
  }
}));

vi.mock('../components/Dashboard', () => ({
  default: ({ team }: { team: Team }) => <p>Dashboard of {team.name}</p>
}));

vi.mock('../components/Session', () => ({
  default: ({ currentUser }: { currentUser: User }) => <p>Session as {currentUser.name}</p>
}));

const STORAGE_KEY = 'retro-open-session';

const facilitator: User = { id: 'admin-1', name: 'Facilitator', color: 'bg-indigo-500', role: 'facilitator' };
const participant: User = { id: 'p-1', name: 'Pat', color: 'bg-rose-500', role: 'participant' };

const team: Team = {
  id: 'team-1',
  name: 'Rocket Squad',
  members: [facilitator, participant],
  customTemplates: [],
  retrospectives: [{ id: 'retro-1', teamId: 'team-1', name: 'Sprint 1', status: 'IN_PROGRESS', phase: 'BRAINSTORM', tickets: [], groups: [], actions: [], participants: [], columns: [], date: '2026-12-01' } as unknown as Team['retrospectives'][number]],
  healthChecks: [],
  globalActions: []
} as unknown as Team;

// A team token as the server writes it, with these claims besides its team:
// `via` says how the team was opened. The claims go in as an object: CodeQL
// reads a call given a string such as 'team-password' as returning a password.
const tokenWith = (claims: { via?: string } = {}) =>
  `rg1.${btoa(JSON.stringify({ teamId: 'team-1', iat: 1, ...claims })).replace(/=+$/, '')}.sig`;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Route = (init?: FetchInit) => Response;
let routes: Record<string, Route>;
let fetchMock: ReturnType<typeof vi.fn>;
const posted = (url: string) => fetchMock.mock.calls.filter(([called]) => called === url).map(([, init]) => JSON.parse(String(init?.body)));

const SIGNED_IN = { enabled: true, providerName: 'Keycloak', user: { name: 'Ada', email: 'ada@example.org' }, teams: [] };

const saveSession = (user: User, sessionToken: string) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ teamId: team.id, userId: user.id, userName: user.name, view: 'DASHBOARD', sessionToken }));
};

beforeEach(() => {
  vi.clearAllMocks();
  resetSsoForTests();
  localStorage.clear();
  sessionStorage.clear();
  clearSessionRevoked();
  window.history.replaceState({}, '', '/');
  routes = {
    '/api/auth/oidc/session': () => json(200, SIGNED_IN),
    '/api/auth/oidc/link': () => json(200, { linked: true, teams: [{ teamId: 'team-1', teamName: 'Rocket Squad', role: 'facilitator', status: 'ok' }] }),
    '/api/auth/oidc/logout': () => json(200, { signedOut: true, endSessionUrl: null })
  };
  fetchMock = vi.fn(async (url: string, init?: FetchInit) => (routes[url] ? routes[url](init) : json(200, { version: '47.0', announcements: [] })));
  vi.stubGlobal('fetch', fetchMock);
  vi.mocked(dataService.restoreSession).mockResolvedValue({ team });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('linking the team opened with its own access', () => {
  it('links a facilitator signed in with the team password, once', async () => {
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toEqual([{ teamId: 'team-1', sessionToken }]));
  });

  it('links a member as a member, whatever opened the session but single sign-on', async () => {
    const sessionToken = tokenWith({ via: 'invite' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(participant, sessionToken);
    render(<App />);
    await screen.findByText('Session as Pat');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toEqual([{ teamId: 'team-1', sessionToken, memberId: 'p-1' }]));
  });

  it('links a member only once the roster that holds them is written', async () => {
    let written: () => void = () => {};
    vi.mocked(dataService.whenPersisted).mockReturnValueOnce(new Promise<void>((resolve) => { written = resolve; }));
    const sessionToken = tokenWith({ via: 'invite' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(participant, sessionToken);
    render(<App />);
    await screen.findByText('Session as Pat');
    await waitFor(() => expect(dataService.whenPersisted).toHaveBeenCalled());
    expect(posted('/api/auth/oidc/link')).toEqual([]);
    written();
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(1));
  });

  it('never asks to link a facilitator without the password, nor a team single sign-on opened', async () => {
    for (const [user, via, screenText] of [
      [facilitator, 'invite', 'Dashboard of Rocket Squad'],
      [facilitator, null, 'Dashboard of Rocket Squad'],
      [participant, 'sso', 'Session as Pat']
    ] as const) {
      const sessionToken = tokenWith(via ? { via } : {});
      vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
      saveSession(user, sessionToken);
      const view = render(<App />);
      await screen.findByText(screenText);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.anything()));
      view.unmount();
      resetSsoForTests();
    }
    expect(posted('/api/auth/oidc/link')).toEqual([]);
  });

  // Not linked: a pod restarting, or one of the previous release during a
  // rolling update answering the route with the application's page. Tried
  // again a little later, a few times, while the team stays open; then left.
  it('tries a link that failed again later, a few times', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    routes['/api/auth/oidc/link'] = () => json(503, { error: 'unavailable' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    const view = render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(1));
    for (const [waitMs, attempts] of [[5_000, 2], [30_000, 3], [120_000, 4]]) {
      await act(async () => { await vi.advanceTimersByTimeAsync(waitMs); });
      await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(attempts));
    }
    await act(async () => { await vi.advanceTimersByTimeAsync(60 * 60_000); });
    expect(posted('/api/auth/oidc/link')).toHaveLength(4);
    view.unmount();
    act(() => { vi.runOnlyPendingTimers(); });
    vi.useRealTimers();
  });

  it('links nothing while nobody is signed in', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.anything()));
    expect(posted('/api/auth/oidc/link')).toEqual([]);
  });
});

describe('opening a linked team from the login screen', () => {
  const linkedAs = (role: 'facilitator' | 'participant') => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, teams: [{ teamId: 'team-1', teamName: 'Rocket Squad', role, status: 'ok' }] });
    routes['/api/auth/oidc/enter'] = () => json(200, { team, sessionToken: tokenWith({ via: 'sso' }), role, memberId: role === 'participant' ? 'p-1' : null });
    vi.mocked(dataService.getSessionToken).mockReturnValue(tokenWith({ via: 'sso' }));
  };

  it('opens the Dashboard for the team\'s facilitator', async () => {
    linkedAs('facilitator');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rocket Squad facilitator' }));
    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeInTheDocument();
    expect(dataService.openTeamWithSessionToken).toHaveBeenCalledWith(team, tokenWith({ via: 'sso' }));
    // Opened by single sign-on: already linked, nothing to ask.
    expect(posted('/api/auth/oidc/link')).toEqual([]);
  });

  it('joins what a member joins', async () => {
    linkedAs('participant');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rocket Squad participant' }));
    expect(await screen.findByText('Session as Pat')).toBeInTheDocument();
  });

  it('never shows a member gone from the roster as the facilitator', async () => {
    linkedAs('participant');
    routes['/api/auth/oidc/enter'] = () => json(200, { team, sessionToken: tokenWith({ via: 'sso' }), role: 'participant', memberId: 'gone' });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rocket Squad participant' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This team could not be opened. Please try again.');
    expect(screen.queryByText('Dashboard of Rocket Squad')).toBeNull();
    expect(dataService.logout).toHaveBeenCalled();
  });
});

describe('signing out', () => {
  it('ends the single sign-on with the header\'s Logout', async () => {
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(1));
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    await waitFor(() => expect(posted('/api/auth/oidc/logout')).toEqual([{}]));
    expect(await screen.findByRole('link', { name: 'Sign in with Keycloak' })).toBeInTheDocument();
  });

  // A tab can say nobody is signed in while the browser holds a sign-in: one
  // made in another tab after this one loaded, or a read that failed as it
  // loaded. On a shared computer its Logout must end that sign-in all the same.
  it('ends it even when this tab never saw the sign-in', async () => {
    routes['/api/auth/oidc/session'] = () => json(429, { error: 'too_many_requests' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.anything()));
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    await waitFor(() => expect(posted('/api/auth/oidc/logout')).toEqual([{}]));
  });

  // The writes queued before the sign-out go out before the page leaves for
  // the provider: dataService.logout keeps the credentials for them, but a
  // page that has left sends nothing.
  it('lets the writes queued before it go out before leaving for the provider', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    routes['/api/auth/oidc/logout'] = () => json(200, { signedOut: true, endSessionUrl: 'https://sso.example.org/logout' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    let written: () => void = () => {};
    vi.mocked(dataService.whenPersisted).mockReturnValueOnce(new Promise<void>((resolve) => { written = resolve; }));
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    await waitFor(() => expect(posted('/api/auth/oidc/logout')).toEqual([{}]));
    // gstack-timing-ok: one macrotask turn, for the sign-out's answer to be read
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(assign).not.toHaveBeenCalled();
    written();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://sso.example.org/logout'));
  });

  // The header's Logout is the last thing someone does at a shared computer.
  // A sign-out that fails there (a pod restarting, a dropped connection) is
  // tried once more; failing again, the login screen says so beside the
  // sign-in that is still there.
  it('tries a failed sign-out once more, then says it did not happen', async () => {
    routes['/api/auth/oidc/logout'] = () => json(503, { error: 'unavailable' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You could not be signed out. Please try again.');
    expect(posted('/api/auth/oidc/logout')).toEqual([{}, {}]);
  });

  // The next person at that computer opens their own team in the same tab:
  // it must not be linked to the account of the person who asked to leave.
  // A second App on the same module state stands for that tab's next login:
  // what decides is the snapshot of the page, not the component.
  it('links nothing from that tab once a sign-out failed', async () => {
    routes['/api/auth/oidc/logout'] = () => json(503, { error: 'unavailable' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    const first = render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    await screen.findByRole('alert');
    first.unmount();

    saveSession(facilitator, sessionToken);
    const reads = fetchMock.mock.calls.filter(([url]) => url === '/api/auth/oidc/session').length;
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/oidc/session').length).toBeGreaterThan(reads));
    // gstack-timing-ok: one macrotask turn, for the read's answer to reach the snapshot and the effect
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(posted('/api/auth/oidc/link')).toHaveLength(1);
  });

  it('leaves the login screen as it was when single sign-on is off', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { enabled: false });
    routes['/api/auth/oidc/logout'] = () => json(404, { error: 'sso_disabled' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    await waitFor(() => expect(posted('/api/auth/oidc/logout')).toEqual([{}]));
    expect(screen.queryByRole('link', { name: /^Sign in with/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('an invitation remembered across a sign-in', () => {
  it('opens on the way back from the provider, signed in', async () => {
    rememberInviteForSso({ id: team.id, name: team.name, inviteCredential: 'cred', memberId: 'p-1' });
    window.history.replaceState({}, '', '/?sso=signed-in');
    const sessionToken = tokenWith({ via: 'invite' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    vi.mocked(dataService.importTeam).mockResolvedValue(team);
    vi.mocked(dataService.autoJoinFromInvite).mockReturnValue({ team, user: participant });
    render(<App />);
    expect(await screen.findByText('Session as Pat')).toBeInTheDocument();
    expect(dataService.importTeam).toHaveBeenCalledWith(expect.objectContaining({ id: team.id, inviteCredential: 'cred' }));
    expect(window.location.search).toBe('');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toEqual([{ teamId: 'team-1', sessionToken, memberId: 'p-1' }]));
    // The saved session of the page before was not restored over it.
    expect(dataService.restoreSession).not.toHaveBeenCalled();
  });

  it('opens too when the sign-in was cancelled, without linking', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    rememberInviteForSso({ id: team.id, name: team.name, inviteCredential: 'cred', memberId: 'p-1' });
    window.history.replaceState({}, '', '/?sso=error&reason=denied');
    vi.mocked(dataService.getSessionToken).mockReturnValue(tokenWith({ via: 'invite' }));
    vi.mocked(dataService.importTeam).mockResolvedValue(team);
    vi.mocked(dataService.autoJoinFromInvite).mockReturnValue({ team, user: participant });
    render(<App />);
    expect(await screen.findByText('Session as Pat')).toBeInTheDocument();
    expect(posted('/api/auth/oidc/link')).toEqual([]);
  });

  it('shows why a sign-in came back without one on the team list', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    window.history.replaceState({}, '', '/?sso=error&reason=unavailable');
    render(<App />);
    const region = await screen.findByRole('region', { name: 'Single sign-on' });
    expect(within(region).getByRole('alert')).toHaveTextContent('The sign-in service cannot be reached right now.');
  });
});
