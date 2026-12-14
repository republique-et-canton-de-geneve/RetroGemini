import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TeamLogin from '../components/TeamLogin';
import LanguageProvider from '../i18n/LanguageProvider';
import { resetSsoForTests } from '../services/ssoService';
import type { TeamSummary } from '../types';
import { effectivePair } from './helpers/tailwindTheme';

// `RequestInit` is a DOM global ESLint's environment does not name here.
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

/**
 * Single sign-on on the login screen (`docs/agents/sso.md`): nothing while it
 * is off, one way in when signed out, and — signed in — who, the teams the
 * sign-in opens and why one no longer opens. Every text read at 4.5:1 (WCAG
 * 1.4.3), every control named (4.1.2).
 */

const mocks = vi.hoisted(() => ({
  listTeams: vi.fn(),
  loginTeam: vi.fn(),
  importTeam: vi.fn(),
  autoJoinFromInvite: vi.fn(),
  requestPasswordReset: vi.fn(),
  verifyResetToken: vi.fn(),
  whenPersisted: vi.fn(() => Promise.resolve())
}));

vi.mock('../services/dataService', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('../services/dataService');
  return { ...actual, dataService: { ...mocks } };
});

const summaries: TeamSummary[] = [{ id: 'team-1', name: 'Alpha Team', memberCount: 2 }];

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Route = (init?: FetchInit) => Response | Promise<Response>;
let routes: Record<string, Route>;
let fetchMock: ReturnType<typeof vi.fn>;

const SIGNED_IN = {
  enabled: true,
  providerName: 'Keycloak',
  user: { name: 'Ada Lovelace', email: 'ada@example.org' },
  teams: [
    { teamId: 'team-1', teamName: 'Alpha Team', role: 'facilitator', status: 'ok' },
    { teamId: 'team-2', teamName: 'Beta Team', role: 'participant', status: 'ok' },
    { teamId: 'team-3', teamName: 'Gamma Team', role: 'participant', status: 'revoked' },
    { teamId: 'team-4', teamName: 'Delta Team', role: 'participant', status: 'member_removed' }
  ]
};

beforeEach(() => {
  resetSsoForTests();
  window.history.replaceState({}, '', '/');
  mocks.listTeams.mockResolvedValue(summaries);
  routes = {
    '/api/info-message': () => json(200, { infoMessage: '' }),
    '/api/auth/oidc/session': () => json(200, { enabled: false })
  };
  fetchMock = vi.fn(async (url: string, init?: FetchInit) => {
    const route = routes[url];
    return route ? route(init) : json(404, { error: 'not_found' });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const renderLogin = (props: Partial<React.ComponentProps<typeof TeamLogin>> = {}) =>
  render(
    <LanguageProvider>
      <TeamLogin onLogin={vi.fn()} onSsoEnter={vi.fn()} {...props} />
    </LanguageProvider>
  );

describe('single sign-on off', () => {
  it('shows nothing of it, the team list as it was', async () => {
    renderLogin();
    expect(await screen.findByText('Alpha Team')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.anything()));
    expect(screen.queryByRole('region', { name: 'Single sign-on' })).toBeNull();
    expect(screen.queryByText(/Sign in with/)).toBeNull();
  });
});

describe('single sign-on on, nobody signed in', () => {
  beforeEach(() => {
    routes['/api/auth/oidc/session'] = () => json(200, { enabled: true, providerName: 'Keycloak', user: null, teams: [] });
  });

  it('offers one way in, a link to the server, and says what it is for', async () => {
    renderLogin();
    const signIn = await screen.findByRole('link', { name: 'Sign in with Keycloak' });
    expect(signIn).toHaveAttribute('href', '/api/auth/oidc/login');
    expectText(screen.getByText(/Sign in once with your organization account/));
    expect(effectivePair(signIn).ratio).toBeGreaterThanOrEqual(4.5);
  });

  it('says why the last sign-in came back without one', async () => {
    renderLogin({ ssoSignInError: 'denied' });
    expect(await screen.findByRole('alert')).toHaveTextContent('The sign-in was cancelled.');
    expectText(screen.getByText('The sign-in was cancelled.'));
  });

  it('speaks French to a French reader', async () => {
    localStorage.setItem('retro-language', 'fr');
    try {
      renderLogin();
      expect(await screen.findByRole('link', { name: 'Se connecter avec Keycloak' })).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Authentification unique' })).toBeInTheDocument();
    } finally {
      localStorage.removeItem('retro-language');
    }
  });
});

describe('single sign-on on, signed in', () => {
  beforeEach(() => {
    routes['/api/auth/oidc/session'] = () => json(200, SIGNED_IN);
  });

  const panel = async () => screen.findByRole('region', { name: 'Single sign-on' });

  it('says who, lists the linked teams, and says in words why one no longer opens', async () => {
    renderLogin();
    const region = await panel();
    expectText(await within(region).findByRole('heading', { name: 'Signed in as Ada Lovelace' }));
    expectText(within(region).getByText('ada@example.org'));
    // Two links need attention: the list comes unfolded, without a click.
    expect(within(region).getByRole('button', { name: '4 teams linked to your account' })).toHaveAttribute('aria-expanded', 'true');
    const list = within(region).getByRole('list', { name: 'Teams linked to your account' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(within(list).getByRole('button', { name: /Alpha Team facilitator/ })).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: /Beta Team participant/ })).toBeInTheDocument();
    // A link that does not open its team is no button to press, and says why.
    expect(within(list).queryByRole('button', { name: /^Gamma Team/ })).toBeNull();
    expectText(within(list).getByText(/The team password has changed/));
    expectText(within(list).getByText('You are no longer on this team’s member list.'));
    for (const name of ['Alpha Team', 'Beta Team', 'Gamma Team', 'Delta Team']) {
      expect(within(list).getByRole('button', { name: `Remove ${name} from your account` })).toBeInTheDocument();
    }
    expectText(within(list).getByText('Alpha Team'));
    expectText(within(list).getAllByText('facilitator')[0]);
  });

  it('folds the linked teams away while they all open, so the team list keeps the room', async () => {
    routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, teams: SIGNED_IN.teams.slice(0, 2) });
    renderLogin();
    const region = await panel();
    const toggle = await within(region).findByRole('button', { name: '2 teams linked to your account' });
    expectText(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(region).queryByRole('list', { name: 'Teams linked to your account' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const list = within(region).getByRole('list', { name: 'Teams linked to your account' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByRole('button', { name: /Alpha Team facilitator/ })).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(region).queryByRole('list', { name: 'Teams linked to your account' })).toBeNull();
  });

  it('opens a linked team and hands App what the server answered', async () => {
    const entry = { team: { id: 'team-1', name: 'Alpha Team', members: [] }, sessionToken: 'rg1.x.y', role: 'facilitator', memberId: null };
    routes['/api/auth/oidc/enter'] = (init) => {
      expect(JSON.parse(String(init?.body))).toEqual({ teamId: 'team-1' });
      return json(200, entry);
    };
    const onSsoEnter = vi.fn();
    renderLogin({ onSsoEnter });
    fireEvent.click(await within(await panel()).findByRole('button', { name: /Alpha Team facilitator/ }));
    await waitFor(() => expect(onSsoEnter).toHaveBeenCalledWith(entry));
  });

  it('says why a team did not open, and reads the links again', async () => {
    routes['/api/auth/oidc/enter'] = () => json(409, { error: 'sso_link_revoked' });
    renderLogin();
    fireEvent.click(await within(await panel()).findByRole('button', { name: /Beta Team participant/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/The team password has changed/);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/oidc/session').length).toBeGreaterThanOrEqual(2));
  });

  it('removes a team from the account', async () => {
    routes['/api/auth/oidc/unlink'] = (init) => {
      expect(JSON.parse(String(init?.body))).toEqual({ teamId: 'team-3' });
      return json(200, { unlinked: true, teams: SIGNED_IN.teams.filter((team) => team.teamId !== 'team-3') });
    };
    renderLogin();
    fireEvent.click(await within(await panel()).findByRole('button', { name: 'Remove Gamma Team from your account' }));
    await waitFor(() => expect(screen.queryByText('Gamma Team')).toBeNull());
  });

  it('signs out, back to the way in, and on to the provider when the server says so', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    routes['/api/auth/oidc/logout'] = () => {
      routes['/api/auth/oidc/session'] = () => json(200, { ...SIGNED_IN, user: null, teams: [] });
      return json(200, { signedOut: true, endSessionUrl: 'https://sso.example.org/logout?client_id=x' });
    };
    renderLogin();
    fireEvent.click(await within(await panel()).findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('link', { name: 'Sign in with Keycloak' })).toBeInTheDocument();
    expect(assign).toHaveBeenCalledWith('https://sso.example.org/logout?client_id=x');
  });

  it('leaves for the provider only once the writes queued before are sent', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    let written: () => void = () => {};
    mocks.whenPersisted.mockReturnValueOnce(new Promise<void>((resolve) => { written = resolve; }));
    routes['/api/auth/oidc/logout'] = () => json(200, { signedOut: true, endSessionUrl: 'https://sso.example.org/logout' });
    renderLogin();
    fireEvent.click(await within(await panel()).findByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mocks.whenPersisted).toHaveBeenCalled());
    expect(assign).not.toHaveBeenCalled();
    written();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://sso.example.org/logout'));
  });

  it('tells the password screen the team will be linked', async () => {
    renderLogin();
    await panel();
    await act(async () => {
      fireEvent.click(screen.getAllByText('Alpha Team').find((node) => node.closest('button')?.className.includes('after:absolute'))!);
    });
    expectText(await screen.findByText('Signed in as Ada Lovelace: this team will be linked to your account.'));
  });

  // A sign-out that failed leaves the person signed in although they asked to
  // leave: the panel says so beside the sign-in, and the forms stop promising
  // a link App will not make (docs/agents/sso.md, *Signing out*).
  it('says a sign-out failed, and promises no link while it stands', async () => {
    routes['/api/auth/oidc/logout'] = () => json(503, { error: 'unavailable' });
    renderLogin();
    fireEvent.click(await within(await panel()).findByRole('button', { name: 'Sign out' }));
    expect(await within(await panel()).findByRole('alert')).toHaveTextContent('You could not be signed out. Please try again.');
    await act(async () => {
      fireEvent.click(screen.getAllByText('Alpha Team').find((node) => node.closest('button')?.className.includes('after:absolute'))!);
    });
    expect(await screen.findByRole('button', { name: 'Enter Workspace' })).toBeInTheDocument();
    expect(screen.queryByText(/this team will be linked to your account/)).toBeNull();
  });

  // The person asked to leave: the teams this browser opened go before the
  // request does (`components/login/recentTeams.ts`), so a sign-out the server
  // did not take still leaves the next person none of them.
  it('forgets the teams this browser opened, even when the sign-out fails', async () => {
    localStorage.setItem('retro-recent-teams', JSON.stringify(['team-1']));
    try {
      routes['/api/auth/oidc/logout'] = () => json(503, { error: 'unavailable' });
      renderLogin();
      const recent = await screen.findByRole('group', { name: 'Recently opened' });
      expect(within(recent).getByText('Alpha Team')).toBeInTheDocument();
      fireEvent.click(await within(await panel()).findByRole('button', { name: 'Sign out' }));
      expect(await within(await panel()).findByRole('alert')).toHaveTextContent('You could not be signed out. Please try again.');
      expect(screen.queryByRole('group', { name: 'Recently opened' })).toBeNull();
      expect(localStorage.getItem('retro-recent-teams')).toBeNull();
    } finally {
      localStorage.removeItem('retro-recent-teams');
    }
  });
});

function expectText(element: Element) {
  const pair = effectivePair(element);
  expect(pair.ratio, `"${element.textContent}": ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
}
