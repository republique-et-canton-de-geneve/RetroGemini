import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { createDataStore } from '../server/services/dataStore.js';
import { buildBackupArchive } from '../server/services/backupArchive.js';

/**
 * What a backup archive carries — and what it deliberately does not (H43).
 *
 * Rehearsed on 2026-08-25 against a real PostgreSQL 16, by destroying the
 * database and restoring into an empty one. The data came back in full: team,
 * members, the retrospective with its status, the ticket **with its two votes**,
 * the action with its assignee, the ROTI, the feedback with its author, and the
 * original password still authenticated. The deployment's **configuration** did
 * not: before the wipe the AI settings read `enabled: true, apiUrl:
 * "https://llm.internal.example/v1"`; after the restore they read
 * `enabled: false, apiUrl: ""`, and `global-settings` was absent from the store.
 *
 * That omission is pinned here rather than left to be rediscovered, because
 * adding `globalSettings` to the archive is **not** an obvious improvement: the
 * archive is downloadable by the super admin, and `globalSettings.ai.apiKey` is
 * a live credential. Putting it in a file that leaves the server is a decision
 * with a security side, not a bug fix. Whoever changes this must change this
 * test too — which is the point.
 *
 * The Jira integration follows the same line, for the same reason. The
 * connection (`jira-settings`) is deployment configuration, and each team's
 * token (`team-secret:{teamId}`) is a live credential — sealed, but a
 * downloaded archive should hold no Jira credential at all, sealed or not.
 * Neither is in an archive: a restore into a fresh installation needs the
 * console's Jira settings entered again, and every team its token. What a
 * team record holds about Jira (`jiraTarget`, the issues `jiraClaims` was
 * creating, each session's parent issue in `jiraParents` and the parents
 * `jiraParentClaims` was creating) is team data, carried and restored like the
 * rest of the record.
 *
 * Runs against a real SQLite store in a temp directory rather than a stubbed
 * adapter: `createDataStore` takes a `rootDir`, and a test that mocks a shape
 * the factory does not accept passes without ever reaching the code it claims
 * to cover.
 */

const makeTeam = (id: string, name: string) => ({
  id,
  name,
  passwordHash: 'scrypt$16384$8$1$salt$hash',
  members: [{ id: 'm1', name: 'Alice', color: 'bg-rose-500', role: 'facilitator' }],
  retrospectives: [],
  healthChecks: [],
  globalActions: [],
  teamFeedbacks: []
});

describe('the backup archive contract', () => {
  let rootDir: string;
  let store: ReturnType<typeof createDataStore>;

  beforeEach(async () => {
    rootDir = mkdtempSync(join(tmpdir(), 'archive-contract-'));
    delete process.env.DATABASE_URL;
    // `DATA_STORE_PATH` is the first candidate the store tries; `rootDir` is the
    // last, behind `/data/data.sqlite` and `/tmp/data.sqlite`. Without this the
    // test silently opens whatever `/tmp/data.sqlite` an e2e run left behind —
    // which is how it first "passed" while reading 110 unrelated teams.
    process.env.DATA_STORE_PATH = join(rootDir, 'data.sqlite');
    store = createDataStore({ rootDir });
    await store.initDatabase();
  });

  afterEach(async () => {
    await store.closeDatabase();
    delete process.env.DATA_STORE_PATH;
    rmSync(rootDir, { recursive: true, force: true });
  });

  it('carries the teams, the reset tokens and the orphaned feedbacks', async () => {
    await store.saveTeam('t1', makeTeam('t1', 'Equipe Bilan'));
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));

    const archive = await store.loadPersistedData();

    expect(archive.teams.map((t: { name: string }) => t.name)).toEqual(['Equipe Bilan']);
    expect(archive).toHaveProperty('resetTokens');
    expect(archive).toHaveProperty('orphanedFeedbacks');
  });

  it('does NOT carry the deployment configuration, and that is deliberate', async () => {
    await store.saveTeam('t1', makeTeam('t1', 'Equipe Bilan'));
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    await store.updateGlobalSettings(() => ({
      adminEmail: 'admin@example.org',
      infoMessage: 'Maintenance Friday',
      ai: { enabled: true, apiUrl: 'https://llm.internal.example/v1', apiKey: 'secret-key-xyz' }
    }));

    // The settings really are in the store — otherwise the assertions below
    // would pass for the wrong reason.
    const stored = await store.loadGlobalSettings();
    expect(stored.ai.apiKey).toBe('secret-key-xyz');

    const archive = await store.loadPersistedData();

    // Restoring into a fresh installation therefore comes back with the data
    // and **without** the AI configuration, the admin email or the info banner.
    expect(archive).not.toHaveProperty('globalSettings');
    const serialised = JSON.stringify(archive);
    expect(serialised).not.toContain('secret-key-xyz');
    expect(serialised).not.toContain('admin@example.org');
    expect(serialised).not.toContain('Maintenance Friday');
  });

  it('does NOT carry the Jira connection or any team\'s Jira token, and that is deliberate', async () => {
    await store.saveTeam('t1', makeTeam('t1', 'Equipe Bilan'));
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    await store.saveJiraSettings({ enabled: true, baseUrl: 'https://jira.internal.example/jira', allowSelfSignedCerts: true });
    await store.saveTeamSecret('t1', {
      jira: { v: 1, iv: 'aXZpdml2aXZpdml2', tag: 'dGFndGFndGFndGFn', ct: 'sealed-jira-token-ciphertext', connectedAs: 'Jira Robot', setAt: '2026-10-20T08:00:00.000Z' }
    });

    // Both really are in the store, or the assertions below prove nothing.
    expect(await store.loadJiraSettings()).toMatchObject({ baseUrl: 'https://jira.internal.example/jira' });
    expect(await store.loadTeamSecret('t1')).toMatchObject({ jira: { ct: 'sealed-jira-token-ciphertext' } });

    const archive = await store.loadPersistedData();

    expect(archive).not.toHaveProperty('jiraSettings');
    expect(archive).not.toHaveProperty('teamSecrets');
    const serialised = JSON.stringify(archive);
    expect(serialised).not.toContain('sealed-jira-token-ciphertext');
    expect(serialised).not.toContain('Jira Robot');
    expect(serialised).not.toContain('jira.internal.example');
  });

  it('does NOT carry any team\'s session epoch (decision D3b): a restore must never roll one back', async () => {
    await store.saveTeam('t1', makeTeam('t1', 'Equipe Bilan'));
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    const { sessionEpoch } = await store.rotateTeamSessionEpoch('t1');

    // Really in the store, or the assertions below prove nothing.
    expect((await store.loadTeamAuthState('t1')).sessionEpoch).toBe(sessionEpoch);

    const archive = await store.loadPersistedData();

    expect(archive.teams).toHaveLength(1);
    const serialised = JSON.stringify(archive);
    expect(serialised).not.toContain(sessionEpoch);
    expect(serialised).not.toContain('team-auth');
  });

  // The cases above read `loadPersistedData`, the reference representation.
  // What ships is the streamed builder's bytes: the same contract, on those.
  it('holds the same exclusions in the archive bytes every backup stores', async () => {
    await store.saveTeam('t1', makeTeam('t1', 'Equipe Bilan'));
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    await store.updateGlobalSettings(() => ({
      adminEmail: 'admin@example.org',
      infoMessage: 'Maintenance Friday',
      ai: { enabled: true, apiUrl: 'https://llm.internal.example/v1', apiKey: 'secret-key-xyz' }
    }));
    await store.saveJiraSettings({ enabled: true, baseUrl: 'https://jira.internal.example/jira', allowSelfSignedCerts: true });
    await store.saveTeamSecret('t1', { jira: { v: 1, iv: 'aXY', tag: 'dGFn', ct: 'sealed-jira-token-ciphertext', connectedAs: 'Jira Robot' } });
    // A team's session epoch (D3b) is excluded from what ships too.
    const { sessionEpoch } = await store.rotateTeamSessionEpoch('t1');

    const serialised = gunzipSync((await buildBackupArchive({ dataStore: store })).data).toString('utf8');
    const archive = JSON.parse(serialised);

    expect(Object.keys(archive)).toEqual(['teams', 'meta', 'resetTokens', 'orphanedFeedbacks']);
    expect(archive.teams.map((t: { name: string }) => t.name)).toEqual(['Equipe Bilan']);
    for (const absent of ['secret-key-xyz', 'admin@example.org', 'Maintenance Friday', 'sealed-jira-token-ciphertext', 'Jira Robot', 'jira.internal.example', sessionEpoch, 'team-auth']) {
      expect(serialised).not.toContain(absent);
    }
  });

  it('carries the Jira fields of a team record and restores them as stored: they are team data', async () => {
    const target = { mode: 'project', projectKey: 'BILAN', issueTypeId: '10001', labels: ['retrospective'] };
    const claims = { a1: { at: '2026-10-20T09:00:00.000Z', requestId: 'req-1' } };
    const link = { key: 'BILAN-4', createdAt: '2026-10-20T09:00:01.000Z' };
    const parents = { 'retro:r1': { key: 'BILAN-1', createdAt: '2026-10-20T08:59:00.000Z', subtaskTypeId: '10005' } };
    const parentClaims = { backlog: { at: '2026-10-20T09:00:00.000Z', requestId: 'req-2' } };
    await store.saveTeam('t1', {
      ...makeTeam('t1', 'Equipe Bilan'),
      jiraTarget: target,
      jiraClaims: claims,
      jiraParents: parents,
      jiraParentClaims: parentClaims,
      globalActions: [{ id: 'a0', text: 'Linked', done: false, jira: link }]
    });
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    await store.saveTeamSecret('t1', { jira: { v: 1, iv: 'aXY', tag: 'dGFn', ct: 'sealed' } });

    const archive = await store.loadPersistedData();
    expect(archive.teams[0]).toMatchObject({ jiraTarget: target, jiraClaims: claims, jiraParents: parents, jiraParentClaims: parentClaims });

    // Restored into an empty installation: the record comes back whole, and
    // no token comes with it.
    process.env.DATA_STORE_PATH = join(rootDir, 'fresh.sqlite');
    const fresh = createDataStore({ rootDir });
    await fresh.initDatabase();
    try {
      await fresh.savePersistedData(JSON.parse(JSON.stringify(archive)), { mode: 'replace' });
      const restored = await fresh.loadTeam('t1');
      expect(restored.jiraTarget).toEqual(target);
      expect(restored.jiraClaims).toEqual(claims);
      expect(restored.jiraParents).toEqual(parents);
      expect(restored.jiraParentClaims).toEqual(parentClaims);
      expect(restored.globalActions[0].jira).toEqual(link);
      expect(await fresh.loadTeamSecret('t1')).toBeNull();
      expect(await fresh.loadJiraSettings()).toBeNull();
    } finally {
      await fresh.closeDatabase();
    }
  });

  // The parents exist in Jira and the team's token stays: rolled back, a
  // session's next action would create a second parent, and a parent the
  // team re-pointed since would come back. Per session the current key wins,
  // then the archive's; the claims come back as the archive holds them.
  it('carries the current session parents onto a team the whole-store restore puts back', async () => {
    const archived = { 'retro:r1': { key: 'BILAN-1', createdAt: '2026-10-01T00:00:00.000Z' }, 'retro:r2': { key: 'BILAN-2', createdAt: '2026-10-01T00:00:00.000Z' } };
    const archivedClaims = { backlog: { at: '2026-10-01T00:00:00.000Z', requestId: 'archived' } };
    await store.saveTeam('t1', { ...makeTeam('t1', 'Equipe Bilan'), jiraParents: archived, jiraParentClaims: archivedClaims });
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    const archive = JSON.parse(JSON.stringify(await store.loadPersistedData()));

    const current = {
      'retro:r1': { key: 'BILAN-7', createdAt: '2026-10-20T00:00:00.000Z', subtaskTypeId: '10005' },
      'healthcheck:h1': { key: 'BILAN-8', createdAt: '2026-10-20T00:00:00.000Z' }
    };
    await store.saveTeam('t1', { ...makeTeam('t1', 'Equipe Bilan'), jiraParents: current, jiraParentClaims: { 'retro:r3': { at: 'now', requestId: 'live' } } });

    await store.savePersistedData(archive, { mode: 'replace' });
    const restored = await store.loadTeam('t1');
    expect(restored.jiraParents).toEqual({
      'retro:r1': current['retro:r1'],
      'retro:r2': archived['retro:r2'],
      'healthcheck:h1': current['healthcheck:h1']
    });
    expect(restored.jiraParentClaims).toEqual(archivedClaims);
  });

  // Each member's avatar is team data like the roster: an archive carries the
  // map with the record, and a whole-store restore is a faithful replace, so
  // it puts the archive's choices back over the current ones. (The
  // single-team restore keeps the current map: `KEPT_FROM_CURRENT`.)
  it('carries each member\'s avatar, and the whole-store restore puts the archive\'s map back', async () => {
    const archived = { u1: { id: 'fox', at: 10 } };
    await store.saveTeam('t1', { ...makeTeam('t1', 'Equipe Bilan'), memberAvatars: archived });
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    const archive = JSON.parse(JSON.stringify(await store.loadPersistedData()));
    expect(archive.teams[0].memberAvatars).toEqual(archived);

    await store.saveTeam('t1', { ...makeTeam('t1', 'Equipe Bilan'), memberAvatars: { u1: { id: 'owl', at: 90 }, u2: { id: 'cat', at: 95 } } });

    await store.savePersistedData(archive, { mode: 'replace' });
    expect((await store.loadTeam('t1')).memberAvatars).toEqual(archived);
  });

  // The team's working agreements (docs/agents/agreements.md) are team work:
  // carried with the record, and put back by a whole-store restore.
  it('carries the team agreements, and the whole-store restore puts them back', async () => {
    const agreements = [{ id: 'agr_1', text: 'Start on time', createdAt: 1, source: { kind: 'retrospective', id: 'r1', name: 'Sprint 12' } }];
    await store.saveTeam('t1', { ...makeTeam('t1', 'Equipe Bilan'), agreements });
    await store.saveTeamIndex(new Map([['equipe bilan', 't1']]));
    const archive = JSON.parse(JSON.stringify(await store.loadPersistedData()));
    expect(archive.teams[0].agreements).toEqual(agreements);

    await store.saveTeam('t1', { ...makeTeam('t1', 'Equipe Bilan'), agreements: [] });
    await store.savePersistedData(archive, { mode: 'replace' });
    expect((await store.loadTeam('t1')).agreements).toEqual(agreements);
  });
});
