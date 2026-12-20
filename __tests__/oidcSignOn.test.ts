// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import { request as httpRequest, type Server } from 'http';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';
import { createTokenService } from '../server/services/sessionTokens.js';
import { createTeamService } from '../server/services/teamService.js';
import { createSingleSignOn } from '../server/services/oidcService.js';
import { SECURITY_ACTIONS } from '../server/services/securityEvents.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { registerOidcRoutes } from '../server/routes/oidcRoutes.js';
import { registerDirectoryRoutes } from '../server/routes/directoryRoutes.js';
import { SSO_MAX_LINKS, ssoIdentityId, withLink } from '../server/services/ssoLinks.js';
import { FAKE_OIDC_USERS, startFakeOidcProvider } from './helpers/fakeOidcProvider.mjs';

// `RequestInit` is a DOM global ESLint's environment does not name here.
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>;

/**
 * Single sign-on, end to end on the server (`docs/agents/sso.md`): the real
 * routes, the real token service, a real SQLite store, and an OpenID provider
 * that checks what a relying party must send (`helpers/fakeOidcProvider.mjs`).
 *
 * The browser is played by a cookie jar and `fetch` with redirects followed by
 * hand, so every hop — to the provider, back to the callback, to the
 * application — is asserted where it happens.
 *
 * What these tests hold, in the order of the file:
 *  - off, nothing changes: the routes say so and a team login works as before;
 *  - a sign-in sends PKCE (S256), `state` and `nonce`, and comes back signed in;
 *  - the first sign-in finds no team; the team password links a team as its
 *    facilitator, an invitation link as one of its members, and the next
 *    sign-in opens them without either;
 *  - a password change retires every link to the team, the facilitator's own
 *    until they link it again; a member taken off the roster loses theirs;
 *  - every way a sign-in can fail ends on the application with a reason, never
 *    signed in;
 *  - the cookies cannot be planted, read by scripts, or sent by another site.
 */

const PG_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_HOST',
  'POSTGRESQL_SERVICE_HOST',
  'POSTGRES_USER',
  'POSTGRESQL_USER',
  'POSTGRES_PASSWORD',
  'POSTGRESQL_PASSWORD',
  'POSTGRES_DB',
  'POSTGRESQL_DATABASE',
  'DATA_STORE_PATH'
];

const SECRET = 'oidc-sign-on-test-secret-0123456789abcdef';
const TEAM_PASSWORD = 'correct-horse-battery';

type Provider = Awaited<ReturnType<typeof startFakeOidcProvider>>;
type Json = Record<string, any>;

/** A browser: a cookie jar, and requests whose redirects it follows by hand. */
const createBrowser = () => {
  const jar = new Map<string, string>();
  const setCookies: string[] = [];
  const remember = (response: Response) => {
    for (const line of response.headers.getSetCookie()) {
      setCookies.push(line);
      const [pair, ...attributes] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      const value = pair.slice(at + 1).trim();
      const expired = attributes.some((attribute) => /^\s*expires=Thu, 01 Jan 1970/i.test(attribute)) || value === '';
      if (expired) jar.delete(name);
      else jar.set(name, value);
    }
  };
  const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
  const request = async (url: string, init: FetchInit = {}) => {
    const headers = new Headers(init.headers);
    if (jar.size > 0 && new URL(url).hostname === '127.0.0.1') headers.set('cookie', cookieHeader());
    const response = await fetch(url, { ...init, headers, redirect: 'manual' });
    remember(response);
    return response;
  };
  return { jar, setCookies, request };
};

let dir: string;
const savedEnv: Record<string, string | undefined> = {};
let provider: Provider;

beforeAll(async () => {
  for (const key of PG_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  dir = mkdtempSync(join(tmpdir(), 'retro-oidc-'));
  provider = await startFakeOidcProvider({ autoLogin: null });
});

afterAll(async () => {
  await provider.close();
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const providerEnv = (overrides: Record<string, string> = {}) => ({
  OIDC_ENABLED: 'true',
  OIDC_ISSUER_URL: provider.issuer,
  OIDC_CLIENT_ID: provider.clientId,
  OIDC_CLIENT_SECRET: provider.clientSecret as string,
  OIDC_PROVIDER_NAME: 'Test SSO',
  ...overrides
});

type SingleSignOn = ReturnType<typeof createSingleSignOn>;

/**
 * One application, as `server.js` wires it, on a fresh store. `adjustSso`
 * stands in for what the provider's library may answer that the fake
 * provider cannot produce.
 */
const startApp = async ({ env = providerEnv(), name = 'app', adjustSso = (sso: SingleSignOn) => sso, flowLimiterMax, writeLimiterMax }: {
  env?: Record<string, string>;
  name?: string;
  adjustSso?: (sso: SingleSignOn) => SingleSignOn;
  flowLimiterMax?: number;
  writeLimiterMax?: number;
} = {}) => {
  process.env.DATA_STORE_PATH = join(dir, `${name}-${Math.random().toString(36).slice(2)}.sqlite`);
  const dataStore = createDataStore({ rootDir: dir });
  await dataStore.initDatabase();
  const tokenService = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: undefined, tokenSecret: SECRET });
  const teamService = createTeamService({ dataStore, tokenService });
  const recorded: Json[] = [];
  const securityEvents = { record: vi.fn(async (_req: unknown, event: Json) => { recorded.push(event); }) };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const sso = adjustSso(createSingleSignOn({ env, tokenService, log }));

  const app = express();
  app.use(express.json());
  registerTeamRoutes({
    app,
    dataStore,
    teamService,
    tokenService,
    mailerService: { smtpEnabled: false, mailer: null },
    logService: { addServerLog: vi.fn() },
    escapeHtml: (value: string) => value,
    securityEvents
  });
  const oidc = registerOidcRoutes({
    app, sso, tokenService, teamService, dataStore, securityEvents, env,
    ...(flowLimiterMax ? { flowLimiterMax } : {}),
    ...(writeLimiterMax ? { writeLimiterMax } : {})
  });
  // The company directory searches only for a person signed in here
  // (`docs/agents/directory.md`): a stub directory, the real sign-in.
  const directorySearch = vi.fn(async () => [{ name: 'Bob Keller', email: 'bob@example.org' }]);
  registerDirectoryRoutes({
    app,
    directory: { enabled: true, provider: 'keycloak', search: directorySearch },
    teamService,
    ssoEnabled: oidc.enabled,
    signedInIdentity: oidc.identityOf
  });

  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    dataStore,
    tokenService,
    recorded,
    log,
    directorySearch,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await dataStore.closeDatabase();
    }
  };
};

type App = Awaited<ReturnType<typeof startApp>>;

const postJson = (browser: ReturnType<typeof createBrowser>, url: string, body: Json) =>
  browser.request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Signs `username` in, hop by hop; answers where the callback sent the browser. */
const signIn = async (app: App, browser: ReturnType<typeof createBrowser>, username: string) => {
  provider.setNextUser(username);
  const start = await browser.request(`${app.origin}/api/auth/oidc/login`);
  expect(start.status).toBe(302);
  const atProvider = await browser.request(start.headers.get('location') as string);
  expect(atProvider.status).toBe(302);
  const callback = await browser.request(atProvider.headers.get('location') as string);
  expect(callback.status).toBe(302);
  provider.setNextUser(null);
  return new URL(callback.headers.get('location') as string, app.origin);
};

const session = async (app: App, browser: ReturnType<typeof createBrowser>) => {
  const response = await browser.request(`${app.origin}/api/auth/oidc/session`);
  expect(response.status).toBe(200);
  return response.json();
};

const createTeam = async (app: App, name: string) => {
  const response = await fetch(`${app.origin}/api/team/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password: TEAM_PASSWORD, facilitatorEmail: 'lead@example.org' })
  });
  expect(response.status).toBe(201);
  return response.json() as Promise<{ team: Json; sessionToken: string }>;
};

const inviteCredentialOf = async (app: App, teamId: string, sessionToken: string) => {
  const response = await fetch(`${app.origin}/api/team/${teamId}/invite-credential`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken })
  });
  return (await response.json()).inviteCredential as string;
};

const teamLogin = async (app: App, body: Json) => {
  const response = await fetch(`${app.origin}/api/team/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
};

const setRoster = async (app: App, teamId: string, sessionToken: string, members: Json[]) => {
  const response = await fetch(`${app.origin}/api/team/${teamId}/members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken, members, archivedMembers: [] })
  });
  expect(response.status).toBe(200);
};

describe('single sign-on off (OIDC_ENABLED unset)', () => {
  let app: App;
  beforeAll(async () => {
    app = await startApp({ env: {}, name: 'off' });
  });
  afterAll(() => app.close());

  it('says it is off, sends a sign-in back to the application, and refuses the POST routes', async () => {
    const browser = createBrowser();
    expect(await session(app, browser)).toEqual({ enabled: false });

    const login = await browser.request(`${app.origin}/api/auth/oidc/login`);
    expect(login.status).toBe(302);
    // A path: the browser resolves it against the address it is on.
    expect(login.headers.get('location')).toBe('/?sso=error&reason=disabled');
    expect(browser.jar.size).toBe(0);

    const enter = await postJson(browser, `${app.origin}/api/auth/oidc/enter`, { teamId: 'x' });
    expect(enter.status).toBe(404);
    expect(await enter.json()).toEqual({ error: 'sso_disabled' });
    expect(app.log.error).not.toHaveBeenCalled();
  });

  it('keeps the team login as it was, its token now saying how the session was opened', async () => {
    const { team, sessionToken } = await createTeam(app, 'Off Team');
    expect(app.tokenService.validateSessionToken(sessionToken)).toMatchObject({ teamId: team.id, via: 'team-password' });

    const byPassword = await teamLogin(app, { teamName: 'Off Team', password: TEAM_PASSWORD });
    expect(byPassword.status).toBe(200);
    expect(app.tokenService.validateSessionToken(byPassword.body.sessionToken)).toMatchObject({ via: 'team-password' });

    const credential = await inviteCredentialOf(app, team.id, sessionToken);
    const byInvite = await teamLogin(app, { teamName: 'Off Team', inviteCredential: credential });
    expect(byInvite.status).toBe(200);
    expect(app.tokenService.validateSessionToken(byInvite.body.sessionToken)).toMatchObject({ via: 'invite' });
  });

  it('shows a configured company directory to nobody, since nobody can be signed in', async () => {
    const { team, sessionToken } = await createTeam(app, 'Off Directory Team');
    const status = await postJson(createBrowser(), `${app.origin}/api/directory/status`, { teamId: team.id, sessionToken });
    expect(await status.json()).toEqual({ available: false });
  });
});

describe('single sign-on asked for, but unable to run', () => {
  it('stays off, with one line naming the missing value and never the secret', async () => {
    const tokenService = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: undefined, tokenSecret: SECRET });
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const sso = createSingleSignOn({ env: { OIDC_ENABLED: 'true', OIDC_CLIENT_ID: 'x', OIDC_CLIENT_SECRET: 'top-secret-value' }, tokenService, log });
    expect(sso).toEqual({ config: { enabled: false }, service: null });
    expect(log.error).toHaveBeenCalledWith('[SSO] OIDC_ENABLED is true, but OIDC_ISSUER_URL is missing: single sign-on stays off');
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('top-secret-value');
  });

  it('refuses to run on the templates\' example secret, which would let anyone forge a sign-in', () => {
    const tokenService = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: undefined, tokenSecret: 'change-me' });
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    expect(createSingleSignOn({ env: providerEnv(), tokenService, log }).service).toBeNull();
    expect(log.error.mock.calls[0][0]).toMatch(/SESSION_TOKEN_SECRET/);
  });
});

describe('single sign-on on', () => {
  let app: App;
  beforeAll(async () => {
    app = await startApp({ name: 'on' });
  });
  afterAll(() => app.close());

  it('sends the browser to the provider with PKCE, state and nonce, behind an HttpOnly flow cookie', async () => {
    const browser = createBrowser();
    const start = await browser.request(`${app.origin}/api/auth/oidc/login`);
    expect(start.status).toBe(302);
    expect(start.headers.get('cache-control')).toBe('no-store');
    const authorization = new URL(start.headers.get('location') as string);
    expect(`${authorization.origin}${authorization.pathname}`).toBe(`${provider.issuer}/protocol/openid-connect/auth`);
    expect(Object.fromEntries(authorization.searchParams)).toMatchObject({
      client_id: provider.clientId,
      response_type: 'code',
      redirect_uri: `${app.origin}/api/auth/oidc/callback`,
      scope: 'openid profile email',
      code_challenge_method: 'S256'
    });
    for (const parameter of ['state', 'nonce', 'code_challenge']) {
      expect(authorization.searchParams.get(parameter)).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    }
    const flowCookie = browser.setCookies.find((line) => line.startsWith('rg-sso-flow='));
    expect(flowCookie).toMatch(/; Max-Age=600;/);
    expect(flowCookie).toMatch(/; Path=\//);
    expect(flowCookie).toMatch(/; HttpOnly/);
    expect(flowCookie).toMatch(/; SameSite=Lax/);
    // Sealed: nothing a reader of the cookie learns, not even the state.
    expect(decodeURIComponent(browser.jar.get('rg-sso-flow') as string)).not.toContain(authorization.searchParams.get('state'));
  });

  it('signs in, finds no team yet, and links the teams opened with their own access', async () => {
    const alice = createBrowser();
    const landing = await signIn(app, alice, 'alice');
    expect(landing.href).toBe(`${app.origin}/?sso=signed-in`);
    expect(alice.jar.has('rg-sso-flow')).toBe(false);
    const identityCookie = alice.setCookies.find((line) => line.startsWith('rg-sso='));
    expect(identityCookie).toMatch(/; Max-Age=43200;/);
    expect(identityCookie).toMatch(/; HttpOnly/);
    // The token exchange authenticated the client the configured way.
    expect(provider.calls.token.at(-1)).toMatchObject({ grantType: 'authorization_code', hasClientSecret: false });
    expect(provider.calls.token.at(-1)?.authorization).toMatch(/^Basic /);

    expect(await session(app, alice)).toEqual({
      enabled: true,
      providerName: 'Test SSO',
      autoLogin: false,
      user: { name: 'Alice Martin', email: 'alice@example.org' },
      teams: []
    });

    // The team password: a facilitator link.
    const { team, sessionToken } = await createTeam(app, 'Platform');
    const linked = await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken });
    expect(linked.status).toBe(200);
    expect(await linked.json()).toMatchObject({
      linked: true,
      changed: true,
      role: 'facilitator',
      teams: [{ teamId: team.id, teamName: 'Platform', role: 'facilitator', status: 'ok' }]
    });
    expect(app.recorded).toContainEqual(expect.objectContaining({
      action: SECURITY_ACTIONS.TEAM_SSO_LINK,
      actor: `sso:${FAKE_OIDC_USERS.alice.sub}`,
      outcome: 'success',
      target: team.id,
      detail: { role: 'facilitator', credential: 'team-password' }
    }));

    // Linking again changes nothing and records nothing.
    const again = await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken });
    expect(await again.json()).toMatchObject({ changed: false, role: 'facilitator' });
    expect(app.recorded.filter((event) => event.action === SECURITY_ACTIONS.TEAM_SSO_LINK)).toHaveLength(1);

    // The record: who, and the link with the team's epoch; nothing secret.
    const record = await app.dataStore.loadSsoIdentity(ssoIdentityId(provider.issuer, FAKE_OIDC_USERS.alice.sub));
    expect(record).toMatchObject({
      v: 1,
      issuer: provider.issuer,
      subject: FAKE_OIDC_USERS.alice.sub,
      name: 'Alice Martin',
      email: 'alice@example.org',
      teams: { [team.id]: { role: 'facilitator', sessionEpoch: '0' } }
    });

    // The next sign-in, in another browser, opens the team without its password.
    const elsewhere = createBrowser();
    await signIn(app, elsewhere, 'alice');
    expect((await session(app, elsewhere)).teams).toEqual([{ teamId: team.id, teamName: 'Platform', role: 'facilitator', status: 'ok' }]);
    const entered = await postJson(elsewhere, `${app.origin}/api/auth/oidc/enter`, { teamId: team.id });
    expect(entered.status).toBe(200);
    const opened = await entered.json();
    expect(opened).toMatchObject({ role: 'facilitator', memberId: null, team: { id: team.id, name: 'Platform' } });
    expect(opened.team.passwordHash).toBeUndefined();
    expect(app.tokenService.validateSessionToken(opened.sessionToken)).toMatchObject({ teamId: team.id, via: 'sso', role: 'facilitator' });
    // The facilitator seat: it writes the team's agreements.
    const agreement = await fetch(`${app.origin}/api/team/${team.id}/agreements/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: opened.sessionToken, text: 'Start on time' })
    });
    expect(agreement.status).toBe(200);
    // The token it answers is a team session token like a login's.
    const read = await fetch(`${app.origin}/api/team/${team.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: opened.sessionToken })
    });
    expect(read.status).toBe(200);
  });

  it('links a participant through an invitation link, never as the facilitator', async () => {
    const { team, sessionToken: facilitatorToken } = await createTeam(app, 'Mobile');
    await setRoster(app, team.id, facilitatorToken, [
      team.members[0],
      { id: 'member-bob', name: 'Bob', color: 'bg-sky-500', role: 'participant' }
    ]);
    const credential = await inviteCredentialOf(app, team.id, facilitatorToken);
    const invited = await teamLogin(app, { teamName: 'Mobile', inviteCredential: credential });
    const inviteToken = invited.body.sessionToken;

    const bob = createBrowser();
    await signIn(app, bob, 'bob');

    // An invitation is not the team password.
    const asFacilitator = await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: inviteToken });
    expect(asFacilitator.status).toBe(403);
    expect(await asFacilitator.json()).toEqual({ error: 'sso_password_required' });
    // Nor is the facilitator's row a member an invitation can claim.
    const asFacilitatorRow = await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: inviteToken, memberId: team.members[0].id });
    expect(asFacilitatorRow.status).toBe(403);
    // A member who is not on the roster.
    const stranger = await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: inviteToken, memberId: 'member-nobody' });
    expect(stranger.status).toBe(404);

    const linked = await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: inviteToken, memberId: 'member-bob' });
    expect(linked.status).toBe(200);
    expect(await linked.json()).toMatchObject({ role: 'participant', teams: [{ teamId: team.id, role: 'participant', status: 'ok' }] });

    const entered = await (await postJson(bob, `${app.origin}/api/auth/oidc/enter`, { teamId: team.id })).json();
    expect(entered).toMatchObject({ role: 'participant', memberId: 'member-bob' });
    // A participant's link opens no facilitator seat: the token says so, and
    // the team's agreements stay the facilitator's.
    expect(app.tokenService.validateSessionToken(entered.sessionToken)).toMatchObject({ teamId: team.id, via: 'sso', role: 'participant' });
    const agreement = await fetch(`${app.origin}/api/team/${team.id}/agreements/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: entered.sessionToken, text: 'No meetings on Friday' })
    });
    expect(agreement.status).toBe(403);
    expect(await agreement.json()).toEqual({ error: 'agreements_forbidden' });

    // A token of another team proves nothing about this one.
    const other = await createTeam(app, 'Other');
    const crossed = await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: other.sessionToken });
    expect(crossed.status).toBe(401);
  });

  it('keeps a facilitator link when its owner opens an invitation link of the same team', async () => {
    const { team, sessionToken } = await createTeam(app, 'Keep Facilitator');
    await setRoster(app, team.id, sessionToken, [team.members[0], { id: 'member-alice', name: 'Alice', color: 'bg-sky-500', role: 'participant' }]);
    const alice = createBrowser();
    await signIn(app, alice, 'alice');
    await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken });

    const credential = await inviteCredentialOf(app, team.id, sessionToken);
    const inviteToken = (await teamLogin(app, { teamName: 'Keep Facilitator', inviteCredential: credential })).body.sessionToken;
    const asParticipant = await (await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: inviteToken, memberId: 'member-alice' })).json();
    expect(asParticipant).toMatchObject({ changed: false, role: 'facilitator' });
  });

  it('retires every link of a team whose password changed, until it is linked again', async () => {
    const { team, sessionToken } = await createTeam(app, 'Rotating');
    await setRoster(app, team.id, sessionToken, [team.members[0], { id: 'member-bob', name: 'Bob', color: 'bg-sky-500', role: 'participant' }]);
    const alice = createBrowser();
    const bob = createBrowser();
    await signIn(app, alice, 'alice');
    await signIn(app, bob, 'bob');
    await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken });
    const credential = await inviteCredentialOf(app, team.id, sessionToken);
    const inviteToken = (await teamLogin(app, { teamName: 'Rotating', inviteCredential: credential })).body.sessionToken;
    await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: inviteToken, memberId: 'member-bob' });

    const rotated = await fetch(`${app.origin}/api/team/${team.id}/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: TEAM_PASSWORD, newPassword: 'another-long-password' })
    });
    expect(rotated.status).toBe(200);
    const { sessionToken: newToken } = await rotated.json();
    expect(app.tokenService.validateSessionToken(newToken)).toMatchObject({ via: 'team-password' });

    const statusOf = async (browser: ReturnType<typeof createBrowser>) =>
      (await session(app, browser)).teams.find((entry: Json) => entry.teamId === team.id)?.status;
    expect(await statusOf(alice)).toBe('revoked');
    expect(await statusOf(bob)).toBe('revoked');
    const refused = await postJson(alice, `${app.origin}/api/auth/oidc/enter`, { teamId: team.id });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'sso_link_revoked' });
    // The old session token cannot link it again either.
    expect((await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken })).status).toBe(401);

    // The new password links it again; the participant needs a new invitation.
    await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken: newToken });
    expect(await statusOf(alice)).toBe('ok');
    expect(await statusOf(bob)).toBe('revoked');
  });

  it('closes a participant link when the member leaves the roster, and forgets the links of a deleted team', async () => {
    const { team, sessionToken } = await createTeam(app, 'Roster');
    await setRoster(app, team.id, sessionToken, [team.members[0], { id: 'member-bob', name: 'Bob', color: 'bg-sky-500', role: 'participant' }]);
    const bob = createBrowser();
    await signIn(app, bob, 'bob');
    await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken, memberId: 'member-bob' });

    await setRoster(app, team.id, sessionToken, [team.members[0]]);
    expect((await session(app, bob)).teams.find((entry: Json) => entry.teamId === team.id)).toMatchObject({ status: 'member_removed' });
    const refused = await postJson(bob, `${app.origin}/api/auth/oidc/enter`, { teamId: team.id });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'sso_member_removed' });

    const deleted = await fetch(`${app.origin}/api/team/${team.id}/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken })
    });
    expect(deleted.status).toBe(200);
    expect((await session(app, bob)).teams.some((entry: Json) => entry.teamId === team.id)).toBe(false);
    const stored = await app.dataStore.loadSsoIdentity(ssoIdentityId(provider.issuer, FAKE_OIDC_USERS.bob.sub));
    expect(Object.keys(stored?.teams ?? {})).not.toContain(team.id);
  });

  it('removes a team from a person\'s teams, and the record with the last one', async () => {
    const carolBrowser = createBrowser();
    await signIn(app, carolBrowser, 'carol');
    const { team, sessionToken } = await createTeam(app, 'Only Team');
    await postJson(carolBrowser, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken });
    const identityId = ssoIdentityId(provider.issuer, FAKE_OIDC_USERS.carol.sub);
    expect(await app.dataStore.loadSsoIdentity(identityId)).not.toBeNull();

    const unlinked = await postJson(carolBrowser, `${app.origin}/api/auth/oidc/unlink`, { teamId: team.id });
    expect(await unlinked.json()).toEqual({ unlinked: true, teams: [] });
    expect(await app.dataStore.loadSsoIdentity(identityId)).toBeNull();
    expect(app.recorded).toContainEqual(expect.objectContaining({
      action: SECURITY_ACTIONS.TEAM_SSO_UNLINK,
      actor: `sso:${FAKE_OIDC_USERS.carol.sub}`,
      target: team.id,
      detail: { role: 'facilitator' }
    }));
    expect((await postJson(carolBrowser, `${app.origin}/api/auth/oidc/enter`, { teamId: team.id })).status).toBe(404);
  });

  it('completes a profile the ID token leaves out from the UserInfo endpoint', async () => {
    const browser = createBrowser();
    const before = provider.calls.userinfo;
    await signIn(app, browser, 'carol');
    expect(provider.calls.userinfo).toBe(before + 1);
    expect((await session(app, browser)).user).toEqual({ name: 'Carol Nguyen', email: 'carol@example.org' });
  });

  // *Email addresses*: the provider's address is stored under the rule every
  // stored address follows (`utils/emailAddress.js`), cleaned, and kept only
  // when it is one valid address; otherwise UserInfo is asked, as for none.
  it('keeps the provider\'s email address only as one clean, valid address', async () => {
    try {
      provider.overrideIdToken((claims: Json) => ({ ...claims, email: '"Alice Martin" <Alice.Martin@Example.ORG>;' }));
      const pasted = createBrowser();
      await signIn(app, pasted, 'alice');
      expect((await session(app, pasted)).user).toEqual({ name: 'Alice Martin', email: 'alice.martin@example.org' });

      provider.overrideIdToken((claims: Json) => ({ ...claims, email: 'alice at example' }));
      const before = provider.calls.userinfo;
      const invalid = createBrowser();
      await signIn(app, invalid, 'alice');
      expect(provider.calls.userinfo).toBe(before + 1);
      expect((await session(app, invalid)).user).toEqual({ name: 'Alice Martin', email: 'alice@example.org' });
    } finally {
      provider.overrideIdToken(null);
    }
  });

  // A team credential says nothing about who holds it: anyone who reaches the
  // application creates a team in one request.
  it('lets only a person it signed in search the company directory, and no longer once they sign out', async () => {
    const { team, sessionToken } = await createTeam(app, 'Directory Search Team');
    const browser = createBrowser();
    const ask = async (path: string) => {
      const response = await postJson(browser, `${app.origin}/api/directory/${path}`, { teamId: team.id, sessionToken, query: 'keller' });
      return { status: response.status, body: await response.json() };
    };
    app.directorySearch.mockClear();
    expect(await ask('status')).toEqual({ status: 200, body: { available: false } });
    expect(await ask('search')).toEqual({ status: 403, body: { error: 'directory_forbidden' } });

    await signIn(app, browser, 'alice');
    expect(await ask('status')).toEqual({ status: 200, body: { available: true } });
    expect(await ask('search')).toEqual({ status: 200, body: { people: [{ name: 'Bob Keller', email: 'bob@example.org' }] } });

    await postJson(browser, `${app.origin}/api/auth/oidc/logout`, {});
    expect(await ask('search')).toEqual({ status: 403, body: { error: 'directory_forbidden' } });
    expect(app.directorySearch).toHaveBeenCalledTimes(1);
  });

  it('signs out of the application, leaving the provider alone unless asked', async () => {
    const browser = createBrowser();
    await signIn(app, browser, 'alice');
    const out = await postJson(browser, `${app.origin}/api/auth/oidc/logout`, {});
    expect(await out.json()).toEqual({ signedOut: true, endSessionUrl: null });
    expect(browser.jar.has('rg-sso')).toBe(false);
    expect((await session(app, browser)).user).toBeNull();
  });

  // *Signing out*: another site can make the browser post here without a
  // preflight, as long as the body is not JSON. Counted before they were
  // refused, such posts used up the address's budget, and past it the
  // sign-out itself was refused with the identity cookie kept. Refused before
  // any count, and with a budget of its own, the sign-out still ends it.
  it('signs out however many posts another site or the address\'s own writes sent first', async () => {
    const limited = await startApp({ name: 'write-budget', writeLimiterMax: 2 });
    try {
      const browser = createBrowser();
      await signIn(limited, browser, 'alice');
      for (const route of ['logout', 'enter', 'link', 'unlink']) {
        for (let i = 0; i < 3; i += 1) {
          const forged = await browser.request(`${limited.origin}/api/auth/oidc/${route}`, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain' },
            body: '{}'
          });
          expect(forged.status, `${route} #${i + 1}`).toBe(415);
        }
      }
      // The address's own writes are counted, and refused past the budget...
      for (let i = 0; i < 2; i += 1) {
        expect((await postJson(browser, `${limited.origin}/api/auth/oidc/enter`, { teamId: 'team-none' })).status).toBe(404);
      }
      expect((await postJson(browser, `${limited.origin}/api/auth/oidc/enter`, { teamId: 'team-none' })).status).toBe(429);
      // ...and the sign-out, on a budget of its own, still ends the sign-in.
      const out = await postJson(browser, `${limited.origin}/api/auth/oidc/logout`, {});
      expect(out.status).toBe(200);
      expect(browser.jar.has('rg-sso')).toBe(false);
      expect((await session(limited, browser)).user).toBeNull();
    } finally {
      await limited.close();
    }
  });
});

describe('a sign-in that does not complete ends on the application, not signed in', () => {
  let app: App;
  beforeAll(async () => {
    app = await startApp({ name: 'failures' });
  });
  afterAll(() => app.close());
  beforeEach(() => {
    provider.overrideIdToken(null);
    provider.failTokenEndpoint(null);
  });

  const toCallback = async (browser: ReturnType<typeof createBrowser>, username: string) => {
    provider.setNextUser(username);
    const start = await browser.request(`${app.origin}/api/auth/oidc/login`);
    const atProvider = await browser.request(start.headers.get('location') as string);
    provider.setNextUser(null);
    return atProvider.headers.get('location') as string;
  };

  const expectError = async (browser: ReturnType<typeof createBrowser>, callbackUrl: string, reason: string) => {
    const callback = await browser.request(callbackUrl);
    expect(callback.status).toBe(302);
    expect(callback.headers.get('location')).toBe(`/?sso=error&reason=${reason}`);
    expect(browser.jar.has('rg-sso')).toBe(false);
    expect(browser.jar.has('rg-sso-flow')).toBe(false);
  };

  it('refuses an answer opened in another browser (no flow cookie)', async () => {
    const callbackUrl = await toCallback(createBrowser(), 'alice');
    await expectError(createBrowser(), callbackUrl, 'expired');
  });

  it('refuses an answer meant for another sign-in (state)', async () => {
    const browser = createBrowser();
    const callbackUrl = new URL(await toCallback(browser, 'alice'));
    callbackUrl.searchParams.set('state', 'not-this-one');
    await expectError(browser, callbackUrl.href, 'expired');
  });

  it('uses each answer once', async () => {
    const browser = createBrowser();
    const callbackUrl = await toCallback(browser, 'alice');
    expect((await browser.request(callbackUrl)).headers.get('location')).toBe('/?sso=signed-in');
    await browser.request(`${app.origin}/api/auth/oidc/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await expectError(browser, callbackUrl, 'expired');
  });

  it('says the person cancelled at the provider', async () => {
    const browser = createBrowser();
    const start = await browser.request(`${app.origin}/api/auth/oidc/login`);
    const authorization = new URL(start.headers.get('location') as string);
    const cancelled = await fetch(authorization.href.split('?')[0], {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...Object.fromEntries(authorization.searchParams), action: 'cancel' }),
      redirect: 'manual'
    });
    await expectError(browser, cancelled.headers.get('location') as string, 'denied');
  });

  it('refuses an ID token whose nonce, audience or issuer is not this sign-in\'s', async () => {
    for (const rewrite of [
      (claims: Json) => ({ ...claims, nonce: 'another-nonce' }),
      (claims: Json) => ({ ...claims, aud: 'another-client' }),
      (claims: Json) => ({ ...claims, iss: 'https://evil.example/realms/x' }),
      (claims: Json) => ({ ...claims, exp: Math.floor(Date.now() / 1000) - 3600 })
    ]) {
      const browser = createBrowser();
      const callbackUrl = await toCallback(browser, 'alice');
      provider.overrideIdToken(rewrite);
      await expectError(browser, callbackUrl, 'failed');
      provider.overrideIdToken(null);
    }
  });

  // Entra ID and Azure AD B2C: openid-client accepts a discovered issuer that
  // is not the configured URL (a tenant named by its domain, `organizations`),
  // and the ID token then names the tenant's id. Refused at the callback, with
  // both issuers in the log, rather than answered as a sign-in whose cookie
  // every later request refuses.
  it('refuses a sign-in from an issuer the configuration does not name, and says which', async () => {
    const tenantIssuer = 'https://login.microsoftonline.com/0f0e0d0c-0b0a-4000-8000-000000000000/v2.0';
    const tenant = await startApp({
      name: 'tenant',
      adjustSso: (sso) => {
        const service = sso.service as NonNullable<SingleSignOn['service']>;
        return {
          ...sso,
          service: {
            ...service,
            completeLogin: async (input: Parameters<typeof service.completeLogin>[0]) => ({ ...(await service.completeLogin(input)), issuer: tenantIssuer })
          }
        };
      }
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const browser = createBrowser();
      provider.setNextUser('alice');
      const start = await browser.request(`${tenant.origin}/api/auth/oidc/login`);
      const atProvider = await browser.request(start.headers.get('location') as string);
      provider.setNextUser(null);
      const callback = await browser.request(atProvider.headers.get('location') as string);
      expect(callback.headers.get('location')).toBe('/?sso=error&reason=failed');
      expect(browser.jar.has('rg-sso')).toBe(false);
      const logged = warn.mock.calls.flat().join(' ');
      expect(logged).toContain(tenantIssuer);
      expect(logged).toContain(provider.issuer);
    } finally {
      warn.mockRestore();
      await tenant.close();
    }
  });

  it('says so when the provider refuses the code', async () => {
    const browser = createBrowser();
    const callbackUrl = await toCallback(browser, 'alice');
    provider.failTokenEndpoint({ status: 400, error: 'invalid_grant' });
    await expectError(browser, callbackUrl, 'failed');
  });

  it('says the provider is unavailable when it cannot be reached', async () => {
    const unreachable = await startApp({ name: 'unreachable', env: providerEnv({ OIDC_ISSUER_URL: 'http://127.0.0.1:9/realms/none' }) });
    try {
      const browser = createBrowser();
      const start = await browser.request(`${unreachable.origin}/api/auth/oidc/login`);
      expect(start.status).toBe(302);
      expect(start.headers.get('location')).toBe('/?sso=error&reason=unavailable');
      expect(browser.jar.size).toBe(0);
    } finally {
      await unreachable.close();
    }
  });
});

// What the 47.0 review's adversarial pass found at the edges.
describe('the edges', () => {
  let app: App;
  beforeAll(async () => {
    app = await startApp({ name: 'edges' });
  });
  afterAll(() => app.close());

  // A team row PostgreSQL's jsonb refuses (a lone surrogate, a NUL escape in
  // a team's text) fails its summary read: the links read the full record, as
  // the socket handlers' roster does, instead of answering 500 and hiding
  // every team of everyone linked to that one.
  it('lists a linked team whose summary cannot be read, from its full record', async () => {
    const alice = createBrowser();
    await signIn(app, alice, 'alice');
    const { team, sessionToken } = await createTeam(app, 'Unicode');
    expect((await postJson(alice, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken })).status).toBe(200);
    const refused = Object.assign(new Error('unsupported Unicode escape sequence'), { code: '22P05' });
    const summary = vi.spyOn(app.dataStore, 'loadTeamSummary').mockRejectedValue(refused);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect((await session(app, alice)).teams).toEqual([{ teamId: team.id, teamName: 'Unicode', role: 'facilitator', status: 'ok' }]);
    } finally {
      summary.mockRestore();
      warn.mockRestore();
    }
  });

  // The callback's `error` is whatever the address says, provider or not:
  // logged only when it is an OAuth error code, never as raw text a newline
  // could turn into forged log lines.
  it('never writes into the log a provider error it cannot vouch for', async () => {
    const browser = createBrowser();
    const start = await browser.request(`${app.origin}/api/auth/oidc/login`);
    const state = new URL(start.headers.get('location') as string).searchParams.get('state') as string;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const forged = new URLSearchParams({ state, iss: provider.issuer, error: 'oops\n[SSO] forged line' });
      const callback = await browser.request(`${app.origin}/api/auth/oidc/callback?${forged}`);
      expect(callback.headers.get('location')).toBe('/?sso=error&reason=failed');
      const logged = warn.mock.calls.flat().map(String).join(' ');
      expect(logged).not.toContain('forged');
      expect(logged).toContain('(invalid)');
    } finally {
      warn.mockRestore();
    }
  });

  // One record cannot grow without end: every /session reads each link's team.
  it('links no team past the cap of one person', async () => {
    const bob = createBrowser();
    await signIn(app, bob, 'bob');
    const identity = { issuer: provider.issuer, subject: FAKE_OIDC_USERS.bob.sub, name: 'Bob Keller', email: 'bob@example.org' };
    await app.dataStore.updateSsoIdentity(ssoIdentityId(provider.issuer, FAKE_OIDC_USERS.bob.sub), (current: object | null) => {
      let record = current;
      for (let index = 0; index < SSO_MAX_LINKS; index += 1) {
        record = withLink(record, { identity, teamId: `filler-${index}`, role: 'facilitator', sessionEpoch: '0', now: new Date().toISOString() }).record;
      }
      return record;
    });
    const { team, sessionToken } = await createTeam(app, 'One Too Many');
    const refused = await postJson(bob, `${app.origin}/api/auth/oidc/link`, { teamId: team.id, sessionToken });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'sso_link_limit' });
  });
});

describe('sign-ins past the rate limit', () => {
  // Top-level navigations: a page of JSON would be all the person sees.
  it('land on the login screen saying so', async () => {
    const limited = await startApp({ name: 'limited', flowLimiterMax: 1 });
    try {
      const browser = createBrowser();
      expect((await browser.request(`${limited.origin}/api/auth/oidc/login`)).status).toBe(302);
      const second = await browser.request(`${limited.origin}/api/auth/oidc/login`);
      expect(second.status).toBe(302);
      expect(second.headers.get('location')).toBe('/?sso=error&reason=unavailable');
      const callback = await browser.request(`${limited.origin}/api/auth/oidc/callback?state=x`);
      expect(callback.headers.get('location')).toBe('/?sso=error&reason=expired');
      const third = await browser.request(`${limited.origin}/api/auth/oidc/callback?state=x`);
      expect(third.headers.get('location')).toBe('/?sso=error&reason=unavailable');
    } finally {
      await limited.close();
    }
  });
});

describe('the cookies', () => {
  let app: App;
  beforeAll(async () => {
    app = await startApp({ name: 'cookies' });
  });
  afterAll(() => app.close());

  it('reads a name sent twice as no sign-in at all: one copy was planted', async () => {
    const alice = createBrowser();
    await signIn(app, alice, 'alice');
    const planted = await fetch(`${app.origin}/api/auth/oidc/session`, {
      headers: { cookie: `rg-sso=${alice.jar.get('rg-sso')}; rg-sso=${alice.jar.get('rg-sso')}` }
    });
    expect((await planted.json()).user).toBeNull();
  });

  it('never takes a team session token, or any other signed token, as a sign-in', async () => {
    const { sessionToken } = await createTeam(app, 'Token Kinds');
    const response = await fetch(`${app.origin}/api/auth/oidc/session`, { headers: { cookie: `rg-sso=${sessionToken}` } });
    expect((await response.json()).user).toBeNull();
  });

  it('refuses a POST that is not JSON, which another site could send with the cookie', async () => {
    const alice = createBrowser();
    await signIn(app, alice, 'alice');
    const form = await alice.request(`${app.origin}/api/auth/oidc/unlink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'teamId=x'
    });
    expect(form.status).toBe(415);
    expect(await form.json()).toEqual({ error: 'json_required' });
  });

  it('is __Host- and Secure when the application is served over HTTPS', async () => {
    const secure = await startApp({ name: 'secure', env: providerEnv({ OIDC_REDIRECT_URI: 'https://retro.example.test/api/auth/oidc/callback' }) });
    try {
      const browser = createBrowser();
      const start = await browser.request(`${secure.origin}/api/auth/oidc/login`);
      expect(new URL(start.headers.get('location') as string).searchParams.get('redirect_uri')).toBe('https://retro.example.test/api/auth/oidc/callback');
      const flowCookie = browser.setCookies.find((line) => line.startsWith('__Host-rg-sso-flow='));
      expect(flowCookie).toMatch(/; Path=\/;/);
      expect(flowCookie).toMatch(/; Secure/);
      expect(flowCookie).not.toMatch(/; Domain=/i);
    } finally {
      await secure.close();
    }
  });

  it('comes back to the reverse-proxy mount a sign-in started from', async () => {
    const proxied = await startApp({ name: 'proxied', env: { ...providerEnv(), PROXY_BASE_URL: 'https://tools.example.test/retrogemini/' } });
    // `fetch` will not send another Host: what a proxy that keeps it sends.
    const throughProxy = (path: string) => new Promise<{ location: string | undefined; setCookie: string[] }>((resolve, reject) => {
      const request = httpRequest(`${proxied.origin}${path}`, { headers: { host: 'tools.example.test' } }, (response) => {
        response.resume();
        resolve({ location: response.headers.location, setCookie: response.headers['set-cookie'] ?? [] });
      });
      request.on('error', reject);
      request.end();
    });
    try {
      const start = await throughProxy('/api/auth/oidc/login');
      expect(new URL(start.location as string).searchParams.get('redirect_uri'))
        .toBe('https://tools.example.test/retrogemini/api/auth/oidc/callback');
      expect(start.setCookie.some((line) => line.startsWith('__Host-rg-sso-flow=') && /; Secure/.test(line))).toBe(true);
      // The same request on the application's own address keeps its own.
      const native = await fetch(`${proxied.origin}/api/auth/oidc/login`, { redirect: 'manual' });
      expect(new URL(native.headers.get('location') as string).searchParams.get('redirect_uri'))
        .toBe(`${proxied.origin}/api/auth/oidc/callback`);

      const callback = await throughProxy('/api/auth/oidc/callback?code=x&state=y');
      // The mount's own path: the proxy's prefix, never the application's root.
      expect(callback.location).toBe('/retrogemini/?sso=error&reason=expired');
    } finally {
      await proxied.close();
    }
  });
});

// The automatic sign-in (51.0): the server only says it is asked for; the
// login screen decides when to leave for the provider (services/ssoService.ts).
describe('the automatic sign-in (OIDC_AUTO_LOGIN)', () => {
  it('is said to the browser, signed out and signed in alike', async () => {
    const app = await startApp({ name: 'auto-login', env: providerEnv({ OIDC_AUTO_LOGIN: 'true' }) });
    try {
      const browser = createBrowser();
      expect(await session(app, browser)).toEqual({ enabled: true, providerName: 'Test SSO', autoLogin: true, user: null, teams: [] });
      await signIn(app, browser, 'alice');
      expect(await session(app, browser)).toMatchObject({ enabled: true, autoLogin: true, user: { name: 'Alice Martin' } });
    } finally {
      await app.close();
    }
  });

  it('is never said when single sign-on is off', async () => {
    const app = await startApp({ name: 'auto-login-off', env: { OIDC_AUTO_LOGIN: 'true' } });
    try {
      expect(await session(app, createBrowser())).toEqual({ enabled: false });
    } finally {
      await app.close();
    }
  });
});

describe('signing out at the provider too (OIDC_PROVIDER_LOGOUT)', () => {
  it('answers the provider\'s end-session address, back to the application', async () => {
    const app = await startApp({ name: 'provider-logout', env: providerEnv({ OIDC_PROVIDER_LOGOUT: 'true' }) });
    try {
      const browser = createBrowser();
      await signIn(app, browser, 'alice');
      const out = await (await postJson(browser, `${app.origin}/api/auth/oidc/logout`, {})).json();
      const endSession = new URL(out.endSessionUrl);
      expect(`${endSession.origin}${endSession.pathname}`).toBe(`${provider.issuer}/protocol/openid-connect/logout`);
      expect(Object.fromEntries(endSession.searchParams)).toEqual({ client_id: provider.clientId, post_logout_redirect_uri: `${app.origin}/` });
    } finally {
      await app.close();
    }
  });

  // The header's Logout always sends the sign-out (a tab may not know of a
  // sign-in its browser holds): someone who opened their team with its
  // password, and never signed in here, stays in the application. Sent to the
  // provider, they would be asked to end their sign-in at every application
  // of the realm, or land on an error page on a network that cannot reach it.
  it('leaves the provider alone for someone who never signed in here', async () => {
    const app = await startApp({ name: 'provider-logout-none', env: providerEnv({ OIDC_PROVIDER_LOGOUT: 'true' }) });
    try {
      const browser = createBrowser();
      const out = await postJson(browser, `${app.origin}/api/auth/oidc/logout`, {});
      expect(out.status).toBe(200);
      expect(await out.json()).toEqual({ signedOut: true, endSessionUrl: null });
    } finally {
      await app.close();
    }
  });
});
