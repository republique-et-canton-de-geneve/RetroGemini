/**
 * Single sign-on through OpenID Connect: the conversation with the provider
 * (`docs/agents/sso.md`).
 *
 * The authorization code flow with PKCE (S256), `state` and `nonce`, through
 * `openid-client`, an OpenID Certified relying-party library: discovery, the
 * token exchange and every claim check of the ID token (`iss`, `aud`, `exp`,
 * `iat`, `nonce`, the `iss` response parameter when the provider sends it)
 * are its job, not ours.
 *
 * The ID token's signature is not checked again: the token comes straight
 * from the provider's token endpoint, which TLS authenticates (OpenID Connect
 * Core 3.1.3.7). Checking it against the published keys would refuse the
 * providers that sign with the client secret (HS256) and protect nothing over
 * plain HTTP, where whoever can answer for the token endpoint can answer for
 * the keys too: the server says so at startup (`insecureIssuerWarning`).
 *
 * ## What lives where
 *
 * Nothing here is stored on the server. What a sign-in must remember between
 * the redirect to the provider and its answer — `state`, `nonce`, the PKCE
 * verifier and the callback address — travels in a short-lived cookie,
 * encrypted and authenticated (AES-256-GCM) with a key derived from
 * `SESSION_TOKEN_SECRET`, so the pod that answers the callback need not be the
 * one that sent the browser away (rolling updates, several replicas). The
 * cookie is also what binds the answer to the browser that asked: a callback
 * address opened in another browser carries no matching cookie and is refused.
 *
 * ## The provider is contacted lazily
 *
 * Discovery runs on the first sign-in, not at boot, so a provider that is down
 * never stops a pod from starting; a failed discovery is forgotten and tried
 * again by the next sign-in.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import * as oidc from 'openid-client';
import { parseOidcConfig, insecureIssuerWarning } from './oidcConfig.js';
import { parseEmailInput } from '../../utils/emailAddress.js';
import { ssoIdentityId } from './ssoLinks.js';

/** How long a sign-in may take at the provider, from the redirect to the callback. */
export const SSO_FLOW_LIFETIME_MS = 10 * 60 * 1000;

const FLOW_KEY_PURPOSE = 'oidc-flow/v1';
const FLOW_ADDITIONAL_DATA = Buffer.from('oidc-flow/v1', 'utf8');
const FLOW_VERSION = 1;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const MAX_FLOW_LENGTH = 4096;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
// Seconds, openid-client's unit: discovery and every later call to the provider.
const PROVIDER_TIMEOUT_SECONDS = 10;
const MAX_NAME_LENGTH = 120;

/**
 * Why a sign-in did not complete, as a word the login screen translates:
 * - `unavailable`: the provider could not be reached (discovery, a timeout, a network error);
 * - `expired`: the sign-in took too long, was answered to another browser, or its cookie is gone;
 * - `denied`: the person cancelled, or the provider refused them;
 * - `failed`: anything else (a refused code, an ID token that did not verify).
 */
export class SsoError extends Error {
  constructor(reason, message, options) {
    super(message, options);
    this.name = 'SsoError';
    this.reason = reason;
  }
}

const decodeField = (value) => (typeof value === 'string' && BASE64URL.test(value) ? Buffer.from(value, 'base64url') : null);

const text = (value, max) => {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean ? clean.slice(0, max) : null;
};

/** What the login screen calls the person: the provider's display name first. */
const displayNameOf = (claims) =>
  text(claims.name, MAX_NAME_LENGTH)
  ?? text([claims.given_name, claims.family_name].filter((part) => typeof part === 'string').join(' '), MAX_NAME_LENGTH)
  ?? text(claims.preferred_username, MAX_NAME_LENGTH)
  ?? text(claims.email, MAX_NAME_LENGTH);

/**
 * The provider's address, under the rule every address the product stores
 * follows (`utils/emailAddress.js`, *Email addresses*): cleaned of what a paste
 * leaves around it, and kept only when it is one valid address. Anything else
 * is no address, so UserInfo is asked as for a token that names none.
 */
const emailOf = (claims) => {
  const parsed = parseEmailInput(claims.email);
  return parsed.ok && parsed.email ? parsed.email : null;
};

const isNetworkFailure = (err) => {
  for (let current = err; current; current = current.cause) {
    if (current.name === 'TimeoutError' || current.name === 'AbortError') return true;
    if (current instanceof TypeError && /fetch failed/i.test(current.message)) return true;
    if (typeof current.code === 'string' && /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|UND_ERR_)/.test(current.code)) return true;
  }
  return false;
};

// An OAuth error code (`access_denied`, `invalid_grant`…). The callback's
// `error` is whatever its address says, provider or not, so anything else is
// logged as `invalid`: never text a newline could turn into forged log lines.
const OAUTH_ERROR_CODE = /^[A-Za-z0-9_.-]{1,64}$/;
const errorCode = (value) => (typeof value === 'string' && OAUTH_ERROR_CODE.test(value) ? value : 'invalid');

/** The reason a token exchange failed, and the provider's own error code for the log. */
const classifyExchangeError = (err) => {
  if (err instanceof oidc.AuthorizationResponseError) {
    return { reason: err.error === 'access_denied' ? 'denied' : 'failed', detail: errorCode(err.error) };
  }
  if (err instanceof oidc.ResponseBodyError) return { reason: 'failed', detail: errorCode(err.error) };
  if (isNetworkFailure(err)) return { reason: 'unavailable', detail: err.name };
  return { reason: 'failed', detail: typeof err?.code === 'string' ? err.code : err?.name };
};

/**
 * The provider, the flow cookie and the profile read from a completed sign-in.
 *
 * @param {object} deps
 * @param {ReturnType<typeof parseOidcConfig>} deps.config an enabled configuration
 * @param {{ deriveKey: (purpose: string) => Buffer }} deps.tokenService
 * @param {() => number} [deps.now]
 */
export const createOidcService = ({ config, tokenService, now = () => Date.now() }) => {
  if (!config?.enabled) throw new TypeError('createOidcService: single sign-on is not enabled');
  const flowKey = tokenService.deriveKey(FLOW_KEY_PURPOSE);

  let discovered = null;

  const clientAuthentication = () => {
    if (config.tokenAuthMethod === 'client_secret_post') return oidc.ClientSecretPost(config.clientSecret);
    if (config.tokenAuthMethod === 'client_secret_basic') return oidc.ClientSecretBasic(config.clientSecret);
    return oidc.None();
  };

  const provider = () => {
    if (!discovered) {
      discovered = oidc.discovery(
        config.issuer,
        config.clientId,
        config.clientSecret ? { client_secret: config.clientSecret } : undefined,
        clientAuthentication(),
        {
          // Plain HTTP only where the operator configured it (an intranet
          // without TLS, a provider started beside the app); the server warned
          // that anyone on the path can then sign in as anyone.
          execute: config.issuer.protocol === 'http:' ? [oidc.allowInsecureRequests] : [],
          timeout: PROVIDER_TIMEOUT_SECONDS
        }
      ).catch((err) => {
        discovered = null;
        throw new SsoError('unavailable', 'The OpenID provider could not be discovered', { cause: err });
      });
    }
    return discovered;
  };

  const sealFlow = (flow) => {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', flowKey, iv, { authTagLength: TAG_LENGTH });
    cipher.setAAD(FLOW_ADDITIONAL_DATA);
    const ct = Buffer.concat([cipher.update(JSON.stringify(flow), 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), ct].map((part) => part.toString('base64url')).join('.');
  };

  // The flow a cookie carries, or null for every reason it cannot be read:
  // absent, another key (the secret changed), a changed byte, another version.
  const openFlow = (sealed) => {
    if (typeof sealed !== 'string' || sealed.length > MAX_FLOW_LENGTH) return null;
    const [iv, tag, ct, ...rest] = sealed.split('.').map(decodeField);
    if (rest.length || !iv || iv.length !== IV_LENGTH || !tag || tag.length !== TAG_LENGTH || !ct) return null;
    let flow;
    try {
      const decipher = createDecipheriv('aes-256-gcm', flowKey, iv, { authTagLength: TAG_LENGTH });
      decipher.setAAD(FLOW_ADDITIONAL_DATA);
      decipher.setAuthTag(tag);
      flow = JSON.parse(Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8'));
    } catch {
      return null;
    }
    if (!flow || flow.v !== FLOW_VERSION) return null;
    for (const field of ['state', 'nonce', 'codeVerifier', 'redirectUri']) {
      if (typeof flow[field] !== 'string' || flow[field] === '') return null;
    }
    return typeof flow.issuedAt === 'number' ? flow : null;
  };

  /**
   * The provider's authorization address for a new sign-in, and the sealed
   * cookie value that remembers it. Throws `SsoError('unavailable')` when the
   * provider cannot be discovered.
   *
   * @param {{ redirectUri: URL }} input the callback address of this request's mount
   */
  const startLogin = async ({ redirectUri }) => {
    const client = await provider();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const authorizationUrl = oidc.buildAuthorizationUrl(client, {
      redirect_uri: redirectUri.href,
      scope: config.scopes,
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
      state,
      nonce
    });
    const flow = sealFlow({ v: FLOW_VERSION, state, nonce, codeVerifier, redirectUri: redirectUri.href, issuedAt: now() });
    return { authorizationUrl: authorizationUrl.href, flow };
  };

  /**
   * Completes a sign-in from the provider's answer: the sealed flow cookie and
   * the callback's query. Answers who signed in, and the callback address the
   * sign-in started from (its mount decides where the browser lands). Throws
   * `SsoError` with a reason.
   *
   * @param {{ flow: string | null, query: URLSearchParams }} input
   */
  const completeLogin = async ({ flow: sealed, query }) => {
    const flow = openFlow(sealed);
    if (!flow || now() - flow.issuedAt > SSO_FLOW_LIFETIME_MS || now() < flow.issuedAt - 60_000) {
      throw new SsoError('expired', 'The sign-in cookie is missing, expired or unreadable');
    }
    // Compared here, before anything is sent anywhere: an answer meant for
    // another sign-in (another tab, another browser) is not this one's.
    if (query.get('state') !== flow.state) {
      throw new SsoError('expired', 'The answer does not belong to this sign-in (state)');
    }

    const client = await provider();
    const currentUrl = new URL(flow.redirectUri);
    for (const [name, value] of query) currentUrl.searchParams.append(name, value);

    let tokens;
    try {
      tokens = await oidc.authorizationCodeGrant(client, currentUrl, {
        pkceCodeVerifier: flow.codeVerifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true
      });
    } catch (err) {
      const { reason, detail } = classifyExchangeError(err);
      throw new SsoError(reason, `The sign-in could not be completed (${detail ?? 'unknown'})`, { cause: err });
    }

    const claims = tokens.claims();
    if (!claims || typeof claims.sub !== 'string' || !claims.sub || typeof claims.iss !== 'string' || !claims.iss) {
      throw new SsoError('failed', 'The ID token names no subject');
    }

    let profile = { name: displayNameOf(claims), email: emailOf(claims) };
    // Some providers keep the profile out of the ID token. The UserInfo
    // endpoint completes it; it only decides what the screen shows, so a
    // failure there never fails the sign-in.
    if ((!profile.name || !profile.email) && tokens.access_token && client.serverMetadata().userinfo_endpoint) {
      try {
        const info = await oidc.fetchUserInfo(client, tokens.access_token, claims.sub);
        profile = { name: profile.name ?? displayNameOf(info), email: profile.email ?? emailOf(info) };
      } catch (err) {
        console.warn(`[SSO] The UserInfo endpoint did not answer (${err?.name ?? 'error'}); the sign-in goes on with the ID token's claims`);
      }
    }

    return {
      identityId: ssoIdentityId(claims.iss, claims.sub),
      issuer: claims.iss,
      subject: claims.sub,
      name: profile.name,
      email: profile.email,
      redirectUri: flow.redirectUri
    };
  };

  /**
   * Where to send the browser to end the provider's session too, or null:
   * only with `OIDC_PROVIDER_LOGOUT=true` and a provider that publishes an
   * `end_session_endpoint`. Never throws.
   *
   * @param {{ postLogoutRedirectUri: string }} input
   */
  const endSessionUrl = async ({ postLogoutRedirectUri }) => {
    if (!config.providerLogout) return null;
    try {
      const client = await provider();
      if (!client.serverMetadata().end_session_endpoint) return null;
      return oidc.buildEndSessionUrl(client, { post_logout_redirect_uri: postLogoutRedirectUri }).href;
    } catch {
      return null;
    }
  };

  return { startLogin, completeLogin, endSessionUrl, flowLifetimeMs: SSO_FLOW_LIFETIME_MS };
};

/**
 * Single sign-on as `server.js` wires it: the configuration read from the
 * environment, checked against the signing secret, and the service when it
 * can run. Logs one line saying whether it is on, and why not when it was
 * asked for and cannot be — never the client secret.
 *
 * The secret check is a refusal, not a warning: the identity cookie is signed
 * and the flow cookie sealed with keys derived from `SESSION_TOKEN_SECRET`. A
 * per-process secret would sign people out at every restart and make every
 * second pod refuse the callback; a published template value would let anyone
 * forge an identity cookie and enter every team linked to it.
 *
 * @param {{ env?: Record<string, string | undefined>, tokenService: object, log?: Pick<Console, 'info' | 'warn' | 'error'> }} deps
 */
export const createSingleSignOn = ({ env = process.env, tokenService, log = console }) => {
  const parsed = parseOidcConfig(env);
  if (!parsed.enabled) {
    if (parsed.problem) log.error(`[SSO] OIDC_ENABLED is true, but ${parsed.problem}: single sign-on stays off`);
    return { config: { enabled: false }, service: null };
  }
  if (!tokenService.canSealSecrets) {
    log.error('[SSO] OIDC_ENABLED is true, but SESSION_TOKEN_SECRET is unset or is the templates\' example value: single sign-on stays off. Set a long random value, the same on every pod.');
    return { config: { enabled: false }, service: null };
  }
  const warning = insecureIssuerWarning(parsed);
  if (warning) log.warn(warning);
  log.info(`[SSO] OpenID Connect sign-in is on: issuer ${parsed.issuer.href}, client ${parsed.clientId}, token endpoint authentication ${parsed.tokenAuthMethod}`);
  return { config: parsed, service: createOidcService({ config: parsed, tokenService }) };
};
