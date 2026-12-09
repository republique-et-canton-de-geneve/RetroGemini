/**
 * Single sign-on through OpenID Connect: the configuration, read once from the
 * environment (see `docs/agents/sso.md`).
 *
 * Off unless `OIDC_ENABLED` is `true`, and off again, with one line saying
 * why, when a value it needs is missing or malformed: a deployment that does
 * not ask for single sign-on behaves exactly as before, and one that asks for
 * it wrongly never half-works. Nothing here names a provider: Keycloak,
 * Microsoft Entra ID, Okta, Authentik, ADFS or any other OpenID provider is
 * reached through its discovery document, at `OIDC_ISSUER_URL`.
 *
 * Pure: no network, no store, no clock. The provider is contacted later, on
 * the first sign-in (`oidcService.js`), so a provider that is down at boot
 * never stops a pod from starting.
 */

/** Where the provider sends the browser back, under the application's base. */
export const OIDC_CALLBACK_PATH = 'api/auth/oidc/callback';

/** The three ways a client authenticates at the token endpoint that this release supports. */
export const OIDC_TOKEN_AUTH_METHODS = Object.freeze(['client_secret_basic', 'client_secret_post', 'none']);

const DEFAULT_SCOPES = 'openid profile email';
const DEFAULT_PROVIDER_NAME = 'SSO';
const MAX_PROVIDER_NAME_LENGTH = 40;
const MAX_URL_LENGTH = 2048;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

const isTrue = (value) => typeof value === 'string' && value.trim().toLowerCase() === 'true';

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

/**
 * An absolute http(s) URL with no credentials, no query and no fragment.
 *
 * Plain HTTP is accepted: this application also runs on intranets without TLS,
 * where the provider may be reached the same way. The server warns at startup
 * when the provider is (`insecureIssuerWarning`): the client secret and the
 * tokens then cross the network unencrypted, and nothing authenticates the
 * provider's answers, since the ID token is trusted because TLS vouches for
 * the token endpoint it comes from (`oidcService.js`).
 */
const parseEndpointUrl = (raw, name) => {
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
 * The line the server logs when the provider is reached over plain HTTP from
 * another machine, or null. A provider on the machine itself (development, the
 * end-to-end suite) crosses no network.
 *
 * @param {{ enabled: boolean, issuer?: URL }} config
 */
export const insecureIssuerWarning = (config) => {
  if (!config?.enabled || config.issuer.protocol !== 'http:' || LOOPBACK_HOSTS.has(config.issuer.hostname)) return null;
  return '[SSO] OIDC_ISSUER_URL uses plain http: the client secret and the tokens cross the network unencrypted, and nothing authenticates the provider\'s answers, so anyone on the network path between this server and the provider can sign in as anyone. Use https wherever the provider offers it.';
};

/** The scopes as one space-separated list that always asks for `openid`. */
const parseScopes = (raw) => {
  const scopes = trimmed(raw || DEFAULT_SCOPES).split(/[\s,]+/).filter(Boolean);
  if (!scopes.includes('openid')) scopes.unshift('openid');
  return [...new Set(scopes)].join(' ');
};

const parseProviderName = (raw) => {
  const value = trimmed(raw).replace(/\s+/g, ' ');
  return value ? value.slice(0, MAX_PROVIDER_NAME_LENGTH) : DEFAULT_PROVIDER_NAME;
};

/**
 * The configuration, or why there is none.
 *
 * Answers `{ enabled: false, problem: null }` when single sign-on was not
 * asked for, `{ enabled: false, problem }` when it was and cannot run (the
 * server logs the problem, never a secret), and otherwise
 * `{ enabled: true, issuer, clientId, clientSecret, tokenAuthMethod, scopes,
 * redirectUri, providerName, providerLogout, autoLogin }` — `issuer` and
 * `redirectUri` as `URL`s, `redirectUri` null when it is derived from each
 * request. `autoLogin` (`OIDC_AUTO_LOGIN`, off unless `true`) asks the login
 * screen to send a visitor who is not signed in to the provider at once; the
 * browser decides when it must not (`services/ssoService.ts`).
 *
 * @param {Record<string, string | undefined>} [env]
 */
export const parseOidcConfig = (env = process.env) => {
  if (!isTrue(env.OIDC_ENABLED)) return { enabled: false, problem: null };

  const off = (problem) => ({ enabled: false, problem });

  const issuer = parseEndpointUrl(env.OIDC_ISSUER_URL, 'OIDC_ISSUER_URL');
  if (issuer.problem) return off(issuer.problem);

  const clientId = trimmed(env.OIDC_CLIENT_ID);
  if (!clientId) return off('OIDC_CLIENT_ID is missing');

  // Kept as given: a secret's spaces are its own business.
  const clientSecret = typeof env.OIDC_CLIENT_SECRET === 'string' && env.OIDC_CLIENT_SECRET !== ''
    ? env.OIDC_CLIENT_SECRET
    : null;

  // The OpenID default for a confidential client is client_secret_basic, and a
  // client with no secret is a public one: it proves itself with PKCE alone.
  const requestedMethod = trimmed(env.OIDC_TOKEN_AUTH_METHOD).toLowerCase();
  const tokenAuthMethod = requestedMethod || (clientSecret ? 'client_secret_basic' : 'none');
  if (!OIDC_TOKEN_AUTH_METHODS.includes(tokenAuthMethod)) {
    return off(`OIDC_TOKEN_AUTH_METHOD must be one of ${OIDC_TOKEN_AUTH_METHODS.join(', ')}`);
  }
  if (tokenAuthMethod !== 'none' && !clientSecret) {
    return off(`OIDC_TOKEN_AUTH_METHOD ${tokenAuthMethod} needs OIDC_CLIENT_SECRET`);
  }
  if (tokenAuthMethod === 'none' && clientSecret) {
    return off('OIDC_TOKEN_AUTH_METHOD none is a public client: remove OIDC_CLIENT_SECRET, or choose client_secret_basic or client_secret_post');
  }

  let redirectUri = null;
  if (trimmed(env.OIDC_REDIRECT_URI)) {
    const parsed = parseEndpointUrl(env.OIDC_REDIRECT_URI, 'OIDC_REDIRECT_URI');
    if (parsed.problem) return off(parsed.problem);
    if (!parsed.url.pathname.endsWith(`/${OIDC_CALLBACK_PATH}`)) {
      return off(`OIDC_REDIRECT_URI must end with /${OIDC_CALLBACK_PATH}`);
    }
    redirectUri = parsed.url;
  }

  return {
    enabled: true,
    problem: null,
    issuer: issuer.url,
    clientId,
    clientSecret,
    tokenAuthMethod,
    scopes: parseScopes(env.OIDC_SCOPES),
    redirectUri,
    providerName: parseProviderName(env.OIDC_PROVIDER_NAME),
    providerLogout: isTrue(env.OIDC_PROVIDER_LOGOUT),
    autoLogin: isTrue(env.OIDC_AUTO_LOGIN)
  };
};
