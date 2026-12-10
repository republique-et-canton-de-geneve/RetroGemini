/**
 * The company directory the invitation dialog searches: the configuration,
 * read once from the environment (see `docs/agents/directory.md`).
 *
 * Off unless `DIRECTORY_PROVIDER` names one of the directories below, and off
 * again, with one line saying why, when a value it needs is missing or
 * malformed: a deployment that does not ask for it behaves exactly as before,
 * and one that asks for it wrongly never half-works. Nothing here names an
 * organization: the directory's address, the client and its secret are the
 * deployment's own values.
 *
 * - `graph`: Microsoft Graph (Microsoft Entra ID), `GET /users`.
 * - `keycloak`: the Keycloak admin REST API, `GET /admin/realms/<realm>/users`.
 * - `scim`: any SCIM 2.0 service provider (RFC 7644), `GET /Users`.
 *
 * The server authenticates as itself, never as the person searching: an
 * OAuth 2.0 client credentials grant at `DIRECTORY_TOKEN_URL`, or a bearer
 * token the directory issued (`DIRECTORY_TOKEN`).
 *
 * Pure: no network, no store, no clock. The directory is contacted on the
 * first search, so a directory that is down at boot never stops a pod.
 */

export const DIRECTORY_PROVIDERS = Object.freeze(['graph', 'keycloak', 'scim']);

/** The scope Microsoft Graph's client credentials grant asks for: the application permissions an administrator granted. */
export const GRAPH_DEFAULT_SCOPE = 'https://graph.microsoft.com/.default';

const MAX_URL_LENGTH = 2048;
const MAX_SCOPE_LENGTH = 512;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

/** An absolute http(s) URL with no credentials, no query and no fragment, or the reason it is not one. */
const parseHttpUrl = (raw, name) => {
  const value = trimmed(raw);
  if (!value) return { problem: `${name} is missing` };
  if (value.length > MAX_URL_LENGTH) return { problem: `${name} is too long` };
  let url;
  try {
    url = new URL(value);
  } catch {
    return { problem: `${name} is not an absolute URL` };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { problem: `${name} must be an http or https URL` };
  if (url.username || url.password) return { problem: `${name} must not carry credentials` };
  if (url.search || url.hash) return { problem: `${name} must not carry a query or a fragment` };
  return { url };
};

/**
 * @typedef {{ enabled: false, problem: string | null }} DirectoryOff
 * @typedef {{
 *   enabled: true,
 *   provider: 'graph' | 'keycloak' | 'scim',
 *   baseUrl: URL,
 *   auth: { kind: 'token', token: string } | { kind: 'client', tokenUrl: URL, clientId: string, clientSecret: string, scope: string | null }
 * }} DirectoryOn
 */

/**
 * @param {Record<string, string | undefined>} [env]
 * @returns {DirectoryOff | DirectoryOn}
 */
export const parseDirectoryConfig = (env = process.env) => {
  const provider = trimmed(env.DIRECTORY_PROVIDER).toLowerCase();
  if (!provider) return { enabled: false, problem: null };
  if (!DIRECTORY_PROVIDERS.includes(provider)) {
    return { enabled: false, problem: `DIRECTORY_PROVIDER must be one of ${DIRECTORY_PROVIDERS.join(', ')}` };
  }

  const base = parseHttpUrl(env.DIRECTORY_URL, 'DIRECTORY_URL');
  if (base.problem) return { enabled: false, problem: base.problem };

  const staticToken = trimmed(env.DIRECTORY_TOKEN);
  if (staticToken) {
    if (/\s/.test(staticToken)) return { enabled: false, problem: 'DIRECTORY_TOKEN must not contain spaces' };
    return { enabled: true, provider, baseUrl: base.url, auth: { kind: 'token', token: staticToken } };
  }

  const tokenUrl = parseHttpUrl(env.DIRECTORY_TOKEN_URL, 'DIRECTORY_TOKEN_URL (or DIRECTORY_TOKEN)');
  if (tokenUrl.problem) return { enabled: false, problem: tokenUrl.problem };
  const clientId = trimmed(env.DIRECTORY_CLIENT_ID);
  if (!clientId) return { enabled: false, problem: 'DIRECTORY_CLIENT_ID is missing' };
  const clientSecret = trimmed(env.DIRECTORY_CLIENT_SECRET);
  if (!clientSecret) return { enabled: false, problem: 'DIRECTORY_CLIENT_SECRET is missing' };
  const scope = trimmed(env.DIRECTORY_SCOPE) || (provider === 'graph' ? GRAPH_DEFAULT_SCOPE : '');
  if (scope.length > MAX_SCOPE_LENGTH) return { enabled: false, problem: 'DIRECTORY_SCOPE is too long' };

  return {
    enabled: true,
    provider,
    baseUrl: base.url,
    auth: { kind: 'client', tokenUrl: tokenUrl.url, clientId, clientSecret, scope: scope || null }
  };
};

/**
 * The line the server logs when the directory, or its token endpoint, is
 * reached over plain HTTP from another machine: the client secret, the tokens
 * and the people's names and addresses then cross the network unencrypted.
 * Null otherwise.
 *
 * @param {DirectoryOff | DirectoryOn} config
 */
export const insecureDirectoryWarning = (config) => {
  if (!config.enabled) return null;
  const urls = [config.baseUrl, ...(config.auth.kind === 'client' ? [config.auth.tokenUrl] : [])];
  const plain = urls.find((url) => url.protocol === 'http:' && !LOOPBACK_HOSTS.has(url.hostname));
  if (!plain) return null;
  return `[Directory] ${plain.origin} is reached over plain HTTP: the directory's credentials and the people it finds cross the network unencrypted. Use HTTPS.`;
};
