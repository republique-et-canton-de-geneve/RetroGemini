// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createDataStore } from '../server/services/dataStore.js';
import { SSO_IDENTITY_DELETE, ssoIdentityId } from '../server/services/ssoLinks.js';
import { createTokenService } from '../server/services/sessionTokens.js';

/**
 * Where a person's single sign-on links live (`docs/agents/sso.md`): one
 * `oidc-identity:{id}` row each, written only under its lock, and never seen
 * by anything that reads teams — summaries, the console, backups, restores.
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

let dir: string;
let store: ReturnType<typeof createDataStore>;
const savedEnv: Record<string, string | undefined> = {};
const ID = ssoIdentityId('https://sso.example.org/realms/x', 'subject-1');
const RECORD = { v: 1, issuer: 'https://sso.example.org/realms/x', subject: 'subject-1', teams: { 'team-a': { role: 'facilitator', sessionEpoch: '0' } } };

beforeAll(async () => {
  for (const key of PG_ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  dir = mkdtempSync(join(tmpdir(), 'retro-sso-store-'));
  process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');
  store = createDataStore({ rootDir: dir });
  await store.initDatabase();
  await store.saveTeam('team-a', { id: 'team-a', name: 'Team A', passwordHash: 'scrypt$x', members: [], retrospectives: [] });
  await store.saveTeamIndex(new Map([['team a', 'team-a']]));
});

afterAll(async () => {
  await store.closeDatabase();
  rmSync(dir, { recursive: true, force: true });
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('updateSsoIdentity', () => {
  it('creates, changes and removes a row under its lock, answering what is stored', async () => {
    expect(await store.loadSsoIdentity(ID)).toBeNull();

    let seen: unknown = 'not called';
    expect(await store.updateSsoIdentity(ID, (current) => {
      seen = current;
      return RECORD;
    })).toEqual(RECORD);
    expect(seen).toBeNull();
    expect(await store.loadSsoIdentity(ID)).toEqual(RECORD);

    const renamed = await store.updateSsoIdentity(ID, (current) => ({ ...current, name: 'Ada' }));
    expect(renamed).toEqual({ ...RECORD, name: 'Ada' });

    // Declined: nothing written, the stored record answered.
    expect(await store.updateSsoIdentity(ID, () => null)).toEqual({ ...RECORD, name: 'Ada' });

    expect(await store.updateSsoIdentity(ID, () => SSO_IDENTITY_DELETE)).toBeNull();
    expect(await store.loadSsoIdentity(ID)).toBeNull();
    // A first update that declines leaves no empty row behind.
    expect(await store.updateSsoIdentity(ID, () => null)).toBeNull();
    expect(await store.loadSsoIdentity(ID)).toBeNull();
  });

  it('hands the updater a copy, so a declined update changes nothing it was shown', async () => {
    await store.updateSsoIdentity(ID, () => RECORD);
    await store.updateSsoIdentity(ID, (current) => {
      (current as Record<string, unknown>).name = 'mutated';
      return null;
    });
    expect((await store.loadSsoIdentity(ID))?.name).toBeUndefined();
    await store.updateSsoIdentity(ID, () => SSO_IDENTITY_DELETE);
  });

  it('refuses an id that is not a digest, and an answer that is not one record', async () => {
    for (const id of ['', 'team-a', `${ID}x`, '__proto__']) {
      await expect(store.updateSsoIdentity(id, () => RECORD)).rejects.toThrow(TypeError);
      await expect(store.loadSsoIdentity(id)).rejects.toThrow(TypeError);
    }
    await expect(store.updateSsoIdentity(ID, () => [RECORD] as unknown as object)).rejects.toThrow(TypeError);
    await expect(store.updateSsoIdentity(ID, () => Promise.resolve(RECORD) as unknown as object)).rejects.toThrow(TypeError);
    expect(await store.loadSsoIdentity(ID)).toBeNull();
  });
});

describe('an identity row is never a team', () => {
  it('stays out of the summaries, the team list, the archive and a replace restore', async () => {
    await store.updateSsoIdentity(ID, () => RECORD);

    expect((await store.loadTeamSummaries()).map((team: { id: string }) => team.id)).toEqual(['team-a']);
    expect((await store.loadAllTeams()).map((team: { id: string }) => team.id)).toEqual(['team-a']);
    const archive = await store.loadPersistedData();
    expect(JSON.stringify(archive)).not.toContain('subject-1');

    await store.savePersistedData(archive, { mode: 'replace' });
    expect(await store.loadSsoIdentity(ID)).toEqual(RECORD);
    await store.updateSsoIdentity(ID, () => SSO_IDENTITY_DELETE);
  });
});

describe('the identity token', () => {
  const tokens = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: 'x', tokenSecret: 'sso-identity-store-test-secret' });

  it('carries who signed in for twelve hours, and is no other kind of token', () => {
    const token = tokens.createSsoIdentityToken({ identityId: ID, issuer: RECORD.issuer, subject: RECORD.subject, name: 'Ada', email: '' });
    const identity = tokens.validateSsoIdentityToken(token);
    expect(identity).toMatchObject({ identityId: ID, issuer: RECORD.issuer, subject: RECORD.subject, name: 'Ada', email: null });
    expect((identity?.expiresAt ?? 0) - (identity?.issuedAt ?? 0)).toBe(12 * 60 * 60 * 1000);
    expect(tokens.ssoIdentityExpiryMs).toBe(12 * 60 * 60 * 1000);

    // Token families are sealed off from each other.
    expect(tokens.validateSessionToken(token)).toBeNull();
    expect(tokens.validateSuperAdminToken(token)).toBe(false);
    expect(tokens.validateSsoIdentityToken(tokens.createSessionToken('team-a', null, { sessionEpoch: '0', via: 'sso' }))).toBeNull();
    expect(tokens.validateSsoIdentityToken(tokens.createSuperAdminToken())).toBeNull();
    // Another secret signed it: no sign-in.
    const other = createTokenService({ secureCompare: (a: string, b: string) => a === b, superAdminPassword: 'x', tokenSecret: 'another-secret-entirely-0123456789' });
    expect(other.validateSsoIdentityToken(token)).toBeNull();
    expect(() => tokens.createSsoIdentityToken({ identityId: ID, issuer: '', subject: 's' })).toThrow(TypeError);
  });

  it('says how a team session was opened, and signs no value it does not know', () => {
    expect(tokens.validateSessionToken(tokens.createSessionToken('team-a', null, { sessionEpoch: '0', via: 'invite' }))?.via).toBe('invite');
    expect(tokens.validateSessionToken(tokens.createSessionToken('team-a', null, { sessionEpoch: '0', via: 'owner' }))?.via).toBeNull();
    expect(tokens.validateSessionToken(tokens.createSessionToken('team-a', null, { sessionEpoch: '0' }))?.via).toBeNull();
  });

  it("carries the role of the single sign-on link that opened the session, and only on such a token", () => {
    const claimsOf = (options: { via?: string; role?: string }) =>
      tokens.validateSessionToken(tokens.createSessionToken('team-a', null, { sessionEpoch: '0', ...options }));
    expect(claimsOf({ via: 'sso', role: 'participant' })?.role).toBe('participant');
    expect(claimsOf({ via: 'sso', role: 'facilitator' })?.role).toBe('facilitator');
    // A token of the release before names none, and keeps its meaning.
    expect(claimsOf({ via: 'sso' })?.role).toBeNull();
    expect(claimsOf({ via: 'sso', role: 'owner' })?.role).toBeNull();
    // The password and an invitation say who holds them through `via` alone.
    expect(claimsOf({ via: 'team-password', role: 'participant' })?.role).toBeNull();
    expect(claimsOf({ via: 'invite', role: 'facilitator' })?.role).toBeNull();
  });
});
