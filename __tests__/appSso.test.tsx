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
 *  - the header's Logout leaves the team and keeps the single sign-on; its
 *    "Sign out of your account" ends it;
 *  - the home page signs in on its own with OIDC_AUTO_LOGIN, and never
 *    loops: not after a failed sign-in, a sign-out, nor in front of a team a
 *    reload restores or an invitation;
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
    whenPersisted: vi.fn(() => Promise.resolve()),
    // A reset link being checked: it never answers in these tests, unless one says otherwise.
    verifyResetToken: vi.fn(() => new Promise(() => {})),
    resetPassword: vi.fn()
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
  // The panel's linked teams come folded while they all open (51.1): one
  // press unfolds them, then one opens the team.
  const openLinked = async (name: string) => {
    fireEvent.click(await screen.findByRole('button', { name: '1 team linked to your account' }));
    fireEvent.click(await screen.findByRole('button', { name }));
  };
  const linkedAs = (role: 'facilitator' | 'participant') => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, teams: [{ teamId: 'team-1', teamName: 'Rocket Squad', role, status: 'ok' }] });
    routes['/api/auth/oidc/enter'] = () => json(200, { team, sessionToken: tokenWith({ via: 'sso' }), role, memberId: role === 'participant' ? 'p-1' : null });
    vi.mocked(dataService.getSessionToken).mockReturnValue(tokenWith({ via: 'sso' }));
  };

  it('opens the Dashboard for the team\'s facilitator', async () => {
    linkedAs('facilitator');
    render(<App />);
    await openLinked('Rocket Squad facilitator');
    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeInTheDocument();
    expect(dataService.openTeamWithSessionToken).toHaveBeenCalledWith(team, tokenWith({ via: 'sso' }));
    // Opened by single sign-on: already linked, nothing to ask.
    expect(posted('/api/auth/oidc/link')).toEqual([]);
  });

  it('joins what a member joins', async () => {
    linkedAs('participant');
    render(<App />);
    await openLinked('Rocket Squad participant');
    expect(await screen.findByText('Session as Pat')).toBeInTheDocument();
  });

  it('never shows a member gone from the roster as the facilitator', async () => {
    linkedAs('participant');
    routes['/api/auth/oidc/enter'] = () => json(200, { team, sessionToken: tokenWith({ via: 'sso' }), role: 'participant', memberId: 'gone' });
    render(<App />);
    await openLinked('Rocket Squad participant');
    expect(await screen.findByRole('alert')).toHaveTextContent('This team could not be opened. Please try again.');
    expect(screen.queryByText('Dashboard of Rocket Squad')).toBeNull();
    expect(dataService.logout).toHaveBeenCalled();
  });
});

describe('leaving the team and signing out of the account', () => {
  const ACCOUNT = 'Sign out of your account';

  // 51.0, the owner's request: leaving a team keeps the single sign-on, so
  // the login screen lists the person's teams, each one click away.
  it('keeps the single sign-on when the header\'s Logout leaves the team', async () => {
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    expect(await screen.findByRole('heading', { name: 'Signed in as Ada' })).toBeInTheDocument();
    expect(posted('/api/auth/oidc/logout')).toEqual([]);
    expect(dataService.logout).toHaveBeenCalled();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('offers the account\'s own door only while someone is signed in', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.anything()));
    // gstack-timing-ok: one macrotask turn, for the read's answer to reach the snapshot
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.queryByRole('button', { name: ACCOUNT })).toBeNull();
    expect(screen.getByRole('button', { name: 'Logout Team' })).toBeInTheDocument();
  });

  it('ends the single sign-on and the team with "Sign out of your account"', async () => {
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(posted('/api/auth/oidc/link')).toHaveLength(1));
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    fireEvent.click(await screen.findByRole('button', { name: ACCOUNT }));
    await waitFor(() => expect(posted('/api/auth/oidc/logout')).toEqual([{}]));
    expect(await screen.findByRole('link', { name: 'Sign in with Keycloak' })).toBeInTheDocument();
    expect(dataService.logout).toHaveBeenCalled();
    // The automatic sign-in never undoes a sign-out the person asked for.
    expect(localStorage.getItem('retro-sso-auto-off')).toBe('1');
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
    fireEvent.click(await screen.findByRole('button', { name: ACCOUNT }));
    await waitFor(() => expect(posted('/api/auth/oidc/logout')).toEqual([{}]));
    // gstack-timing-ok: one macrotask turn, for the sign-out's answer to be read
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(assign).not.toHaveBeenCalled();
    written();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://sso.example.org/logout'));
  });

  // Signing out of the account is the last thing someone does at a shared
  // computer. A sign-out that fails there (a pod restarting, a dropped
  // connection) is tried once more; failing again, the login screen says so
  // beside the sign-in that is still there.
  it('tries a failed sign-out once more, then says it did not happen', async () => {
    routes['/api/auth/oidc/logout'] = () => json(503, { error: 'unavailable' });
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    fireEvent.click(await screen.findByRole('button', { name: ACCOUNT }));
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
    fireEvent.click(await screen.findByRole('button', { name: ACCOUNT }));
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
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    expect(screen.queryByRole('button', { name: ACCOUNT })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    expect(await screen.findByRole('heading', { name: 'Your Teams' })).toBeInTheDocument();
    expect(posted('/api/auth/oidc/logout')).toEqual([]);
    expect(screen.queryByRole('link', { name: /^Sign in with/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// The teams this browser opened (`components/login/recentTeams.ts`) are what
// the person did here. Logout leaves the team and keeps them, as the feature
// wants; "Sign out of your account" and the panel's "Sign out", the doors for
// leaving a shared computer, forget them: the next person does not find this
// person's teams at the top of the list.
describe('the teams this browser opened, at a sign-out', () => {
  const RECENT = 'retro-recent-teams';
  const listed = { id: 'team-1', name: 'Rocket Squad', memberCount: 2 };

  beforeEach(() => {
    vi.mocked(dataService.listTeams).mockResolvedValue([listed]);
  });

  afterEach(() => {
    vi.mocked(dataService.listTeams).mockResolvedValue([]);
  });

  const openRocketSquad = async () => {
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    render(<App />);
    await screen.findByText('Dashboard of Rocket Squad');
    await waitFor(() => expect(JSON.parse(localStorage.getItem(RECENT) ?? '[]')).toEqual(['team-1']));
  };

  it('keeps them when Logout leaves the team', async () => {
    await openRocketSquad();
    fireEvent.click(screen.getByRole('button', { name: 'Logout Team' }));
    const group = await screen.findByRole('group', { name: 'Recently opened' });
    expect(within(group).getByRole('button', { name: /Rocket Squad/ })).toBeInTheDocument();
  });

  it('forgets them with "Sign out of your account"', async () => {
    await openRocketSquad();
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out of your account' }));
    expect(await screen.findByRole('button', { name: /Rocket Squad/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Recently opened' })).toBeNull();
    expect(localStorage.getItem(RECENT)).toBeNull();
  });

  it('forgets them with the panel\'s "Sign out" on the login screen', async () => {
    localStorage.setItem(RECENT, JSON.stringify(['team-1']));
    render(<App />);
    const group = await screen.findByRole('group', { name: 'Recently opened' });
    expect(within(group).getByRole('button', { name: /Rocket Squad/ })).toBeInTheDocument();
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Recently opened' })).toBeNull());
    expect(screen.getByRole('button', { name: /Rocket Squad/ })).toBeInTheDocument();
    expect(localStorage.getItem(RECENT)).toBeNull();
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

// 51.0: a linked team opens without its password from every list of the login
// screen — all teams, the search's matches, the favourites — not only from the
// panel's own list; a link that no longer opens it leaves the password form.
describe('a linked team in the team list', () => {
  const summary = { id: 'team-1', name: 'Rocket Squad', memberCount: 2, lastConnectionDate: '2026-12-01T10:00:00.000Z' };
  const other = { id: 'team-2', name: 'Other Team', memberCount: 3 };

  beforeEach(() => {
    vi.mocked(dataService.listTeams).mockResolvedValue([summary, other]);
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, teams: [{ teamId: 'team-1', teamName: 'Rocket Squad', role: 'facilitator', status: 'ok' }] });
    routes['/api/auth/oidc/enter'] = () => json(200, { team, sessionToken: tokenWith({ via: 'sso' }), role: 'facilitator', memberId: null });
  });

  // The panel's own row is named "<team> facilitator"; the list's row holds
  // the team's initials and says it opens with the account.
  const listRow = (name: RegExp) => waitFor(() => {
    const row = screen.getAllByRole('button', { name }).find((button) => /Opens with your account/.test(button.textContent ?? ''));
    if (!row) throw new Error('no row of the team list opens with the account');
    return row;
  });

  it('opens from the list of all teams without the password', async () => {
    render(<App />);
    fireEvent.click(await listRow(/Rocket Squad/));
    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeInTheDocument();
    expect(posted('/api/auth/oidc/enter')).toEqual([{ teamId: 'team-1' }]);
  });

  it('opens from the favourites without the password', async () => {
    localStorage.setItem('retro-favorite-teams', JSON.stringify(['team-1']));
    render(<App />);
    expect(await screen.findByText('Favorites')).toBeInTheDocument();
    fireEvent.click(await listRow(/Rocket Squad/));
    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeInTheDocument();
  });

  it('asks for the password of a team the account does not open', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Other Team/ }));
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(posted('/api/auth/oidc/enter')).toEqual([]);
  });

  it('lands on the password form, saying why, when the link no longer opens the team', async () => {
    routes['/api/auth/oidc/enter'] = () => json(409, { error: 'sso_link_revoked' });
    render(<App />);
    fireEvent.click(await listRow(/Rocket Squad/));
    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The team password has changed.');
  });
});

// 51.0, OIDC_AUTO_LOGIN: the home page leaves for the provider on its own,
// and nothing it does can bring the browser round again.
describe('the automatic sign-in', () => {
  let assign: ReturnType<typeof vi.fn>;
  const AUTO = { ...SIGNED_IN, autoLogin: true, user: null };

  // The address the browser arrives at, then a location whose navigation the
  // test can see (a copy: jsdom's own cannot be spied on). Its address stays
  // the page's own, so a link the page clears from it is gone here too.
  const arrive = (url = '/') => {
    window.history.replaceState({}, '', url);
    const address = window.location;
    vi.stubGlobal('location', {
      ...address,
      assign,
      get search() { return address.search; },
      get pathname() { return address.pathname; }
    });
  };

  beforeEach(() => {
    assign = vi.fn();
    routes['/api/auth/oidc/session'] = () => json(200, AUTO);
  });

  // Each case lets the page settle: the restore, the read of the sign-in.
  const settled = async () => {
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.anything()));
    // gstack-timing-ok: two macrotask turns, for the read and the restore to reach the screen
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  };

  it('sends a visitor nobody signed in yet from the home page to the provider', async () => {
    arrive();
    render(<App />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/api/auth/oidc/login'));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('status')).toHaveTextContent('Signing you in with Keycloak…');
  });

  // Back from the provider's own form: the browser may bring this very page
  // back from its back/forward cache, with the state it left with.
  it('shows its link again, without going round again, when Back brings the page back', async () => {
    arrive();
    render(<App />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/api/auth/oidc/login'));
    expect(await screen.findByRole('status')).toHaveTextContent('Signing you in with Keycloak…');

    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });

    expect(await screen.findByRole('link', { name: 'Sign in with Keycloak' })).toBeInTheDocument();
    expect(screen.queryByText('Signing you in with Keycloak…')).not.toBeInTheDocument();
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('stays when the operator did not ask for it', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...AUTO, autoLogin: false });
    arrive();
    render(<App />);
    await settled();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Sign in with Keycloak' })).toBeInTheDocument();
  });

  it('opens the team a reload restores instead', async () => {
    const sessionToken = tokenWith({ via: 'team-password' });
    vi.mocked(dataService.getSessionToken).mockReturnValue(sessionToken);
    saveSession(facilitator, sessionToken);
    arrive();
    render(<App />);
    expect(await screen.findByText('Dashboard of Rocket Squad')).toBeInTheDocument();
    await settled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('never goes round again after a sign-in that came back without one: the password stays', async () => {
    arrive('/?sso=error&reason=denied');
    render(<App />);
    await settled();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('The sign-in was cancelled.');
    expect(screen.getByRole('heading', { name: 'Your Teams' })).toBeInTheDocument();
  });

  it('never signs in behind the back of someone who signed out of their account', async () => {
    localStorage.setItem('retro-sso-auto-off', '1');
    arrive();
    render(<App />);
    await settled();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Sign in with Keycloak' })).toBeInTheDocument();
  });

  it('leaves an invitation\'s join screen alone', async () => {
    const invite = { id: team.id, name: team.name, inviteCredential: 'cred' };
    arrive(`/?join=${encodeURIComponent(btoa(JSON.stringify(invite)))}`);
    vi.mocked(dataService.importTeam).mockReturnValue(new Promise(() => {}));
    render(<App />);
    await settled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('opens the home page without it for /?sso=off', async () => {
    arrive('/?sso=off');
    render(<App />);
    await settled();
    expect(assign).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('retro-sso-auto-paused')).toBe('1');
  });

  it('stays on a password-reset link', async () => {
    arrive(`/?reset=${'a'.repeat(64)}`);
    render(<App />);
    await settled();
    expect(assign).not.toHaveBeenCalled();
  });

  // The reset clears its link from the address, and the screen goes back to
  // the team list two seconds later: the person came for the team password,
  // so the list stays, for the new password to open the team.
  it('stays after the password is reset, on the team list', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(dataService.verifyResetToken).mockResolvedValueOnce({ valid: true });
    vi.mocked(dataService.resetPassword).mockResolvedValueOnce({ success: true, message: 'ok', teamName: 'Rocket Squad' });
    arrive(`/?reset=${'a'.repeat(64)}`);
    const view = render(<App />);
    fireEvent.change(await screen.findByLabelText('New Password'), { target: { value: 'a new password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }));
    expect(await screen.findByText('Password updated for Rocket Squad. You can now log in.')).toBeInTheDocument();
    expect(window.location.search).toBe('');

    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(await screen.findByRole('heading', { name: 'Your Teams' })).toBeInTheDocument();
    await settled();
    expect(assign).not.toHaveBeenCalled();
    view.unmount();
    act(() => { vi.runOnlyPendingTimers(); });
    vi.useRealTimers();
  });
});
