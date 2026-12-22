import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDataStore } from '../server/services/dataStore.js';
import { registerSuperAdminRoutes } from '../server/routes/superAdminRoutes.js';
import { postJson, request } from './helpers/routeTestServer';

/**
 * The AI key across a rolling update, against one real SQLite store shared by
 * a pod of this release and a pod of the previous one, as during a rollout.
 *
 * This release makes the key write-only: the read answers `apiKeySet`, and the
 * console saves through `/ai-settings/save`, where a key is sent only to
 * replace it (a string) or remove it (`null`). The previous release's saves
 * (`/update-ai-settings`, and `/test-ai` with a form) replace the settings
 * whole, so a key they are not sent is erased. What this pins:
 *
 *  - Each request the new console sends leaves the stored key as it was on a
 *    pod of either release, unless it asks to replace or remove it, and then
 *    only on a pod of this release (the previous one answers its HTML 404:
 *    nothing runs, and the console retries across the rollout window).
 *  - Each request the previous console sends keeps the key on a pod of this
 *    release, even with the key field left empty, which is all that console
 *    can send once a pod of this release has answered its read.
 *  - The stored record keeps its shape, so a rollback reads it as before.
 *  - The one residual: the previous console, having read the settings from a
 *    pod of this release (no key in the answer), saving through a pod of the
 *    previous release, erases the key. Old code on both sides of that save;
 *    the key must then be entered again (docs/agents/api.md, the AI rows).
 *
 * Below is a frozen copy of the previous release's AI routes (copied from
 * 89f2f6a, `server/routes/superAdminRoutes.js`, with their rate limiters and
 * without their logging and audit side effects), never to be edited to match
 * a change: it is the old pod.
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

const VALID_TOKEN = 'super-admin-token';
const STORED_KEY = 'sk-stored-key';
const STORED_AI = {
  enabled: true,
  apiUrl: 'https://llm.internal.example/v1',
  apiKey: STORED_KEY,
  model: 'mistral',
  allowSelfSignedCerts: false
};

type Store = ReturnType<typeof createDataStore>;

const validateSuperAdminAuth = (body: { sessionToken?: string } | undefined) => body?.sessionToken === VALID_TOKEN;

/** The previous release's AI routes (89f2f6a), storage logic verbatim. */
const previousPod = (dataStore: Store) => {
  const app = express();
  app.use(express.json());
  const aiService = { suggestGroupTitle: vi.fn<(items: string[]) => Promise<string>>(async () => 'A suggested title') };
  // Its console limiters, as they were (the read's and the actions'), less
  // the rule that skipped them on a pod with no super-admin password.
  const superAdminReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    message: { error: 'too_many_requests', retryAfter: '1 minute' },
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true
  });
  const superAdminActionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    message: { error: 'too_many_attempts', retryAfter: '15 minutes' },
    standardHeaders: true,
    legacyHeaders: false
  });

  app.post('/api/super-admin/ai-settings', superAdminReadLimiter, async (req, res) => {
    if (!validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    try {
      const settings = await dataStore.loadGlobalSettings();
      const ai = settings.ai || { enabled: false, apiUrl: '' };
      res.json({ ai });
    } catch {
      res.status(500).json({ error: 'failed_to_load' });
    }
  });

  app.post('/api/super-admin/update-ai-settings', superAdminActionLimiter, async (req, res) => {
    if (!validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    try {
      const { enabled, apiUrl, apiKey, model, allowSelfSignedCerts } = req.body || {};
      const ai = {
        enabled: !!enabled,
        apiUrl: (apiUrl || '').trim(),
        apiKey: (apiKey || '').trim() || undefined,
        model: (model || '').trim() || undefined,
        allowSelfSignedCerts: !!allowSelfSignedCerts
      };
      await dataStore.updateGlobalSettings((settings: Record<string, unknown>) => ({ ...settings, ai }));
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: 'failed_to_save' });
    }
  });

  app.post('/api/super-admin/test-ai', superAdminActionLimiter, async (req, res) => {
    if (!validateSuperAdminAuth(req.body)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    const { apiUrl, apiKey, model, allowSelfSignedCerts } = req.body || {};
    if (apiUrl) {
      try {
        const ai = {
          enabled: true,
          apiUrl: apiUrl.trim(),
          apiKey: (apiKey || '').trim() || undefined,
          model: (model || '').trim() || undefined,
          allowSelfSignedCerts: !!allowSelfSignedCerts
        };
        await dataStore.updateGlobalSettings((settings: Record<string, unknown>) => ({ ...settings, ai }));
      } catch {
        return res.status(500).json({ error: 'failed_to_save' });
      }
    }
    try {
      const result = await aiService.suggestGroupTitle(['Things went well', 'Great teamwork', 'Good communication']);
      if (!result) {
        return res.status(400).json({ error: 'ai_not_configured', message: 'AI is not enabled or not configured' });
      }
      res.json({ success: true, response: result });
    } catch (err) {
      res.status(500).json({ error: 'ai_test_failed', message: (err as Error).message });
    }
  });

  return { app, aiService };
};

/** A pod of this release: the real routes. */
const currentPod = (dataStore: Store) => {
  const app = express();
  app.use(express.json());
  const aiService = { suggestGroupTitle: vi.fn(async () => 'A suggested title') };
  registerSuperAdminRoutes({
    app,
    io: { fetchSockets: vi.fn(async () => []), serverSideEmit: vi.fn() },
    dataStore,
    tokenService: { validateSuperAdminAuth },
    mailerService: { smtpEnabled: false, mailer: null },
    logService: { addServerLog: vi.fn(), getServerLogs: vi.fn(() => []), clearServerLogs: vi.fn() },
    escapeHtml: (value: string) => String(value ?? ''),
    superAdminPassword: 'super-secret',
    sessionCache: new Map(),
    backupService: {},
    aiService,
    serverRuntime: { multiPodAdapter: false }
  });
  return { app, aiService };
};

const auth = (body: Record<string, unknown> = {}) => ({ sessionToken: VALID_TOKEN, ...body });

describe('the AI key during a rolling update (one store, a pod of each release)', () => {
  let dataStore: Store;
  let dir: string;
  const savedEnv: Record<string, string | undefined> = {};
  let pods: { current: ReturnType<typeof currentPod>; previous: ReturnType<typeof previousPod> };

  const storedAi = async () => (await dataStore.loadGlobalSettings()).ai as Record<string, unknown>;
  const post = (pod: 'current' | 'previous', path: string, body: Record<string, unknown>) =>
    request(pods[pod].app, path, postJson(auth(body)));

  beforeEach(async () => {
    for (const key of PG_ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    dir = mkdtempSync(join(tmpdir(), 'retro-ai-key-rollout-'));
    process.env.DATA_STORE_PATH = join(dir, 'data.sqlite');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    dataStore = createDataStore({ rootDir: dir });
    await dataStore.initDatabase();
    await dataStore.updateGlobalSettings((settings: Record<string, unknown>) => ({ ...settings, ai: { ...STORED_AI } }));
    pods = { current: currentPod(dataStore), previous: previousPod(dataStore) };
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await dataStore.closeDatabase();
    rmSync(dir, { recursive: true, force: true });
    for (const key of PG_ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  describe('what this release\'s console sends', () => {
    // Each request the card can send (components/admin/aiSettingsApi.ts).
    const SAVE = { enabled: true, apiUrl: 'https://llm.internal.example/v2', model: 'llama', allowSelfSignedCerts: true };

    it('a save that leaves the key out keeps it on a pod of this release', async () => {
      const response = await post('current', '/api/super-admin/ai-settings/save', SAVE);

      expect(response.status).toBe(200);
      expect(await storedAi()).toEqual({ ...SAVE, apiKey: STORED_KEY });
    });

    it.each([
      ['a save that leaves the key out', SAVE],
      ['a key replaced', { ...SAVE, apiKey: 'sk-replacement' }],
      ['a key removed', { ...SAVE, apiKey: null }],
      ['the AI turned off', { enabled: false }]
    ])('%s runs nothing on a pod of the previous release, which answers its HTML 404', async (_label, body) => {
      const response = await post('previous', '/api/super-admin/ai-settings/save', body);

      expect(response.status).toBe(404);
      // Not JSON: what the console takes for "a pod that does not serve this yet", and retries.
      expect(response.headers.get('content-type') ?? '').not.toContain('application/json');
      expect(await storedAi()).toEqual(STORED_AI);
    });

    it.each(['current', 'previous'] as const)('a test with the credential alone saves nothing on a pod of either release (%s)', async (pod) => {
      const response = await post(pod, '/api/super-admin/test-ai', {});

      expect(response.status).toBe(200);
      expect(pods[pod].aiService.suggestGroupTitle).toHaveBeenCalledTimes(1);
      expect(await storedAi()).toEqual(STORED_AI);
    });

    it('a key replaced, or removed, changes it on a pod of this release only as asked', async () => {
      await post('current', '/api/super-admin/ai-settings/save', { apiKey: 'sk-replacement' });
      expect((await storedAi()).apiKey).toBe('sk-replacement');

      await post('current', '/api/super-admin/ai-settings/save', { apiKey: null });
      expect(await storedAi()).not.toHaveProperty('apiKey');
    });

    it('the AI turned off changes that alone', async () => {
      await post('current', '/api/super-admin/ai-settings/save', { enabled: false });

      expect(await storedAi()).toEqual({ ...STORED_AI, enabled: false });
    });
  });

  describe('what the previous release\'s console sends', () => {
    // Its form, as it posts it to both of its save routes.
    const form = (apiKey: string) => ({ enabled: true, apiUrl: 'https://llm.internal.example/v1', apiKey, model: 'mistral', allowSelfSignedCerts: false });

    it.each(['/api/super-admin/update-ai-settings', '/api/super-admin/test-ai'])(
      'its save with the key field left empty keeps the key on a pod of this release (%s)',
      async (path) => {
        // A pod of this release answered its read: the key field is empty.
        const read = await (await post('current', '/api/super-admin/ai-settings', {})).json();
        expect(read.ai).not.toHaveProperty('apiKey');

        const response = await post('current', path, form(''));

        expect(response.status).toBe(200);
        expect(await storedAi()).toEqual(STORED_AI);
      }
    );

    it.each(['current', 'previous'] as const)('its save with the key a pod of the previous release read keeps it (%s)', async (pod) => {
      const read = await (await post('previous', '/api/super-admin/ai-settings', {})).json();
      expect(read.ai.apiKey).toBe(STORED_KEY);

      const response = await post(pod, '/api/super-admin/update-ai-settings', form(read.ai.apiKey));

      expect(response.status).toBe(200);
      expect(await storedAi()).toEqual(STORED_AI);
    });

    it('its AI switch turned off keeps the key on a pod of this release', async () => {
      await post('current', '/api/super-admin/update-ai-settings', { ...form(''), enabled: false });

      expect(await storedAi()).toEqual({ ...STORED_AI, enabled: false });
    });

    it('the residual: having read from a pod of this release, its save through a pod of the previous release erases the key', async () => {
      // Pinned so that it stays a stated residual and nothing worse: old code
      // on both sides of the save, which only a key entered again repairs.
      await post('previous', '/api/super-admin/update-ai-settings', form(''));

      expect(await storedAi()).toEqual({ enabled: true, apiUrl: 'https://llm.internal.example/v1', model: 'mistral', allowSelfSignedCerts: false });
    });
  });

  it('keeps the stored record\'s shape, so a pod of the previous release reads what this release saved', async () => {
    await post('current', '/api/super-admin/ai-settings/save', { apiUrl: 'https://llm.internal.example/v2', model: 'llama' });

    const read = await (await post('previous', '/api/super-admin/ai-settings', {})).json();

    expect(read.ai).toEqual({ enabled: true, apiUrl: 'https://llm.internal.example/v2', apiKey: STORED_KEY, model: 'llama', allowSelfSignedCerts: false });
    expect(Object.keys(read.ai).sort()).toEqual(Object.keys(STORED_AI).sort());
  });
});
