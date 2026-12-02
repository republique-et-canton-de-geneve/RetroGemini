import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Single sign-on in a real browser (`docs/agents/sso.md`): the built
 * application served by `server.js` under its CSP, with OpenID Connect turned
 * on and pointed at the suite's own provider (`e2e-prod/fake-oidc-provider.mjs`,
 * a sign-in form and Keycloak's paths). A separate config, like the dual-URL
 * suite: the default e2e server runs with single sign-on off, which is what
 * every other spec checks the product as.
 *
 * Run it with `npm run test:e2e:sso`, which builds first.
 */

const APP = 'http://127.0.0.1:34300';
const PROVIDER_PORT = 34310;
const ISSUER = `http://127.0.0.1:${PROVIDER_PORT}/realms/retrogemini`;

export default defineConfig({
  testDir: './e2e-prod',
  testMatch: 'sso.spec.ts',
  outputDir: 'test-results/sso',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 900 },
    baseURL: APP,
    // See playwright.config.ts: the interface language follows the browser,
    // and animations are off so nothing is measured mid-way.
    locale: 'en-US',
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.PW_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } }
      : {}),
  },
  webServer: [
    {
      command: 'node e2e-prod/fake-oidc-provider.mjs',
      url: `${ISSUER}/.well-known/openid-configuration`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { FAKE_OIDC_PORT: String(PROVIDER_PORT) },
    },
    {
      // `npm run test:e2e:sso` builds first: server.js serves `dist/`.
      command: 'node server.js',
      url: `${APP}/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PORT: '34300',
        DATA_STORE_PATH: join(mkdtempSync(join(tmpdir(), 'retrogemini-sso-')), 'data.sqlite'),
        // Test-only values for a throwaway server and provider.
        SESSION_TOKEN_SECRET: 'sso-e2e-session-token-secret-not-for-production',
        AUTH_RATE_LIMIT_MAX: '50',
        BACKUP_ENABLED: 'false',
        BACKUP_ON_STARTUP: 'false',
        OIDC_ENABLED: 'true',
        OIDC_ISSUER_URL: ISSUER,
        OIDC_CLIENT_ID: 'retrogemini-e2e',
        OIDC_CLIENT_SECRET: 'e2e-oidc-client-secret-not-for-production',
        OIDC_PROVIDER_NAME: 'Test SSO',
      },
    },
  ],
});
