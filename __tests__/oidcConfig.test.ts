// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { insecureIssuerWarning, parseOidcConfig } from '../server/services/oidcConfig.js';

/**
 * Single sign-on's configuration (`docs/agents/sso.md`): off unless asked for,
 * and off again — with a reason — when asked for wrongly. A deployment never
 * half-runs a sign-in it cannot complete.
 */

const BASE = {
  OIDC_ENABLED: 'true',
  OIDC_ISSUER_URL: 'https://sso.example.org/realms/example',
  OIDC_CLIENT_ID: 'retrogemini',
  OIDC_CLIENT_SECRET: 's3cret'
};

describe('parseOidcConfig', () => {
  it('is off, with no problem, when OIDC_ENABLED is not true', () => {
    for (const value of [undefined, '', 'false', '1', 'yes', 'on']) {
      expect(parseOidcConfig({ ...BASE, OIDC_ENABLED: value })).toEqual({ enabled: false, problem: null });
    }
    expect(parseOidcConfig({})).toEqual({ enabled: false, problem: null });
  });

  it('reads a confidential client with the OpenID defaults', () => {
    const config = parseOidcConfig({ ...BASE, OIDC_ENABLED: ' TRUE ' });
    expect(config).toMatchObject({
      enabled: true,
      problem: null,
      clientId: 'retrogemini',
      clientSecret: 's3cret',
      tokenAuthMethod: 'client_secret_basic',
      scopes: 'openid profile email',
      redirectUri: null,
      providerName: 'SSO',
      providerLogout: false,
      autoLogin: false
    });
    expect(config.enabled && config.issuer.href).toBe('https://sso.example.org/realms/example');
  });

  it('reads a public client, which proves itself with PKCE alone', () => {
    expect(parseOidcConfig({ ...BASE, OIDC_CLIENT_SECRET: '' })).toMatchObject({ enabled: true, clientSecret: null, tokenAuthMethod: 'none' });
  });

  it('takes the operator\'s choices', () => {
    expect(parseOidcConfig({
      ...BASE,
      OIDC_TOKEN_AUTH_METHOD: 'CLIENT_SECRET_POST',
      OIDC_SCOPES: 'profile, email groups',
      OIDC_REDIRECT_URI: 'https://retro.example.org/team/api/auth/oidc/callback',
      OIDC_PROVIDER_NAME: '  Keycloak   Example  ',
      OIDC_PROVIDER_LOGOUT: 'true',
      OIDC_AUTO_LOGIN: 'true'
    })).toMatchObject({
      enabled: true,
      tokenAuthMethod: 'client_secret_post',
      // openid is always asked for: without it there is no ID token.
      scopes: 'openid profile email groups',
      redirectUri: new URL('https://retro.example.org/team/api/auth/oidc/callback'),
      providerName: 'Keycloak Example',
      providerLogout: true,
      autoLogin: true
    });
  });

  // The automatic sign-in (51.0) sends the home page to the provider: only on
  // the operator's explicit `true`, never with single sign-on off.
  it('signs in automatically only when OIDC_AUTO_LOGIN is true', () => {
    for (const value of [undefined, '', 'false', '1', 'yes', 'on']) {
      expect(parseOidcConfig({ ...BASE, OIDC_AUTO_LOGIN: value })).toMatchObject({ enabled: true, autoLogin: false });
    }
    expect(parseOidcConfig({ ...BASE, OIDC_AUTO_LOGIN: ' True ' })).toMatchObject({ enabled: true, autoLogin: true });
    expect(parseOidcConfig({ ...BASE, OIDC_ENABLED: 'false', OIDC_AUTO_LOGIN: 'true' })).toEqual({ enabled: false, problem: null });
  });

  it('caps the provider name the button shows', () => {
    const config = parseOidcConfig({ ...BASE, OIDC_PROVIDER_NAME: 'x'.repeat(100) });
    expect(config.enabled && config.providerName).toHaveLength(40);
  });

  it('stays off, saying why, for every value it cannot use', () => {
    const problems: [Record<string, string>, RegExp][] = [
      [{ OIDC_ISSUER_URL: '' }, /OIDC_ISSUER_URL is missing/],
      [{ OIDC_ISSUER_URL: 'sso.example.org/realms/x' }, /not an absolute URL/],
      [{ OIDC_ISSUER_URL: 'ftp://sso.example.org/realms/x' }, /http or https/],
      [{ OIDC_ISSUER_URL: 'https://user:pass@sso.example.org/realms/x' }, /credentials/],
      [{ OIDC_ISSUER_URL: 'https://sso.example.org/realms/x?x=1' }, /query or a fragment/],
      [{ OIDC_CLIENT_ID: '  ' }, /OIDC_CLIENT_ID is missing/],
      [{ OIDC_TOKEN_AUTH_METHOD: 'private_key_jwt' }, /must be one of/],
      [{ OIDC_TOKEN_AUTH_METHOD: 'client_secret_post', OIDC_CLIENT_SECRET: '' }, /needs OIDC_CLIENT_SECRET/],
      [{ OIDC_TOKEN_AUTH_METHOD: 'none' }, /public client/],
      [{ OIDC_REDIRECT_URI: 'https://retro.example.org/callback' }, /must end with \/api\/auth\/oidc\/callback/],
      [{ OIDC_REDIRECT_URI: 'https://retro.example.org/api/auth/oidc/callback#x' }, /query or a fragment/]
    ];
    for (const [overrides, problem] of problems) {
      const config = parseOidcConfig({ ...BASE, ...overrides });
      expect(config.enabled, JSON.stringify(overrides)).toBe(false);
      expect(config.problem, JSON.stringify(overrides)).toMatch(problem);
      // A problem never quotes the secret.
      expect(config.problem).not.toContain('s3cret');
    }
  });

  it('accepts a provider over plain http, and warns when it is another machine', () => {
    const intranet = parseOidcConfig({ ...BASE, OIDC_ISSUER_URL: 'http://keycloak.intranet:8080/realms/x' });
    expect(intranet.enabled).toBe(true);
    expect(insecureIssuerWarning(intranet)).toMatch(/plain http/);
    // Nothing authenticates the provider's answers then: the ID token's
    // signature is not checked again, TLS being what vouches for it.
    expect(insecureIssuerWarning(intranet)).toMatch(/can sign in as anyone/);
    expect(insecureIssuerWarning(parseOidcConfig({ ...BASE, OIDC_ISSUER_URL: 'http://127.0.0.1:8080/realms/x' }))).toBeNull();
    expect(insecureIssuerWarning(parseOidcConfig({ ...BASE, OIDC_ISSUER_URL: 'http://localhost:8080/realms/x' }))).toBeNull();
    expect(insecureIssuerWarning(parseOidcConfig(BASE))).toBeNull();
    expect(insecureIssuerWarning(parseOidcConfig({}))).toBeNull();
  });
});
