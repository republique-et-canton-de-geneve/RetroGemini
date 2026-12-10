// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  GRAPH_DEFAULT_SCOPE,
  insecureDirectoryWarning,
  parseDirectoryConfig
} from '../server/services/directoryConfig.js';

/**
 * The company directory's configuration (`docs/agents/directory.md`): off
 * unless asked for, off again with a reason for every value it cannot use,
 * never half on.
 */

const keycloak = (overrides: Record<string, string> = {}) => ({
  DIRECTORY_PROVIDER: 'keycloak',
  DIRECTORY_URL: 'https://sso.example.org/admin/realms/example',
  DIRECTORY_TOKEN_URL: 'https://sso.example.org/realms/example/protocol/openid-connect/token',
  DIRECTORY_CLIENT_ID: 'retrogemini',
  DIRECTORY_CLIENT_SECRET: 'directory-client-secret',
  ...overrides
});

describe('the directory configuration', () => {
  it('is off when nothing asks for it, saying nothing', () => {
    expect(parseDirectoryConfig({})).toEqual({ enabled: false, problem: null });
    expect(parseDirectoryConfig({ DIRECTORY_PROVIDER: '  ' })).toEqual({ enabled: false, problem: null });
  });

  it('runs a client credentials grant with the client it is given', () => {
    const config = parseDirectoryConfig(keycloak());
    expect(config).toMatchObject({
      enabled: true,
      provider: 'keycloak',
      auth: { kind: 'client', clientId: 'retrogemini', clientSecret: 'directory-client-secret', scope: null }
    });
    if (!config.enabled) throw new Error('unreachable');
    expect(config.baseUrl.href).toBe('https://sso.example.org/admin/realms/example');
    expect(config.auth.kind === 'client' && config.auth.tokenUrl.href).toBe('https://sso.example.org/realms/example/protocol/openid-connect/token');
  });

  it('asks Microsoft Graph for the permissions an administrator granted, unless told otherwise', () => {
    const graph = parseDirectoryConfig(keycloak({ DIRECTORY_PROVIDER: 'Graph', DIRECTORY_URL: 'https://graph.microsoft.com/v1.0' }));
    expect(graph).toMatchObject({ enabled: true, provider: 'graph', auth: { scope: GRAPH_DEFAULT_SCOPE } });
    const scoped = parseDirectoryConfig(keycloak({ DIRECTORY_PROVIDER: 'graph', DIRECTORY_SCOPE: 'https://graph.microsoft.us/.default' }));
    expect(scoped).toMatchObject({ auth: { scope: 'https://graph.microsoft.us/.default' } });
  });

  it('takes a bearer token the directory issued instead of a client', () => {
    const config = parseDirectoryConfig({ DIRECTORY_PROVIDER: 'scim', DIRECTORY_URL: 'https://idm.example.org/scim/v2', DIRECTORY_TOKEN: 'scim-token-value' });
    expect(config).toMatchObject({ enabled: true, provider: 'scim', auth: { kind: 'token', token: 'scim-token-value' } });
  });

  it.each([
    [{ DIRECTORY_PROVIDER: 'ldap' }, 'DIRECTORY_PROVIDER must be one of graph, keycloak, scim'],
    [{ DIRECTORY_URL: '' }, 'DIRECTORY_URL is missing'],
    [{ DIRECTORY_URL: 'sso.example.org/admin' }, 'DIRECTORY_URL is not an absolute URL'],
    [{ DIRECTORY_URL: 'ldap://directory.example.org' }, 'DIRECTORY_URL must be an http or https URL'],
    [{ DIRECTORY_URL: 'https://user:pass@sso.example.org/admin/realms/example' }, 'DIRECTORY_URL must not carry credentials'],
    [{ DIRECTORY_URL: 'https://sso.example.org/admin/realms/example?max=1000' }, 'DIRECTORY_URL must not carry a query or a fragment'],
    [{ DIRECTORY_TOKEN_URL: '' }, 'DIRECTORY_TOKEN_URL (or DIRECTORY_TOKEN) is missing'],
    [{ DIRECTORY_CLIENT_ID: '' }, 'DIRECTORY_CLIENT_ID is missing'],
    [{ DIRECTORY_CLIENT_SECRET: '' }, 'DIRECTORY_CLIENT_SECRET is missing'],
    [{ DIRECTORY_TOKEN: 'two words' }, 'DIRECTORY_TOKEN must not contain spaces'],
    [{ DIRECTORY_SCOPE: 'x'.repeat(513) }, 'DIRECTORY_SCOPE is too long']
  ])('stays off, saying why, for %o', (overrides, problem) => {
    expect(parseDirectoryConfig(keycloak(overrides))).toEqual({ enabled: false, problem });
  });

  it('warns when the directory or its token endpoint is reached over plain HTTP from another machine', () => {
    const plain = parseDirectoryConfig(keycloak({ DIRECTORY_URL: 'http://sso.intranet/admin/realms/example' }));
    expect(insecureDirectoryWarning(plain)).toContain('http://sso.intranet is reached over plain HTTP');
    const plainToken = parseDirectoryConfig(keycloak({ DIRECTORY_TOKEN_URL: 'http://sso.intranet/token' }));
    expect(insecureDirectoryWarning(plainToken)).toContain('http://sso.intranet');
    const local = parseDirectoryConfig(keycloak({ DIRECTORY_URL: 'http://127.0.0.1:8080/admin/realms/example', DIRECTORY_TOKEN_URL: 'http://localhost:8080/token' }));
    expect(insecureDirectoryWarning(local)).toBeNull();
    expect(insecureDirectoryWarning(parseDirectoryConfig(keycloak()))).toBeNull();
    expect(insecureDirectoryWarning(parseDirectoryConfig({}))).toBeNull();
  });
});
