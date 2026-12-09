import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allowAutomaticSignInAgain,
  automaticSignInAllowed,
  forgetInviteForSso,
  getSsoState,
  leaveForEndSession,
  linkSsoTeam,
  refreshSso,
  rememberInviteForSso,
  resetSsoForTests,
  sessionTokenVia,
  signOutSso,
  ssoLanding,
  SsoRequestError,
  enterSsoTeam,
  signInAutomatically,
  type SsoState
} from '../services/ssoService';

/**
 * The browser half of single sign-on (`docs/agents/sso.md`): what the screens
 * are told, read defensively, and the return from the provider read once.
 */

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const tokenWith = (payload: object) => `rg1.${btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.signature`;

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetSsoForTests();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('refreshSso', () => {
  it('reads an answer, keeping only what is well formed', async () => {
    fetchMock.mockResolvedValueOnce(json(200, {
      enabled: true,
      providerName: 'Keycloak',
      user: { name: 'Ada', email: 7 },
      teams: [
        { teamId: 't1', teamName: 'One', role: 'facilitator', status: 'ok' },
        { teamId: 't2', teamName: 'Two', role: 'owner', status: 'ok' },
        { teamId: '', teamName: 'Three', role: 'participant', status: 'ok' },
        { teamId: 't4', teamName: 'Four', role: 'participant', status: 'expired' },
        'junk'
      ]
    }));
    expect(await refreshSso()).toEqual({
      loaded: true,
      enabled: true,
      providerName: 'Keycloak',
      autoLogin: false,
      user: { name: 'Ada', email: null },
      teams: [{ teamId: 't1', teamName: 'One', role: 'facilitator', status: 'ok' }],
      signOutFailed: false
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/oidc/session', expect.objectContaining({ credentials: 'same-origin' }));
  });

  it('reads anything that is not an answer as off the first time, and keeps what it knew afterwards', async () => {
    // A pod of the previous release serves the application's page for an
    // unknown path; a 404 and a network failure say nothing either.
    fetchMock.mockResolvedValueOnce(new Response('<!doctype html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    expect(await refreshSso()).toMatchObject({ loaded: true, enabled: false, user: null });

    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: null, teams: [] }));
    await refreshSso();
    fetchMock.mockResolvedValueOnce(json(429, { error: 'too_many_requests' }));
    expect((await refreshSso()).enabled).toBe(true);
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect((await refreshSso()).enabled).toBe(true);
    fetchMock.mockResolvedValueOnce(json(200, { enabled: false }));
    expect(await refreshSso()).toEqual({ loaded: true, enabled: false, providerName: 'SSO', autoLogin: false, user: null, teams: [], signOutFailed: false });
  });
});

describe('the routes', () => {
  it('links a facilitator without a member, a participant with theirs, and never throws', async () => {
    fetchMock.mockResolvedValue(json(200, { linked: true, teams: [{ teamId: 't1', teamName: 'One', role: 'facilitator', status: 'ok' }] }));
    expect(await linkSsoTeam({ teamId: 't1', sessionToken: 'tok' })).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ teamId: 't1', sessionToken: 'tok' });
    expect(getSsoState().teams).toHaveLength(1);

    await linkSsoTeam({ teamId: 't1', sessionToken: 'tok', memberId: 'm-1' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ teamId: 't1', sessionToken: 'tok', memberId: 'm-1' });
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ 'Content-Type': 'application/json' });

    fetchMock.mockResolvedValueOnce(json(403, { error: 'sso_password_required' }));
    expect(await linkSsoTeam({ teamId: 't1', sessionToken: 'tok' })).toBe(false);
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await linkSsoTeam({ teamId: 't1', sessionToken: 'tok' })).toBe(false);
  });

  it('says why a team did not open, and forgets a sign-in the server no longer has', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    await refreshSso();
    fetchMock.mockResolvedValueOnce(json(409, { error: 'sso_link_revoked' }));
    await expect(enterSsoTeam('t1')).rejects.toMatchObject({ code: 'sso_link_revoked', status: 409 });
    expect(getSsoState().user).not.toBeNull();

    fetchMock.mockResolvedValueOnce(json(401, { error: 'sso_not_signed_in' }));
    await expect(enterSsoTeam('t1')).rejects.toBeInstanceOf(SsoRequestError);
    expect(getSsoState().user).toBeNull();

    // An answer without a team is no entry.
    fetchMock.mockResolvedValueOnce(json(200, { sessionToken: 'x', role: 'facilitator' }));
    await expect(enterSsoTeam('t1')).rejects.toMatchObject({ code: 'failed' });
  });

  it('signs out, and answers where the provider ends its own session', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    await refreshSso();
    fetchMock.mockResolvedValueOnce(json(200, { signedOut: true, endSessionUrl: 'https://sso.example.org/logout?x=1' }));
    expect(await signOutSso()).toBe('https://sso.example.org/logout?x=1');
    expect(getSsoState().user).toBeNull();

    fetchMock.mockResolvedValueOnce(json(500, { error: 'boom' }));
    await expect(signOutSso()).rejects.toBeInstanceOf(SsoRequestError);
  });

  // A sign-out that failed leaves the person signed in although they asked to
  // leave: the snapshot says so until one succeeds, so that App links nothing
  // to them meanwhile and the login screen says it. Off here (`sso_disabled`),
  // there was nothing to end.
  it('says a sign-out failed until one succeeds', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    await refreshSso();
    fetchMock.mockResolvedValueOnce(json(404, { error: 'sso_disabled' }));
    await expect(signOutSso()).rejects.toMatchObject({ code: 'sso_disabled' });
    expect(getSsoState().signOutFailed).toBe(false);

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(signOutSso()).rejects.toMatchObject({ code: 'network' });
    expect(getSsoState().signOutFailed).toBe(true);
    // Read again, the person is still signed in: it still stands.
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    expect((await refreshSso()).signOutFailed).toBe(true);

    fetchMock.mockResolvedValueOnce(json(200, { signedOut: true, endSessionUrl: null }));
    await signOutSso();
    expect(getSsoState()).toMatchObject({ user: null, signOutFailed: false });
  });
});

describe('one read at a time', () => {
  it('shares the read on its way with every caller', async () => {
    let answer: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { answer = resolve; }));
    const first = refreshSso();
    const second = refreshSso();
    answer(json(200, { enabled: false }));
    expect(await first).toBe(await second);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(json(200, { enabled: false }));
    await refreshSso();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('a read of the sign-in racing a sign-out', () => {
  it('waits for the sign-out, so an answer from before it never signs the person back in', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    await refreshSso();

    let answerLogout: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { answerLogout = resolve; }));
    const signingOut = signOutSso();
    // The login screen comes up and reads the sign-in while the sign-out is out.
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: null, teams: [] }));
    const reading = refreshSso();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    answerLogout(json(200, { signedOut: true, endSessionUrl: null }));
    await signingOut;
    await reading;
    expect(fetchMock.mock.calls[2][0]).toBe('/api/auth/oidc/session');
    expect(getSsoState().user).toBeNull();
  });

  it('drops an answer that was on its way when a sign-out began', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    await refreshSso();
    let answerRead: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { answerRead = resolve; }));
    const reading = refreshSso();
    fetchMock.mockResolvedValueOnce(json(200, { signedOut: true, endSessionUrl: null }));
    await signOutSso();
    answerRead(json(200, { enabled: true, providerName: 'SSO', user: { name: 'Ada' }, teams: [] }));
    await reading;
    expect(getSsoState().user).toBeNull();
  });
});

describe('leaving for the provider\'s end-session address', () => {
  // Writes that never settle (a server gone) must not keep a person who
  // signed out on the page: the wait is bounded.
  it('waits for the queued writes, a few seconds at most', async () => {
    vi.useFakeTimers();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    try {
      const leaving = leaveForEndSession('https://sso.example.org/logout', new Promise(() => {}));
      await vi.advanceTimersByTimeAsync(2_999);
      expect(assign).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await leaving;
      expect(assign).toHaveBeenCalledWith('https://sso.example.org/logout');
    } finally {
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });

  it('leaves as soon as the writes are sent, or failed', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    await leaveForEndSession('https://sso.example.org/logout', Promise.reject(new Error('offline')));
    expect(assign).toHaveBeenCalledWith('https://sso.example.org/logout');
  });
});

describe('sessionTokenVia', () => {
  it('reads the claim of a team session token, and nothing else', () => {
    expect(sessionTokenVia(tokenWith({ via: 'team-password' }))).toBe('team-password');
    expect(sessionTokenVia(tokenWith({ via: 'invite' }))).toBe('invite');
    expect(sessionTokenVia(tokenWith({ via: 'sso' }))).toBe('sso');
    expect(sessionTokenVia(tokenWith({ via: 'owner' }))).toBeNull();
    expect(sessionTokenVia(tokenWith({}))).toBeNull();
    expect(sessionTokenVia('rg1.%%%.sig')).toBeNull();
    expect(sessionTokenVia(null)).toBeNull();
  });
});

describe('ssoLanding', () => {
  it('reads a return once, cleans the address, and takes back the remembered invitation', () => {
    rememberInviteForSso({ id: 'team-1', name: 'Team', inviteCredential: 'cred' });
    window.history.replaceState({}, '', '/?sso=signed-in&keep=1#here');
    expect(ssoLanding()).toEqual({ kind: 'signed-in', invite: { id: 'team-1', name: 'Team', inviteCredential: 'cred' } });
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/?keep=1#here');
    // The invitation is taken back; only the tab's brake is left, until a read
    // of the session finds the person.
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.key(0)).toBe('retro-sso-auto-paused');
    // Memoized: a second read, after the address was cleaned, says the same.
    expect(ssoLanding()).toEqual({ kind: 'signed-in', invite: { id: 'team-1', name: 'Team', inviteCredential: 'cred' } });
  });

  it('takes back an invitation for one sign-in only, and never a stale one', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
      rememberInviteForSso({ id: 'team-1', name: 'Team', inviteCredential: 'cred' });
      vi.setSystemTime(new Date('2026-12-02T10:16:00Z'));
      window.history.replaceState({}, '', '/?sso=signed-in');
      expect(ssoLanding()).toEqual({ kind: 'signed-in', invite: null });
    } finally {
      vi.useRealTimers();
    }
    resetSsoForTests();
    rememberInviteForSso({ id: 'team-1', name: 'Team', inviteCredential: 'cred' });
    forgetInviteForSso();
    window.history.replaceState({}, '', '/?sso=signed-in');
    expect(ssoLanding()).toEqual({ kind: 'signed-in', invite: null });
  });

  it('reads an unknown reason as a failure, and no return as none', () => {
    window.history.replaceState({}, '', '/?sso=error&reason=<script>');
    expect(ssoLanding()).toEqual({ kind: 'error', reason: 'failed', invite: null });
    resetSsoForTests();
    window.history.replaceState({}, '', '/?sso=error&reason=denied');
    expect(ssoLanding()).toEqual({ kind: 'error', reason: 'denied', invite: null });
    resetSsoForTests();
    window.history.replaceState({}, '', '/?join=abc');
    expect(ssoLanding()).toBeNull();
    expect(window.location.search).toBe('?join=abc');
  });
});

// The automatic sign-in (51.0, OIDC_AUTO_LOGIN): the home page leaves for the
// provider on its own only while nothing says it must not, and nothing it does
// can bring the browser back to it in a loop.
describe('the automatic sign-in', () => {
  const ready: SsoState = { loaded: true, enabled: true, providerName: 'Test SSO', autoLogin: true, user: null, teams: [], signOutFailed: false };

  it('is allowed only when the server asks for it and nobody is signed in', () => {
    expect(automaticSignInAllowed(ready)).toBe(true);
    expect(automaticSignInAllowed({ ...ready, loaded: false })).toBe(false);
    expect(automaticSignInAllowed({ ...ready, enabled: false })).toBe(false);
    expect(automaticSignInAllowed({ ...ready, autoLogin: false })).toBe(false);
    expect(automaticSignInAllowed({ ...ready, user: { name: 'Ada', email: null } })).toBe(false);
    expect(automaticSignInAllowed({ ...ready, signOutFailed: true })).toBe(false);
  });

  it('reads the server\'s flag only when it is true', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', autoLogin: 'yes', user: null, teams: [] }));
    expect((await refreshSso()).autoLogin).toBe(false);
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', autoLogin: true, user: null, teams: [] }));
    expect((await refreshSso()).autoLogin).toBe(true);
  });

  it('leaves for the provider once per tab: a tab that tried never tries again on its own', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, pathname: '/', search: '', hash: '' });
    signInAutomatically();
    expect(assign).toHaveBeenCalledWith('/api/auth/oidc/login');
    // The Back button from the provider's form, or any return: still braked.
    expect(automaticSignInAllowed(ready)).toBe(false);
    expect(sessionStorage.getItem('retro-sso-auto-paused')).toBe('1');
  });

  it('stops after a return that is not a sign-in', () => {
    window.history.replaceState({}, '', '/?sso=error&reason=denied');
    expect(ssoLanding()).toMatchObject({ kind: 'error', reason: 'denied' });
    expect(automaticSignInAllowed(ready)).toBe(false);
  });

  // A return that says "signed in" is only the address: the sign-in counts
  // once the server says who it is. Otherwise (a cookie the server refuses, an
  // identity it no longer accepts) the home page would leave for the provider,
  // come back "signed in" and find nobody, round and round.
  it('stays stopped after a sign-in return the server does not confirm', async () => {
    window.history.replaceState({}, '', '/?sso=signed-in');
    expect(ssoLanding()).toMatchObject({ kind: 'signed-in' });
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', autoLogin: true, user: null, teams: [] }));
    expect(automaticSignInAllowed(await refreshSso())).toBe(false);
    expect(sessionStorage.getItem('retro-sso-auto-paused')).toBe('1');
  });

  it('starts again once the server confirms a sign-in, so a later expiry may sign in on its own', async () => {
    window.history.replaceState({}, '', '/?sso=signed-in');
    ssoLanding();
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', autoLogin: true, user: { name: 'Ada', email: 'ada@example.org' }, teams: [] }));
    await refreshSso();
    expect(sessionStorage.getItem('retro-sso-auto-paused')).toBeNull();
    // The sign-in expired since.
    fetchMock.mockResolvedValueOnce(json(200, { enabled: true, providerName: 'SSO', autoLogin: true, user: null, teams: [] }));
    expect(automaticSignInAllowed(await refreshSso())).toBe(true);
  });

  it('never signs in again behind the back of someone who signed out, until they ask for a sign-in', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { signedOut: true, endSessionUrl: null }));
    await signOutSso();
    expect(automaticSignInAllowed(ready)).toBe(false);
    // Another tab, or the next page load, reads the same brake.
    resetSsoForTests();
    expect(localStorage.getItem('retro-sso-auto-off')).toBe('1');
    expect(automaticSignInAllowed(ready)).toBe(false);
    // "Sign in with …" lifts it.
    allowAutomaticSignInAgain();
    expect(automaticSignInAllowed(ready)).toBe(true);
  });

  it('opens the home page without it once for /?sso=off, and says no return', () => {
    window.history.replaceState({}, '', '/?sso=off');
    expect(ssoLanding()).toBeNull();
    expect(window.location.search).toBe('');
    expect(automaticSignInAllowed(ready)).toBe(false);
  });

  it('holds back when the browser keeps no site data, rather than sign someone in against a wish it lost', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      expect(automaticSignInAllowed(ready)).toBe(false);
    } finally {
      getItem.mockRestore();
    }
  });
});
