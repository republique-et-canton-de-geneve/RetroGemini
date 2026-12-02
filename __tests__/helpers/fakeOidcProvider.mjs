/**
 * A small OpenID provider for the tests: discovery, an authorization endpoint
 * (an automatic sign-in for the unit suites, a sign-in form for the browser
 * suite), the token endpoint with PKCE (S256) and client authentication, the
 * signing keys, UserInfo and RP-initiated logout. Its paths are Keycloak's
 * (`/realms/<realm>/protocol/openid-connect/...`), so the issuer has a path,
 * as most real ones do.
 *
 * Plain Node, no dependency: ID tokens are signed with RS256 by `node:crypto`.
 * The unit suites import it; `e2e-prod/fake-oidc-provider.mjs` runs it for the
 * Playwright suite (`playwright.sso.config.ts`).
 *
 * Nothing here is a reference implementation: it checks what a relying party
 * must send, so a regression in what RetroGemini sends fails a test, and it
 * lets a test break one thing at a time (`overrideIdToken`, `failTokenEndpoint`).
 */

import http from 'node:http';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

export const FAKE_OIDC_USERS = Object.freeze({
  alice: Object.freeze({ sub: '1b0f6c2e-6d33-4b3e-9a51-alice000001', name: 'Alice Martin', email: 'alice@example.org', preferred_username: 'alice' }),
  bob: Object.freeze({ sub: '2c1a7d3f-7e44-4c4f-8b62-bob00000002', name: 'Bob Keller', email: 'bob@example.org', preferred_username: 'bob' }),
  // A person whose ID token carries no profile: UserInfo completes it.
  carol: Object.freeze({ sub: '3d2b8e4a-8f55-4d5a-9c73-carol0000003', name: 'Carol Nguyen', email: 'carol@example.org', preferred_username: 'carol', profileInUserInfoOnly: true })
});

const base64url = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

const readBody = (req) => new Promise((resolve, reject) => {
  let text = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    text += chunk;
    if (text.length > 65536) req.destroy();
  });
  req.on('end', () => resolve(text));
  req.on('error', reject);
});

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const sendJson = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
};

const redirect = (res, location) => {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
};

/**
 * @param {object} [options]
 * @param {number} [options.port] 0 for an ephemeral port
 * @param {string} [options.host]
 * @param {string} [options.realm]
 * @param {string} [options.clientId]
 * @param {string | null} [options.clientSecret] null for a public client
 * @param {'client_secret_basic' | 'client_secret_post' | 'none'} [options.tokenAuthMethod]
 * @param {string | null} [options.autoLogin] a user signed in without a form, or null for the form
 */
export const startFakeOidcProvider = async ({
  port = 0,
  host = '127.0.0.1',
  realm = 'retrogemini',
  clientId = 'retrogemini',
  clientSecret = 'fake-client-secret',
  tokenAuthMethod = 'client_secret_basic',
  autoLogin = null
} = {}) => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = `fake-${randomBytes(4).toString('hex')}`;
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' };

  const codes = new Map();
  const accessTokens = new Map();
  const calls = { authorize: [], token: [], userinfo: 0, logout: [] };
  let nextUser = autoLogin;
  let idTokenOverride = null;
  let tokenFailure = null;

  let origin = '';
  const realmPath = `/realms/${realm}`;
  const issuer = () => `${origin}${realmPath}`;
  const endpoint = (name) => `${issuer()}/protocol/openid-connect/${name}`;

  const signJwt = (claims) => {
    const header = base64url({ alg: 'RS256', typ: 'JWT', kid });
    const payload = base64url(claims);
    const signature = sign('sha256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
    return `${header}.${payload}.${signature}`;
  };

  const issueCode = (request, username) => {
    const code = randomBytes(24).toString('base64url');
    codes.set(code, { ...request, username, expiresAt: Date.now() + 60_000 });
    return code;
  };

  const callbackWith = (redirectUri, params) => {
    const url = new URL(redirectUri);
    for (const [name, value] of Object.entries(params)) if (value !== undefined && value !== null) url.searchParams.set(name, value);
    return url.href;
  };

  const loginForm = (params, error = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fake OpenID provider</title></head>
<body>
  <main>
    <h1>Sign in to the test provider</h1>
    ${error ? `<p role="alert">${escapeHtml(error)}</p>` : ''}
    <form method="post" action="${escapeHtml(endpoint('auth'))}">
      ${Object.entries(params).map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`).join('\n      ')}
      <label for="username">Username</label>
      <input id="username" name="username" autocomplete="off">
      <button type="submit" name="action" value="login">Sign in</button>
      <button type="submit" name="action" value="cancel">Cancel</button>
    </form>
  </main>
</body></html>`;

  // What an authorization request must carry; the reason it is refused, or null.
  const authorizationProblem = (params) => {
    if (params.client_id !== clientId) return 'unknown client_id';
    if (params.response_type !== 'code') return 'response_type must be code';
    if (!String(params.scope || '').split(' ').includes('openid')) return 'scope must include openid';
    if (!params.redirect_uri || !/^https?:\/\//.test(params.redirect_uri)) return 'redirect_uri is missing';
    if (params.code_challenge_method !== 'S256' || !params.code_challenge) return 'PKCE S256 is required';
    if (!params.state || !params.nonce) return 'state and nonce are required';
    return null;
  };

  const handleAuthorize = async (req, res, url) => {
    let params = Object.fromEntries(url.searchParams);
    let action = null;
    let username = null;
    if (req.method === 'POST') {
      const form = new URLSearchParams(await readBody(req));
      action = form.get('action');
      username = (form.get('username') || '').trim().toLowerCase();
      form.delete('action');
      form.delete('username');
      params = Object.fromEntries(form);
    }
    calls.authorize.push({ ...params });
    const problem = authorizationProblem(params);
    if (problem) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end(problem);
      return;
    }
    if (action === 'cancel') {
      redirect(res, callbackWith(params.redirect_uri, { error: 'access_denied', error_description: 'The user cancelled', state: params.state, iss: issuer() }));
      return;
    }
    const chosen = req.method === 'POST' ? username : nextUser;
    if (!chosen) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(loginForm(params));
      return;
    }
    if (!FAKE_OIDC_USERS[chosen]) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(loginForm(params, `No user named ${chosen}`));
      return;
    }
    const code = issueCode(params, chosen);
    redirect(res, callbackWith(params.redirect_uri, { code, state: params.state, iss: issuer() }));
  };

  const authenticatedClient = (req, form) => {
    const basic = /^Basic (.+)$/i.exec(req.headers.authorization || '');
    if (tokenAuthMethod === 'client_secret_basic') {
      if (!basic) return false;
      const [id, secret] = Buffer.from(basic[1], 'base64').toString('utf8').split(':').map((part) => decodeURIComponent(part));
      return id === clientId && secret === clientSecret;
    }
    if (tokenAuthMethod === 'client_secret_post') {
      return !basic && form.get('client_id') === clientId && form.get('client_secret') === clientSecret;
    }
    return !basic && form.get('client_id') === clientId && !form.has('client_secret');
  };

  const handleToken = async (req, res) => {
    const form = new URLSearchParams(await readBody(req));
    calls.token.push({ grantType: form.get('grant_type'), authorization: req.headers.authorization ?? null, hasClientSecret: form.has('client_secret') });
    if (tokenFailure) {
      sendJson(res, tokenFailure.status, { error: tokenFailure.error, error_description: 'Failure the test asked for' });
      return;
    }
    if (!authenticatedClient(req, form)) {
      sendJson(res, 401, { error: 'invalid_client' });
      return;
    }
    if (form.get('grant_type') !== 'authorization_code') {
      sendJson(res, 400, { error: 'unsupported_grant_type' });
      return;
    }
    const entry = codes.get(form.get('code') || '');
    codes.delete(form.get('code') || '');
    if (!entry || entry.expiresAt < Date.now()) {
      sendJson(res, 400, { error: 'invalid_grant', error_description: 'unknown or used code' });
      return;
    }
    if (form.get('redirect_uri') !== entry.redirect_uri) {
      sendJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri differs from the authorization request' });
      return;
    }
    const verifier = form.get('code_verifier') || '';
    if (createHash('sha256').update(verifier).digest('base64url') !== entry.code_challenge) {
      sendJson(res, 400, { error: 'invalid_grant', error_description: 'PKCE verification failed' });
      return;
    }
    const user = FAKE_OIDC_USERS[entry.username];
    const now = Math.floor(Date.now() / 1000);
    const accessToken = randomBytes(24).toString('base64url');
    accessTokens.set(accessToken, user);
    const profile = user.profileInUserInfoOnly ? {} : { name: user.name, email: user.email, email_verified: true, preferred_username: user.preferred_username };
    let claims = { iss: issuer(), sub: user.sub, aud: clientId, azp: clientId, iat: now, exp: now + 300, auth_time: now, nonce: entry.nonce, ...profile };
    if (idTokenOverride) claims = idTokenOverride(claims);
    sendJson(res, 200, { access_token: accessToken, token_type: 'Bearer', expires_in: 300, id_token: signJwt(claims), scope: entry.scope });
  };

  const handleUserInfo = (req, res) => {
    calls.userinfo += 1;
    const bearer = /^Bearer (.+)$/i.exec(req.headers.authorization || '');
    const user = bearer ? accessTokens.get(bearer[1]) : null;
    if (!user) {
      res.writeHead(401, { 'WWW-Authenticate': 'Bearer error="invalid_token"' });
      res.end();
      return;
    }
    sendJson(res, 200, { sub: user.sub, name: user.name, email: user.email, email_verified: true, preferred_username: user.preferred_username });
  };

  const handleLogout = (res, url) => {
    const params = Object.fromEntries(url.searchParams);
    calls.logout.push(params);
    if (params.post_logout_redirect_uri) {
      redirect(res, params.post_logout_redirect_uri);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Signed out');
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, origin || 'http://localhost');
    const route = url.pathname;
    Promise.resolve().then(async () => {
      if (route === `${realmPath}/.well-known/openid-configuration` && req.method === 'GET') {
        sendJson(res, 200, {
          issuer: issuer(),
          authorization_endpoint: endpoint('auth'),
          token_endpoint: endpoint('token'),
          userinfo_endpoint: endpoint('userinfo'),
          jwks_uri: endpoint('certs'),
          end_session_endpoint: endpoint('logout'),
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
          scopes_supported: ['openid', 'profile', 'email'],
          authorization_response_iss_parameter_supported: true
        });
      } else if (route === `${realmPath}/protocol/openid-connect/auth`) {
        await handleAuthorize(req, res, url);
      } else if (route === `${realmPath}/protocol/openid-connect/token` && req.method === 'POST') {
        await handleToken(req, res);
      } else if (route === `${realmPath}/protocol/openid-connect/certs`) {
        sendJson(res, 200, { keys: [jwk] });
      } else if (route === `${realmPath}/protocol/openid-connect/userinfo`) {
        handleUserInfo(req, res);
      } else if (route === `${realmPath}/protocol/openid-connect/logout`) {
        handleLogout(res, url);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
      }
    }).catch((err) => {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(String(err?.message ?? err));
    });
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  origin = `http://${host}:${server.address().port}`;

  return {
    issuer: issuer(),
    clientId,
    clientSecret,
    calls,
    /** The user the next authorization request signs in without a form; null shows the form. */
    setNextUser: (username) => { nextUser = username; },
    /** Rewrites the claims of every ID token issued from now on; null stops. */
    overrideIdToken: (rewrite) => { idTokenOverride = rewrite; },
    /** Makes the token endpoint answer this error from now on; null stops. */
    failTokenEndpoint: (failure) => { tokenFailure = failure; },
    close: () => new Promise((resolve) => server.close(() => resolve()))
  };
};
