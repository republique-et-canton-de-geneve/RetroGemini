import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { AddressInfo } from 'net';
import { createTeamService } from '../server/services/teamService.js';
import { createTokenService } from '../server/services/sessionTokens.js';
import { createPublicOriginResolver } from '../server/services/publicOrigin.js';
import { hashPassword } from '../server/services/passwordHashing.js';
import { hashResetToken, pruneResetTokens } from '../server/services/security.js';
import { registerTeamRoutes } from '../server/routes/teamRoutes.js';
import { registerSuperAdminRoutes } from '../server/routes/superAdminRoutes.js';
import { registerPasswordResetRoutes } from '../server/routes/passwordResetRoutes.js';
import { registerOidcRoutes } from '../server/routes/oidcRoutes.js';
import { SECURITY_ACTIONS } from '../server/services/securityEvents.js';
import { SSO_IDENTITY_DELETE, ssoIdentityId } from '../server/services/ssoLinks.js';
import { JIRA_MOCK_CLOUD_EMAIL, JIRA_MOCK_CLOUD_TOKEN, startJiraMock, type JiraMock } from './helpers/jiraMock';
import { createTeamAuthStateDouble } from './helpers/teamAuthStateDouble';

/**
 * Audit H45, the wiring half — **every privileged route records what it did.**
 *
 * `securityEventLog.test.ts` proves the row survives a restart. This proves the
 * routes actually write one, which is the half that rots: a new privileged
 * endpoint added next year will not audit itself, and nothing but a test that
 * enumerates the actions will notice.
 *
 * The recorder here is a spy rather than the real log. The service is covered
 * on a real database next door, and what is at risk in *this* file is the call
 * site: whether the route records at all, whether it records the right outcome,
 * and whether it records the failure paths as well as the successes.
 *
 * The last test is the one to keep: it asserts that every action in
 * `SECURITY_ACTIONS` is reached by some route in this suite. A declared action
 * nobody emits is a hole in the trail that reads, from the constant list, like
 * coverage.
 */

const SUPER_ADMIN_PASSWORD = 'super-admin-secret';
const TEAM_PASSWORD = 'team-password-1';
const NEW_PASSWORD = 'team-password-2';
const TEAM_ID = 'team-1';
const OTHER_TEAM_ID = 'team-2';
// Single sign-on: a provider that is never called (link and unlink read only
// the identity cookie), and the person it signed in.
const SSO_ISSUER = 'https://sso.example.test/realms/audit';
const SSO_SUBJECT = 'audit-subject-1';
// The route rejects a token that is not 64 hex characters before it touches the
// store, so a made-up string never reaches the path under test.
const RESET_TOKEN = Buffer.from('audit-reset-token', 'utf8').toString('hex').padEnd(64, '0').slice(0, 64);

type Team = Record<string, unknown> & { id: string; name: string; passwordHash: string };
type Recorded = { action: string; actor: string; outcome: string; target?: string | null; ip?: string };

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

let teamPasswordHash = '';

const createMockDataStore = () => {
  const teams = new Map<string, Team>();
  const indexMap = new Map<string, string>();
  let meta: Record<string, unknown> = { resetTokens: [], orphanedFeedbacks: [] };
  let settings: Record<string, unknown> = {};
  // The Jira connection and the teams' sealed tokens live in rows of their own.
  let jiraSettings: Record<string, unknown> | null = null;
  const secrets = new Map<string, Record<string, unknown>>();
  // Single sign-on identities (`oidc-identity:{id}` rows).
  const identities = new Map<string, Record<string, unknown>>();
  const authState = createTeamAuthStateDouble((teamId) => teams.has(teamId));

  return {
    seed: (team: Team) => {
      teams.set(team.id, clone(team));
      indexMap.set(team.name.toLowerCase(), team.id);
    },
    seedResetToken: (entry: Record<string, unknown>) => {
      meta = { ...meta, resetTokens: [entry] };
    },
    seedFeedback: (teamId: string, feedback: Record<string, unknown>) => {
      const team = teams.get(teamId)!;
      team.teamFeedbacks = [...((team.teamFeedbacks as unknown[]) || []), clone(feedback)];
    },
    readTeam: (id: string) => teams.get(id),
    readSecret: (id: string) => secrets.get(id),
    seedJiraSettings: (next: Record<string, unknown>) => {
      jiraSettings = clone(next);
    },

    loadTeam: async (teamId: string) => {
      const team = teams.get(teamId);
      return team ? clone(team) : null;
    },
    loadAllTeams: async () => [...teams.values()].map(clone),
    // What the post-restore password pass reads: two fields per team.
    loadTeamPasswordHashes: async () => [...teams.values()].map((t) => ({
      id: t.id, passwordHash: typeof t.passwordHash === 'string' ? t.passwordHash : null
    })),
    loadAllTeamFeedbacks: async () => [],
    loadTeamSummaries: async () => [...teams.values()].map((t) => ({
      id: t.id, name: t.name, members: [], mergedFrom: (t.mergedFrom as unknown[]) || []
    })),
    loadTeamRaw: async (teamId: string) => {
      const team = teams.get(teamId);
      return team ? clone(team) : null;
    },
    atomicTeamSave: async (teamId: string, team: Team, expectedRev: number) => {
      if (teams.has(teamId) && expectedRev === 0) return { success: false };
      teams.set(teamId, clone(team));
      return { success: true, data: clone(team) };
    },
    loadPersistedData: async () => ({ teams: [...teams.values()].map(clone) }),
    savePersistedData: async () => undefined,
    deleteTeamRecord: async (teamId: string) => {
      teams.delete(teamId);
    },
    atomicTeamUpdate: authState.withRotation(async (teamId: string, updater: (team: Team) => Team | null) => {
      const existing = teams.get(teamId);
      if (!existing) return { success: false, error: 'team_not_found' };
      const updated = updater(clone(existing));
      if (!updated) return { success: true, team: clone(existing) };
      teams.set(teamId, clone(updated));
      return { success: true, team: clone(updated) };
    }),
    loadTeamIndex: async () => new Map(indexMap),
    atomicTeamIndexUpdate: async (updater: (index: Map<string, string>) => Map<string, string> | null) => {
      const next = updater(new Map(indexMap));
      if (!next) return new Map(indexMap);
      indexMap.clear();
      for (const [key, value] of next) indexMap.set(key, value);
      return new Map(indexMap);
    },
    loadMetaData: async () => clone(meta),
    atomicMetaUpdate: async (updater: (m: Record<string, unknown>) => Record<string, unknown> | null) => {
      const updated = updater(clone(meta));
      if (updated) meta = clone(updated);
      return { success: true };
    },
    loadGlobalSettings: async () => clone(settings),
    updateGlobalSettings: async (updater: (current: Record<string, unknown>) => Record<string, unknown> | null) => {
      const next = updater(clone(settings));
      if (next) settings = clone(next);
      return clone(settings);
    },
    loadSessionState: async () => null,
    teamExists: async (teamId: string) => teams.has(teamId),
    // Decision D3b: the session epoch every token check reads, rotated by the
    // password routes through `atomicTeamUpdate` below.
    loadTeamAuthState: authState.loadTeamAuthState,
    rotateTeamSessionEpoch: authState.rotateTeamSessionEpoch,
    loadTeamSummary: async (teamId: string) => {
      const team = teams.get(teamId);
      return team ? { id: team.id, name: team.name, members: [], jiraTarget: clone(team.jiraTarget ?? null) } : null;
    },
    loadJiraSettings: async () => (jiraSettings ? clone(jiraSettings) : null),
    saveJiraSettings: async (next: Record<string, unknown>) => {
      jiraSettings = clone(next);
    },
    loadTeamSecret: async (teamId: string) => (secrets.has(teamId) ? clone(secrets.get(teamId)) : null),
    saveTeamSecret: async (teamId: string, secret: Record<string, unknown>) => {
      secrets.set(teamId, clone(secret));
    },
    updateTeamSecret: async (teamId: string, updater: (row: Record<string, unknown>) => Record<string, unknown> | null) => {
      const current = secrets.get(teamId);
      const next = current ? updater(clone(current)) : null;
      if (next) secrets.set(teamId, clone(next));
      return Boolean(next);
    },
    deleteTeamSecret: async (teamId: string) => {
      secrets.delete(teamId);
    },
    loadSsoIdentity: async (identityId: string) => (identities.has(identityId) ? clone(identities.get(identityId)) : null),
    updateSsoIdentity: async (identityId: string, updater: (current: Record<string, unknown> | null) => unknown) => {
      const current = identities.has(identityId) ? clone(identities.get(identityId)) : null;
      const next = updater(current);
      if (next === SSO_IDENTITY_DELETE) {
        identities.delete(identityId);
        return null;
      }
      if (next) identities.set(identityId, clone(next as Record<string, unknown>));
      return identities.get(identityId) ?? null;
    }
  };
};

const createBackupService = () => ({
  // The download's archive (the real one is built from the store).
  buildArchive: vi.fn(async () => ({ data: Buffer.from('gz'), teamCount: 2, unrestorable: [] })),
  createBackup: vi.fn(async () => ({ id: 'backup-1', type: 'manual', teamCount: 2 })),
  createBackupOutcome: vi.fn(async () => ({ entry: { id: 'backup-1', type: 'manual', teamCount: 2 }, reason: null })),
  listBackups: vi.fn(async () => [{ id: 'backup-1' }]),
  getBackupConfig: vi.fn(() => ({ enabled: true, maxCount: 7 })),
  getBackupData: vi.fn(async () => ({ filename: 'backup-1.json.gz', data: Buffer.from('gz') })),
  restoreFromBackup: vi.fn(async () => ({ id: 'backup-1' })),
  readBackupArchive: vi.fn(async () => ({
    filename: 'backup-1.json.gz',
    data: { teams: [{ id: TEAM_ID, name: 'Archived name', passwordHash: 'archived', members: [], retrospectives: [] }] }
  })),
  importBackup: vi.fn(async (body: Buffer) => ({
    entry: { id: 'backup-imported', type: 'imported', teamCount: 1, sizeBytes: body.length },
    sha256: 'f'.repeat(64),
    compressed: false
  })),
  deleteBackup: vi.fn(async () => true),
  updateBackup: vi.fn(async (id: string) => ({ id }))
});

const buildApp = () => {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  const recorded: Recorded[] = [];
  const securityEvents = {
    record: vi.fn(async (req: { ip?: string }, event: Omit<Recorded, 'ip'>) => {
      recorded.push({ ...event, ip: req?.ip });
    })
  };

  const dataStore = createMockDataStore();
  dataStore.seed({ id: TEAM_ID, name: 'Platform Team', passwordHash: teamPasswordHash, members: [] });
  dataStore.seed({ id: OTHER_TEAM_ID, name: 'Platform Team (copy)', passwordHash: teamPasswordHash, members: [] });

  const tokenService = createTokenService({
    secureCompare: (a: string, b: string) => a === b,
    superAdminPassword: SUPER_ADMIN_PASSWORD,
    tokenSecret: 'security-event-audit-test-secret'
  });
  const teamService = createTeamService({ dataStore, tokenService });
  // Off, as most deployments under test; the summary e-mail turns it on.
  const mailerService: { smtpEnabled: boolean; mailer: unknown } = { smtpEnabled: false, mailer: null };
  const logService = { addServerLog: vi.fn(), getServerLogs: vi.fn(() => []), clearServerLogs: vi.fn() };
  const escapeHtml = (value: string) => String(value ?? '');

  registerTeamRoutes({
    app, dataStore, teamService, tokenService, mailerService, logService, escapeHtml, securityEvents
  });
  registerPasswordResetRoutes({
    app,
    dataStore,
    mailerService,
    escapeHtml,
    sanitizeEmailLink: (v: string) => v,
    hashResetToken,
    pruneResetTokens,
    publicOrigin: createPublicOriginResolver({ env: { PUBLIC_BASE_URL: 'https://retro.example.test/' } }),
    securityEvents
  });
  registerSuperAdminRoutes({
    app,
    io: { emit: vi.fn(), serverSideEmit: vi.fn(), fetchSockets: async () => [] },
    dataStore,
    tokenService,
    mailerService,
    logService,
    escapeHtml,
    superAdminPassword: SUPER_ADMIN_PASSWORD,
    sessionCache: { clear: vi.fn() },
    backupService: createBackupService(),
    aiService: {},
    serverRuntime: { multiPodAdapter: false },
    securityEvents
  });
  registerOidcRoutes({
    app,
    sso: {
      config: { enabled: true, issuer: new URL(SSO_ISSUER), providerName: 'SSO' },
      service: { flowLifetimeMs: 600_000, startLogin: vi.fn(), completeLogin: vi.fn(), endSessionUrl: vi.fn(async () => null) }
    },
    tokenService,
    teamService,
    dataStore,
    securityEvents,
    env: {}
  });

  return { app, dataStore, tokenService, recorded, securityEvents, mailerService };
};

const listen = async (app: express.Express) =>
  new Promise<{ baseUrl: string; close: () => Promise<void> }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((done) => server.close(() => done()))
      });
    });
  });

describe('H45 — every privileged route records a security event', () => {
  let baseUrl: string;
  let close: () => Promise<void>;
  let harness: ReturnType<typeof buildApp>;
  let teamToken: string;
  let consoleSpies: ReturnType<typeof vi.spyOn>[];
  // A Jira Cloud, so a token is checked for real and its credential carries
  // an email: both halves must stay out of every row.
  let jira: JiraMock;

  beforeAll(async () => {
    teamPasswordHash = await hashPassword(TEAM_PASSWORD);
    jira = await startJiraMock({ deployment: 'Cloud' });
  });

  afterAll(async () => {
    await jira.close();
  });

  beforeEach(async () => {
    consoleSpies = [
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
      vi.spyOn(console, 'info').mockImplementation(() => undefined)
    ];
    harness = buildApp();
    ({ baseUrl, close } = await listen(harness.app));
    teamToken = harness.tokenService.createSessionToken(TEAM_ID, null);
  });

  afterEach(async () => {
    await close();
    consoleSpies.forEach((spy) => spy.mockRestore());
  });

  const post = async (path: string, body: Record<string, unknown>, init: Parameters<typeof fetch>[1] = {}) =>
    fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...init
    });

  // The backup import takes a raw body behind header auth, like the uploaded
  // restore.
  const importFile = () =>
    fetch(`${baseUrl}/api/super-admin/backups/import`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-super-admin-password': SUPER_ADMIN_PASSWORD,
        'x-backup-label': encodeURIComponent('archive.json')
      },
      body: Buffer.from(JSON.stringify({ teams: [{ id: 'imported', name: 'Imported' }] }), 'utf8')
    });

  const events = () => harness.recorded;
  const eventFor = (action: string) => events().find((e) => e.action === action);

  // Single sign-on: the person's identity cookie, and a team session opened
  // with the team password (the only one that links a facilitator).
  const ssoCookie = () => `rg-sso=${harness.tokenService.createSsoIdentityToken({
    identityId: ssoIdentityId(SSO_ISSUER, SSO_SUBJECT), issuer: SSO_ISSUER, subject: SSO_SUBJECT, name: 'Audit Person', email: 'audit.person@example.org'
  })}`;
  const passwordSession = async () => harness.tokenService.createSessionToken(TEAM_ID, null, {
    sessionEpoch: (await harness.dataStore.loadTeamAuthState(TEAM_ID)).sessionEpoch,
    via: 'team-password'
  });
  const ssoPost = async (path: string, body: Record<string, unknown>) =>
    post(path, body, { headers: { 'content-type': 'application/json', cookie: ssoCookie() } });

  it('records a SUCCESSFUL super-admin authentication', async () => {
    const response = await post('/api/super-admin/verify', { password: SUPER_ADMIN_PASSWORD });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.SUPER_ADMIN_LOGIN)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success'
    });
  });

  it('records a FAILED super-admin authentication — the one most likely to be forgotten', async () => {
    const response = await post('/api/super-admin/verify', { password: 'wrong' });
    expect(response.status).toBe(401);

    expect(eventFor(SECURITY_ACTIONS.SUPER_ADMIN_LOGIN)).toMatchObject({
      actor: 'anonymous',
      outcome: 'failure'
    });
  });

  it('records the source IP on the row', async () => {
    await post('/api/super-admin/verify', { password: SUPER_ADMIN_PASSWORD });
    // Loopback, since the suite drives a real socket. What matters is that the
    // route passed the request through rather than dropping the field.
    expect(eventFor(SECURITY_ACTIONS.SUPER_ADMIN_LOGIN)?.ip).toBeTruthy();
  });

  it('records a team deletion, naming the team', async () => {
    const response = await post(`/api/team/${TEAM_ID}/delete`, { sessionToken: teamToken });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.TEAM_DELETE)).toMatchObject({
      outcome: 'success',
      target: TEAM_ID
    });
  });

  it('records a team rename through the team route', async () => {
    const response = await post(`/api/team/${TEAM_ID}/update`, {
      sessionToken: teamToken,
      updates: { name: 'Renamed Team' }
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.TEAM_RENAME)).toMatchObject({
      outcome: 'success',
      target: TEAM_ID
    });
  });

  it('does NOT record a rename when the update leaves the name alone', async () => {
    // Every dashboard edit — a member added, an action closed — goes through
    // this route. Recording each as a rename would bury the real ones.
    const response = await post(`/api/team/${TEAM_ID}/update`, {
      sessionToken: teamToken,
      updates: { members: [{ id: 'm1', name: 'Ada' }] }
    });
    expect(response.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.TEAM_RENAME)).toBeUndefined();
  });

  it('records a team rename through the super-admin route', async () => {
    const response = await post('/api/super-admin/rename-team', {
      password: SUPER_ADMIN_PASSWORD,
      teamId: TEAM_ID,
      newName: 'Admin Renamed'
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.TEAM_RENAME)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success',
      target: TEAM_ID
    });
  });

  it('records a team-side password change', async () => {
    const response = await post(`/api/team/${TEAM_ID}/password`, {
      password: TEAM_PASSWORD,
      newPassword: NEW_PASSWORD
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.TEAM_PASSWORD_CHANGE)).toMatchObject({
      outcome: 'success',
      target: TEAM_ID
    });
  });

  it('records a super-admin password reset of a team', async () => {
    const response = await post('/api/super-admin/update-password', {
      password: SUPER_ADMIN_PASSWORD,
      teamId: TEAM_ID,
      newPassword: NEW_PASSWORD
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.TEAM_PASSWORD_CHANGE)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success'
    });
  });

  it('records a password change made through a reset token', async () => {
    harness.dataStore.seedResetToken({
      teamId: TEAM_ID,
      tokenHash: hashResetToken(RESET_TOKEN),
      createdAt: 0,
      expiresAt: Date.now() + 60_000
    });

    const response = await post('/api/password-reset/confirm', {
      token: RESET_TOKEN,
      newPassword: NEW_PASSWORD
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.TEAM_PASSWORD_CHANGE)).toMatchObject({
      outcome: 'success',
      target: TEAM_ID
    });
  });

  it.each([
    ['/api/super-admin/backups/create', { label: 'checkpoint' }, SECURITY_ACTIONS.BACKUP_CREATE],
    ['/api/super-admin/backups/download', { backupId: 'backup-1' }, SECURITY_ACTIONS.BACKUP_DOWNLOAD],
    ['/api/super-admin/backups/restore', { backupId: 'backup-1' }, SECURITY_ACTIONS.BACKUP_RESTORE],
    ['/api/super-admin/backups/delete', { backupId: 'backup-1' }, SECURITY_ACTIONS.BACKUP_DELETE],
    ['/api/super-admin/backup', {}, SECURITY_ACTIONS.BACKUP_DOWNLOAD]
  ])('records %s as %s', async (path, body, action) => {
    const response = await post(path, { password: SUPER_ADMIN_PASSWORD, ...body });
    expect(response.status).toBe(200);

    expect(eventFor(action)).toMatchObject({ actor: 'super-admin', outcome: 'success' });
  });

  it('records an uploaded-archive restore', async () => {
    const archive = Buffer.from(JSON.stringify({ teams: [] }), 'utf8');
    const response = await fetch(`${baseUrl}/api/super-admin/restore`, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'x-super-admin-password': SUPER_ADMIN_PASSWORD
      },
      body: archive
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.BACKUP_RESTORE)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success'
    });
  });

  it('records an imported backup file, naming the new backup and the file by its digest', async () => {
    const response = await importFile();
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.BACKUP_IMPORT)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success',
      target: 'backup-imported',
      detail: { teamCount: 1, compressed: false, sha256: 'f'.repeat(64), label: 'archive.json' }
    });
  });

  it('records an AI reconfiguration without putting the API key in the row', async () => {
    const response = await post('/api/super-admin/update-ai-settings', {
      password: SUPER_ADMIN_PASSWORD,
      enabled: true,
      apiUrl: 'https://llm.internal.example/v1',
      apiKey: 'sk-secret-key-value',
      model: 'gpt-4'
    });
    expect(response.status).toBe(200);

    const event = eventFor(SECURITY_ACTIONS.AI_SETTINGS_UPDATE);
    expect(event).toMatchObject({ actor: 'super-admin', outcome: 'success' });
    expect(JSON.stringify(event)).not.toContain('sk-secret-key-value');
  });

  it('records the AI settings saved by the console and by a test, with what became of the key, never the key', async () => {
    const saved = await post('/api/super-admin/ai-settings/save', {
      password: SUPER_ADMIN_PASSWORD,
      enabled: true,
      apiUrl: 'https://llm.internal.example/v1',
      apiKey: 'sk-secret-key-value'
    });
    expect(saved.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.AI_SETTINGS_UPDATE)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success',
      detail: { enabled: true, apiUrl: 'https://llm.internal.example/v1', keyChange: 'set', route: 'save' }
    });

    // The previous console's Test saves the form it sends first: that save is
    // a reconfiguration like any other. (The test itself fails here: this
    // harness has no AI service.)
    events().length = 0;
    await post('/api/super-admin/test-ai', {
      password: SUPER_ADMIN_PASSWORD,
      apiUrl: 'https://llm.internal.example/v2',
      apiKey: ''
    });
    expect(eventFor(SECURITY_ACTIONS.AI_SETTINGS_UPDATE)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success',
      detail: { enabled: true, apiUrl: 'https://llm.internal.example/v2', keyChange: 'kept', route: 'test-ai' }
    });
    expect(JSON.stringify(harness.recorded)).not.toContain('sk-secret-key-value');
  });

  it('records a backup protected or unprotected, with what changed', async () => {
    const response = await post('/api/super-admin/backups/update', {
      password: SUPER_ADMIN_PASSWORD, backupId: 'backup-1', protected: false
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.BACKUP_UPDATE)).toMatchObject({
      actor: 'super-admin', outcome: 'success', target: 'backup-1', detail: { protected: false }
    });
  });

  it('records the banner every visitor reads, with its beginning', async () => {
    const banner = `Maintenance on Friday at 18:00. ${'More details. '.repeat(30)}`;
    const response = await post('/api/super-admin/info-message', { password: SUPER_ADMIN_PASSWORD, infoMessage: banner });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.INFO_MESSAGE_UPDATE)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success',
      detail: { cleared: false, length: banner.length, excerpt: banner.slice(0, 200) }
    });

    events().length = 0;
    await post('/api/super-admin/info-message', { password: SUPER_ADMIN_PASSWORD, infoMessage: '' });
    expect(eventFor(SECURITY_ACTIONS.INFO_MESSAGE_UPDATE)).toMatchObject({ detail: { cleared: true, length: 0 } });
  });

  it('records the notification address changed, never the address, and the new-team mail turned off', async () => {
    const address = await post('/api/super-admin/update-admin-email', {
      password: SUPER_ADMIN_PASSWORD, adminEmail: 'Someone.Else@Example.org'
    });
    expect(address.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.ADMIN_EMAIL_CHANGE)).toMatchObject({
      actor: 'super-admin', outcome: 'success', detail: { cleared: false }
    });
    expect(JSON.stringify(events()).toLowerCase()).not.toContain('someone.else');

    const notify = await post('/api/super-admin/update-notify-new-team', { password: SUPER_ADMIN_PASSWORD, notifyNewTeam: false });
    expect(notify.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.NEW_TEAM_NOTIFICATION_CHANGE)).toMatchObject({
      actor: 'super-admin', outcome: 'success', detail: { enabled: false }
    });
  });

  it('records an admin comment on a team’s feedback and its deletion, and nothing for an id that matches none', async () => {
    harness.dataStore.seedFeedback(TEAM_ID, { id: 'fb-1', title: 'Timer drifts', type: 'bug', status: 'pending' });

    const comment = await post('/api/super-admin/feedbacks/comment', {
      password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, feedbackId: 'fb-1', content: 'Fixed in the next release'
    });
    expect(comment.status).toBe(200);
    const { comment: stored } = await comment.json();
    expect(eventFor(SECURITY_ACTIONS.FEEDBACK_COMMENT)).toMatchObject({
      actor: 'super-admin', outcome: 'success', target: 'fb-1', detail: { teamId: TEAM_ID, commentId: stored.id, length: 25 }
    });

    const deleted = await post('/api/super-admin/feedbacks/delete', { password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, feedbackId: 'fb-1' });
    expect(deleted.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.FEEDBACK_DELETE)).toMatchObject({
      actor: 'super-admin', outcome: 'success', target: 'fb-1', detail: { teamId: TEAM_ID, from: 'team' }
    });

    events().length = 0;
    const again = await post('/api/super-admin/feedbacks/delete', { password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, feedbackId: 'fb-1' });
    expect(again.status).toBe(404);
    expect(eventFor(SECURITY_ACTIONS.FEEDBACK_DELETE)).toBeUndefined();
  });

  it('records the log viewer being cleared — the one action meant to remove evidence', async () => {
    // Not in H45's own list of events, and the omission would have been the
    // first thing a reviewer noticed. The row lands in the database, which the
    // clear does not touch, so it is still there when someone asks why the log
    // viewer is empty.
    const response = await post('/api/super-admin/clear-logs', { password: SUPER_ADMIN_PASSWORD });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.LOGS_CLEAR)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success'
    });
  });

  // As the console sends it: with the fingerprints of the preview it showed.
  const mergeTeams = async (body: Record<string, unknown>) => {
    const preview = await post('/api/super-admin/merge-teams/preview', {
      password: SUPER_ADMIN_PASSWORD, primaryTeamId: TEAM_ID, secondaryTeamId: OTHER_TEAM_ID
    });
    const { fingerprints } = await preview.json();
    return post('/api/super-admin/merge-teams', {
      password: SUPER_ADMIN_PASSWORD,
      primaryTeamId: TEAM_ID,
      secondaryTeamId: OTHER_TEAM_ID,
      expectedFingerprints: fingerprints,
      ...body
    });
  };

  it('records a team merge, naming both sources and the password choice, never a hash', async () => {
    const response = await mergeTeams({ name: 'Platform Team (merged)', passwordSource: 'primary', facilitatorEmail: '' });
    expect(response.status).toBe(201);
    const { team } = await response.json();

    const event = eventFor(SECURITY_ACTIONS.TEAM_MERGE);
    expect(event).toMatchObject({ actor: 'super-admin', outcome: 'success', target: team.id });
    expect(JSON.stringify(event)).toContain(OTHER_TEAM_ID);
    expect(JSON.stringify(event)).not.toContain(teamPasswordHash);
  });

  it('records a super-admin team deletion, with the snapshot it took first', async () => {
    const response = await post('/api/super-admin/delete-team', {
      password: SUPER_ADMIN_PASSWORD,
      teamId: OTHER_TEAM_ID,
      confirmName: 'Platform Team (copy)'
    });
    expect(response.status).toBe(200);

    const event = eventFor(SECURITY_ACTIONS.TEAM_DELETE);
    expect(event).toMatchObject({ actor: 'super-admin', outcome: 'success', target: OTHER_TEAM_ID });
    expect(JSON.stringify(event)).toContain('backup-1');
  });

  it('records a recovery-address change made with a team session token, without the address', async () => {
    const response = await post(`/api/team/${TEAM_ID}/update`, {
      sessionToken: teamToken,
      updates: { facilitatorEmail: 'Someone.Else@Example.org;' }
    });
    expect(response.status).toBe(200);

    const event = eventFor(SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE);
    expect(event).toMatchObject({ actor: `team:${TEAM_ID}`, outcome: 'success', target: TEAM_ID });
    expect((event as Recorded & { detail: unknown }).detail).toEqual({ cleared: false, credential: 'session-token' });
    expect(JSON.stringify(event)).not.toContain('someone.else');
  });

  it('records the credential that authenticated, not whether the body carried a password', async () => {
    // A valid token wins over any password sent beside it: an invite-link
    // holder must not be recorded as having typed the team password.
    const response = await post(`/api/team/${TEAM_ID}/update`, {
      sessionToken: teamToken,
      password: 'not-the-team-password',
      updates: { facilitatorEmail: 'someone.else@example.org' }
    });
    expect(response.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE)).toMatchObject({ detail: { credential: 'session-token' } });

    events().length = 0;
    await post(`/api/team/${TEAM_ID}/update`, { password: TEAM_PASSWORD, updates: { facilitatorEmail: 'third@example.org' } });
    expect(eventFor(SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE)).toMatchObject({ detail: { credential: 'team-password' } });
  });

  it('does not record a recovery address saved unchanged', async () => {
    await post(`/api/team/${TEAM_ID}/update`, { sessionToken: teamToken, updates: { facilitatorEmail: 'lead@example.org' } });
    events().length = 0;
    await post(`/api/team/${TEAM_ID}/update`, { sessionToken: teamToken, updates: { facilitatorEmail: ' LEAD@example.org ' } });
    expect(eventFor(SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE)).toBeUndefined();
  });

  it('records a recovery-address change made by the super admin', async () => {
    const set = await post('/api/super-admin/update-email', {
      password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, facilitatorEmail: 'new@example.org'
    });
    expect(set.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE)).toMatchObject({
      actor: 'super-admin', target: TEAM_ID, detail: { cleared: false }
    });

    events().length = 0;
    await post('/api/super-admin/update-email', { password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, facilitatorEmail: '' });
    expect(eventFor(SECURITY_ACTIONS.TEAM_RECOVERY_EMAIL_CHANGE)).toMatchObject({ detail: { cleared: true } });
  });

  // Sets the team's Jira token through the route, as the settings screen does.
  const setJiraToken = async () => {
    harness.dataStore.seedJiraSettings({ enabled: true, baseUrl: jira.url, allowSelfSignedCerts: false });
    return post(`/api/team/${TEAM_ID}/jira/token`, {
      sessionToken: teamToken,
      token: JIRA_MOCK_CLOUD_TOKEN,
      email: JIRA_MOCK_CLOUD_EMAIL
    });
  };
  const noJiraSecretIn = (rows: unknown) => {
    const text = JSON.stringify(rows);
    expect(text).not.toContain(JIRA_MOCK_CLOUD_TOKEN);
    expect(text).not.toContain(JIRA_MOCK_CLOUD_EMAIL);
  };

  it('records a team Jira token set and removed, with the credential used and never the token or the email', async () => {
    expect((await setJiraToken()).status).toBe(200);
    expect(harness.dataStore.readSecret(TEAM_ID)).toBeDefined();

    const removed = await post(`/api/team/${TEAM_ID}/jira/token/delete`, { sessionToken: teamToken });
    expect(removed.status).toBe(200);
    expect(harness.dataStore.readSecret(TEAM_ID)).toBeUndefined();

    const rows = events().filter((e) => e.action === SECURITY_ACTIONS.TEAM_JIRA_TOKEN_CHANGE);
    expect(rows).toEqual([
      expect.objectContaining({ actor: `team:${TEAM_ID}`, outcome: 'success', target: TEAM_ID, detail: { cleared: false, via: 'session-token' } }),
      expect.objectContaining({ actor: `team:${TEAM_ID}`, outcome: 'success', target: TEAM_ID, detail: { cleared: true, via: 'session-token' } })
    ]);
    noJiraSecretIn(events());
  });

  it('records the Jira connection being changed, with where tokens now go', async () => {
    const response = await post('/api/super-admin/update-jira-settings', {
      password: SUPER_ADMIN_PASSWORD,
      enabled: true,
      baseUrl: 'https://jira.internal.example/',
      allowSelfSignedCerts: true
    });
    expect(response.status).toBe(200);

    expect(eventFor(SECURITY_ACTIONS.JIRA_SETTINGS_UPDATE)).toMatchObject({
      actor: 'super-admin',
      outcome: 'success',
      detail: { enabled: true, baseUrl: 'https://jira.internal.example', allowSelfSignedCerts: true }
    });
  });

  it('records a team linked to a single sign-on and removed from it, never with a token', async () => {
    const sessionToken = await passwordSession();
    expect((await ssoPost('/api/auth/oidc/link', { teamId: TEAM_ID, sessionToken })).status).toBe(200);
    expect((await ssoPost('/api/auth/oidc/unlink', { teamId: TEAM_ID })).status).toBe(200);

    expect(events().filter((e) => e.action.startsWith('team.sso-'))).toEqual([
      expect.objectContaining({
        action: SECURITY_ACTIONS.TEAM_SSO_LINK,
        actor: `sso:${SSO_SUBJECT}`,
        outcome: 'success',
        target: TEAM_ID,
        detail: { role: 'facilitator', credential: 'team-password' }
      }),
      expect.objectContaining({
        action: SECURITY_ACTIONS.TEAM_SSO_UNLINK,
        actor: `sso:${SSO_SUBJECT}`,
        outcome: 'success',
        target: TEAM_ID,
        detail: { role: 'facilitator' }
      })
    ]);
    expect(JSON.stringify(events())).not.toContain(sessionToken);
    // An unlink that removes nothing records nothing.
    await ssoPost('/api/auth/oidc/unlink', { teamId: TEAM_ID });
    expect(events().filter((e) => e.action === SECURITY_ACTIONS.TEAM_SSO_UNLINK)).toHaveLength(1);
  });

  // The summary e-mail (docs/agents/export-share.md): a team whose facilitator
  // has an address and a closed retrospective, on a server that can mail.
  const sendSessionSummary = async () => {
    harness.dataStore.seed({
      id: TEAM_ID,
      name: 'Platform Team',
      passwordHash: teamPasswordHash,
      members: [{ id: 'fac', name: 'Fac', role: 'facilitator', email: 'fac@example.org' }],
      retrospectives: [{
        id: 'retro-1', teamId: TEAM_ID, name: 'Sprint', status: 'CLOSED', phase: 'CLOSE',
        columns: [], tickets: [], groups: [], actions: [], settings: {}
      }]
    });
    harness.mailerService.smtpEnabled = true;
    harness.mailerService.mailer = { sendMail: vi.fn(async () => ({})) };
    try {
      return await post(`/api/team/${TEAM_ID}/session-summary/email`, {
        sessionToken: teamToken, sessionType: 'retrospective', sessionId: 'retro-1', memberId: 'fac', recipientIds: ['fac'], language: 'en'
      });
    } finally {
      harness.mailerService.smtpEnabled = false;
      harness.mailerService.mailer = null;
    }
  };

  it('records a session summary e-mail, with how many left and never an address', async () => {
    const response = await sendSessionSummary();
    expect(response.status).toBe(200);
    expect(eventFor(SECURITY_ACTIONS.TEAM_SESSION_SUMMARY_EMAIL)).toMatchObject({
      actor: `team:${TEAM_ID}`,
      outcome: 'success',
      target: TEAM_ID,
      detail: { sessionType: 'retrospective', sessionId: 'retro-1', sent: 1, failed: 0, credential: 'session-token' }
    });
    expect(JSON.stringify(events())).not.toContain('fac@example.org');
  });

  it('leaves no declared action unreachable', async () => {
    // A constant nobody emits reads, from the list, exactly like coverage.
    // Drive one route per action and assert the set is complete.
    expect((await sendSessionSummary()).status).toBe(200);
    await post('/api/super-admin/verify', { password: SUPER_ADMIN_PASSWORD });
    await post('/api/super-admin/rename-team', {
      password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, newName: 'Another Name'
    });
    await post('/api/super-admin/update-password', {
      password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, newPassword: NEW_PASSWORD
    });
    // The console's password change revoked every session token of the team
    // (decision D3b): the team routes below need one minted since.
    teamToken = harness.tokenService.createSessionToken(TEAM_ID, null, {
      sessionEpoch: (await harness.dataStore.loadTeamAuthState(TEAM_ID)).sessionEpoch
    });
    for (const [path, body] of [
      ['/api/super-admin/backups/create', {}],
      ['/api/super-admin/backups/download', { backupId: 'backup-1' }],
      ['/api/super-admin/backups/restore', { backupId: 'backup-1' }],
      ['/api/super-admin/backups/restore-team', { backupId: 'backup-1', teamId: TEAM_ID }],
      ['/api/super-admin/backups/delete', { backupId: 'backup-1' }],
      ['/api/super-admin/backups/update', { backupId: 'backup-1', protected: true }],
      ['/api/super-admin/update-ai-settings', { enabled: false }],
      ['/api/super-admin/info-message', { infoMessage: 'Maintenance on Friday' }],
      ['/api/super-admin/update-admin-email', { adminEmail: 'admin@example.org' }],
      ['/api/super-admin/update-notify-new-team', { notifyNewTeam: true }],
      ['/api/super-admin/clear-logs', {}]
    ] as [string, Record<string, unknown>][]) {
      await post(path, { password: SUPER_ADMIN_PASSWORD, ...body });
    }
    harness.dataStore.seedFeedback(TEAM_ID, { id: 'fb-audit', title: 'Audit', type: 'bug', status: 'pending' });
    await post('/api/super-admin/feedbacks/comment', {
      password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, feedbackId: 'fb-audit', content: 'Seen'
    });
    await post('/api/super-admin/feedbacks/delete', { password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, feedbackId: 'fb-audit' });
    expect((await importFile()).status).toBe(200);
    expect((await mergeTeams({ name: 'Merged', passwordSource: 'primary' })).status).toBe(201);
    await post('/api/super-admin/update-email', {
      password: SUPER_ADMIN_PASSWORD, teamId: TEAM_ID, facilitatorEmail: 'audit@example.org'
    });
    await post('/api/super-admin/update-jira-settings', {
      password: SUPER_ADMIN_PASSWORD, enabled: false, baseUrl: '', allowSelfSignedCerts: false
    });
    expect((await setJiraToken()).status).toBe(200);
    await post(`/api/team/${TEAM_ID}/jira/token/delete`, { sessionToken: teamToken });
    await ssoPost('/api/auth/oidc/link', { teamId: TEAM_ID, sessionToken: await passwordSession() });
    await ssoPost('/api/auth/oidc/unlink', { teamId: TEAM_ID });
    await post(`/api/team/${TEAM_ID}/delete`, { sessionToken: teamToken });

    const emitted = new Set(events().map((e) => e.action));
    // Operators query the trail by these exact strings (k8s/README.md,
    // "Reading the audit trail"), and the Jira routes emit them through the
    // constants, so nothing else would notice a renamed value.
    expect(SECURITY_ACTIONS).toMatchObject({
      BACKUP_IMPORT: 'backup.import',
      JIRA_SETTINGS_UPDATE: 'jira-settings.update',
      TEAM_JIRA_TOKEN_CHANGE: 'team.jira-token-change',
      BACKUP_UPDATE: 'backup.update',
      INFO_MESSAGE_UPDATE: 'info-message.update',
      ADMIN_EMAIL_CHANGE: 'admin-email.change',
      NEW_TEAM_NOTIFICATION_CHANGE: 'new-team-notification.change',
      FEEDBACK_DELETE: 'feedback.delete',
      FEEDBACK_COMMENT: 'feedback.comment'
    });
    expect(Object.values(SECURITY_ACTIONS).filter((action) => !emitted.has(action))).toEqual([]);
    noJiraSecretIn(events());
  });
});

describe('H45 — the recorder is wired into the real server', () => {
  it('passes securityEvents to every registrar that records one', () => {
    // The registrars default `securityEvents` to a no-op so the other 130 test
    // files need no change — which means forgetting to wire it in `server.js`
    // would leave every suite green and production recording nothing. This is a
    // source check, so it proves the argument is written, not that it runs;
    // that distinction is the same one H44 hit with its middleware, and the
    // honest version of the claim.
    const source = readFileSync(join(__dirname, '..', 'server.js'), 'utf8');
    const registrars = ['registerTeamRoutes', 'registerSuperAdminRoutes', 'registerPasswordResetRoutes', 'registerOidcRoutes'];

    for (const registrar of registrars) {
      const start = source.indexOf(`${registrar}({`);
      expect(start, `${registrar} is not called in server.js`).toBeGreaterThan(-1);
      const call = source.slice(start, source.indexOf('});', start));
      expect(call, `${registrar} does not receive securityEvents`).toContain('securityEvents');
    }

    expect(source).toContain('createSecurityEventLog');
  });
});
