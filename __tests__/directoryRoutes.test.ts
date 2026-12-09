// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';
import { createTokenService } from '../server/services/sessionTokens.js';
import { createTeamService } from '../server/services/teamService.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { registerDirectoryRoutes } from '../server/routes/directoryRoutes.js';
import { DirectoryUnavailableError } from '../server/services/directoryService.js';

/**
 * The company directory's routes (`docs/agents/directory.md`), on the real
 * team routes, token service and SQLite store: who may search (a person single
 * sign-on signed in, never a team credential alone), what a search is refused
 * for, and how a directory that cannot answer ends. The directory and the
 * sign-in are stubs here: `directoryService.test.ts` holds what the directory
 * asks, and `oidcSignOn.test.ts` searches with the real sign-in cookie.
 */

const PG_ENV_KEYS = ['DATABASE_URL', 'POSTGRES_HOST', 'POSTGRESQL_SERVICE_HOST', 'POSTGRES_USER', 'POSTGRESQL_USER', 'POSTGRES_PASSWORD', 'POSTGRESQL_PASSWORD', 'POSTGRES_DB', 'POSTGRESQL_DATABASE', 'DATA_STORE_PATH'];
const SECRET = 'directory-routes-test-secret-0123456789abcdef';
const TEAM_PASSWORD = 'correct-horse-battery';
const PEOPLE = [{ name: 'Bob Keller', email: 'bob@example.org' }];
// The stub sign-in: a request carrying this cookie is someone single sign-on
// signed in (`registerOidcRoutes`' `identityOf` reads the real one).
const SIGNED_IN = 'test-sso=ada';
const signedInIdentity = (req: { headers: { cookie?: string } }) => (req.headers.cookie === SIGNED_IN ? { subject: 'ada' } : null);

type Json = Record<string, any>;

let dir: string;
const savedEnv: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const key of PG_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  dir = mkdtempSync(join(tmpdir(), 'retro-directory-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const startApp = async (directory: Json, { searchLimiterMax, ssoEnabled = true }: { searchLimiterMax?: number; ssoEnabled?: boolean } = {}) => {
  process.env.DATA_STORE_PATH = join(dir, `app-${Math.random().toString(36).slice(2)}.sqlite`);
  const dataStore = createDataStore({ rootDir: dir });
  await dataStore.initDatabase();
  const tokenService = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: undefined, tokenSecret: SECRET });
  const teamService = createTeamService({ dataStore, tokenService });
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
    securityEvents: { record: vi.fn(async () => undefined) }
  });
  registerDirectoryRoutes({ app, directory, teamService, ssoEnabled, signedInIdentity, ...(searchLimiterMax ? { searchLimiterMax } : {}) });
  const server: Server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: Json, { signedIn = false }: { signedIn?: boolean } = {}) => {
    const response = await fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(signedIn ? { cookie: SIGNED_IN } : {}) },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  return {
    post,
    tokenService,
    dataStore,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await dataStore.closeDatabase();
    }
  };
};

type App = Awaited<ReturnType<typeof startApp>>;

/** A team, and a session token for each way a session is opened. */
const teamWithSessions = async (app: App, name: string) => {
  const created = await app.post('/api/team/create', { name, password: TEAM_PASSWORD, facilitatorEmail: 'lead@example.org' });
  expect(created.status).toBe(201);
  const teamId = created.body.team.id as string;
  const credential = (await app.post(`/api/team/${teamId}/invite-credential`, { sessionToken: created.body.sessionToken })).body.inviteCredential;
  const byInvite = await app.post('/api/team/login', { teamName: name, inviteCredential: credential });
  expect(app.tokenService.validateSessionToken(byInvite.body.sessionToken)).toMatchObject({ via: 'invite' });
  const { sessionEpoch } = await app.dataStore.loadTeamAuthState(teamId);
  return {
    teamId,
    password: created.body.sessionToken as string,
    invite: byInvite.body.sessionToken as string,
    sso: app.tokenService.createSessionToken(teamId, null, { sessionEpoch, via: 'sso' }) as string,
    legacy: app.tokenService.createSessionToken(teamId, null, { sessionEpoch }) as string
  };
};

describe('a configured directory', () => {
  let app: App;
  let team: Awaited<ReturnType<typeof teamWithSessions>>;
  const search = vi.fn(async (_terms: string[]) => PEOPLE);

  beforeAll(async () => {
    app = await startApp({ enabled: true, provider: 'keycloak', search });
    team = await teamWithSessions(app, 'Directory Team');
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    search.mockClear();
    search.mockImplementation(async () => PEOPLE);
  });

  it('is searched by a person single sign-on signed in, whichever way their team session was opened', async () => {
    for (const sessionToken of [team.password, team.sso, team.invite, team.legacy]) {
      const status = await app.post('/api/directory/status', { teamId: team.teamId, sessionToken }, { signedIn: true });
      expect(status).toMatchObject({ status: 200, body: { available: true } });
      expect(status.headers.get('cache-control')).toBe('no-store');
      const found = await app.post('/api/directory/search', { teamId: team.teamId, sessionToken, query: ' Bob  Kel ' }, { signedIn: true });
      expect(found).toMatchObject({ status: 200, body: { people: PEOPLE } });
    }
    expect(search).toHaveBeenCalledTimes(4);
    expect(search).toHaveBeenLastCalledWith(['Bob', 'Kel']);
    // The password itself, as an older client sends it.
    const byPassword = await app.post('/api/directory/search', { teamId: team.teamId, password: TEAM_PASSWORD, query: 'bob' }, { signedIn: true });
    expect(byPassword).toMatchObject({ status: 200, body: { people: PEOPLE } });
  });

  // A team credential says nothing about who holds it: anyone who reaches the
  // application creates a team, and its password, in one request.
  it('is not shown to anyone single sign-on did not sign in, whatever team credential they hold', async () => {
    const fresh = await app.post('/api/team/create', { name: 'Created Moments Ago', password: TEAM_PASSWORD, facilitatorEmail: 'someone@example.net' });
    expect(fresh.status).toBe(201);
    for (const body of [
      ...[team.password, team.sso, team.invite, team.legacy].map((sessionToken) => ({ teamId: team.teamId, sessionToken })),
      { teamId: team.teamId, password: TEAM_PASSWORD },
      { teamId: fresh.body.team.id, sessionToken: fresh.body.sessionToken }
    ]) {
      expect(await app.post('/api/directory/status', body)).toMatchObject({ status: 200, body: { available: false } });
      expect(await app.post('/api/directory/search', { ...body, query: 'bob' }))
        .toMatchObject({ status: 403, body: { error: 'directory_forbidden' } });
    }
    expect(search).not.toHaveBeenCalled();
  });

  it('refuses whoever holds no credential of the team, saying nothing about the directory', async () => {
    const other = await teamWithSessions(app, 'Other Directory Team');
    for (const body of [
      { teamId: team.teamId, query: 'bob' },
      { teamId: team.teamId, sessionToken: 'forged', query: 'bob' },
      { teamId: team.teamId, password: 'wrong-password', query: 'bob' },
      // Another team's token does not open this one.
      { teamId: team.teamId, sessionToken: other.password, query: 'bob' }
    ]) {
      // Signed in or not: the search is made from a team session.
      for (const signedIn of [false, true]) {
        expect(await app.post('/api/directory/search', body, { signedIn })).toMatchObject({ status: 401, body: { error: 'unauthenticated' } });
        expect(await app.post('/api/directory/status', body, { signedIn })).toMatchObject({ status: 401, body: { error: 'unauthenticated' } });
      }
    }
    expect(search).not.toHaveBeenCalled();
  });

  it('sends nothing for a query too short to mean anyone', async () => {
    for (const query of ['b', '  ', '"*"', 42]) {
      expect(await app.post('/api/directory/search', { teamId: team.teamId, sessionToken: team.password, query }, { signedIn: true }))
        .toMatchObject({ status: 400, body: { error: 'query_too_short' } });
    }
    expect(search).not.toHaveBeenCalled();
  });

  it('says the directory cannot be reached when it fails, and never logs the query', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    search.mockImplementation(async () => {
      throw new DirectoryUnavailableError('directory answered 503');
    });
    const failed = await app.post('/api/directory/search', { teamId: team.teamId, sessionToken: team.password, query: 'Confidential Name' }, { signedIn: true });
    expect(failed).toMatchObject({ status: 502, body: { error: 'directory_unavailable' } });
    expect(warn).toHaveBeenCalledWith('[Directory] A search failed: directory answered 503');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Confidential');
    warn.mockRestore();
  });
});

describe('no directory configured', () => {
  it('says so to a session that could search one, after its credential', async () => {
    const app = await startApp({ enabled: false, provider: null, search: null });
    try {
      const team = await teamWithSessions(app, 'Plain Team');
      expect(await app.post('/api/directory/status', { teamId: team.teamId, sessionToken: team.password }, { signedIn: true }))
        .toMatchObject({ status: 200, body: { available: false } });
      expect(await app.post('/api/directory/search', { teamId: team.teamId, sessionToken: team.password, query: 'bob' }, { signedIn: true }))
        .toMatchObject({ status: 404, body: { error: 'directory_not_configured' } });
      expect(await app.post('/api/directory/search', { teamId: team.teamId, query: 'bob' }))
        .toMatchObject({ status: 401 });
    } finally {
      await app.close();
    }
  });
});

describe('the search budget', () => {
  it('counts every search per address, since each one reaches the organization\'s directory', async () => {
    const app = await startApp({ enabled: true, provider: 'scim', search: vi.fn(async () => PEOPLE) }, { searchLimiterMax: 2 });
    try {
      const team = await teamWithSessions(app, 'Busy Team');
      const ask = () => app.post('/api/directory/search', { teamId: team.teamId, sessionToken: team.password, query: 'bob' }, { signedIn: true });
      expect((await ask()).status).toBe(200);
      expect((await ask()).status).toBe(200);
      expect(await ask()).toMatchObject({ status: 429, body: { error: 'too_many_requests' } });
    } finally {
      await app.close();
    }
  });
});

describe('a directory configured without single sign-on', () => {
  it('says at startup that nobody can search it, and shows it to nobody', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = await startApp({ enabled: true, provider: 'graph', search: vi.fn(async () => PEOPLE) }, { ssoEnabled: false });
    try {
      expect(warn).toHaveBeenCalledWith('[Directory] Directory search needs single sign-on (OIDC_ENABLED=true): nobody can search the directory until it is on');
      const team = await teamWithSessions(app, 'No SSO Team');
      expect(await app.post('/api/directory/status', { teamId: team.teamId, sessionToken: team.password }))
        .toMatchObject({ status: 200, body: { available: false } });
    } finally {
      warn.mockRestore();
      await app.close();
    }
  });
});
